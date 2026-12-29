import { addTurnOnRetry, canTryTurn, detectCandidateKind } from './turn.client.js';
import { GAME_CONFIG } from './config.js';
import {
  validatePeerDataMessage,
  type ClientToServerMessage,
  type PeerDataMessage,
  type RtcIceCandidatePayload,
} from './protocol.js';
import type { RtcLinkState } from './rtcPeer.js';
import { RttEstimator } from './rttEstimator.js';

export type PeerRole = 'host' | 'guest';

function serializeIce(cand: RTCIceCandidate): RtcIceCandidatePayload {
  return {
    candidate: cand.candidate,
    sdpMid: cand.sdpMid,
    sdpMLineIndex: cand.sdpMLineIndex,
    usernameFragment: cand.usernameFragment,
  };
}

function parsePeerMessage(data: unknown): PeerDataMessage | null {
  if (typeof data !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(data);
    const res = validatePeerDataMessage(parsed);
    return res.ok ? res.value : null;
  } catch {
    return null;
  }
}


// Probe the end-to-end WebSocket path only when WebRTC is slow.
// A single lucky sample cannot move a rally to a different route.
export class RelayComparison {
  private wins=0;
  private next=0;
  private pending=0;
  private received=-Infinity;
  ms=0;
  probe(now:number,direct:number) {
    if(direct<85 || now<this.next) return;
    if(this.pending || now-this.received>5000) this.wins=0;
    this.next=now+1800;
    this.pending=now;
    return -now;
  }
  reply(stamp:number,now:number,direct:number) {
    if(!this.pending || stamp!==-this.pending) return;
    this.ms=Math.round(now-this.pending);
    this.pending=0;
    this.received=now;
    this.wins=this.ms>0 && this.ms+25<direct ? this.wins+1 : 0;
  }
  faster(now:number,direct:number) {
    return this.wins>=3 && now-this.received<3000 && direct>=85 && this.ms+15<direct;
  }
}

export interface ScreenPeerCallbacks {
  relayReady?:()=>boolean;
  sendSignal: (msg: ClientToServerMessage) => void;
  onData: (msg: PeerDataMessage) => void;
  onState: (state: RtcLinkState, candidateKind: string) => void;
  onRtt: (rttMs: number, jitterMs: number) => void;
}

/**
 * Direct Screen-to-Screen WebRTC DataChannel link for Online 1v1.
 * Prefers direct traffic and measures a backup path for slow connections,
 * while seamlessly falling back to `peer_relay` over WebSocket if strict NAT blocks STUN.
 */
export class ScreenPeerLink {
  private readonly role: PeerRole;
  private readonly cb: ScreenPeerCallbacks;
  private pc: RTCPeerConnection | null = null;
  private ctrl: RTCDataChannel | null = null;
  private fast: RTCDataChannel | null = null;
  private state: RtcLinkState = 'idle';
  private candidateKind = '';
  private pendingIce: RtcIceCandidatePayload[] = [];
  private rttEst = new RttEstimator();
  private relay=new RelayComparison();
  private preferRelay() {
    return this.isP2pOpen() && this.relay.faster(performance.now(),this.rttEst.getRttMs()) &&
      this.cb.relayReady?.()===true;
  }
  get fastSnapshots() {
    return this.isP2pOpen() && this.fast?.readyState==='open' && this.candidateKind!=='TURN' &&
      !!this.candidateKind && this.getJitterMs()<12 && this.getRttMs()<85;
  }
  private remoteRttMs = 0;
  private connectTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private retries = 0;
  private lastRescue=-Infinity;

  constructor(role: PeerRole, cb: ScreenPeerCallbacks) {
    this.role = role;
    this.cb = cb;
  }

  isSupported(): boolean {
    return GAME_CONFIG.webrtc.enabled && typeof RTCPeerConnection !== 'undefined';
  }

  isP2pOpen(): boolean {
    return Boolean(this.ctrl?.readyState === 'open' && this.pc && !['failed','disconnected','closed'].includes(this.pc.connectionState));
  }

  getState(): RtcLinkState {
    return this.state;
  }

  getCandidateKind(): string {
    return this.candidateKind;
  }

  getRttMs(): number {
    return this.preferRelay() ? this.relay.ms : this.rttEst.getRttMs() || this.remoteRttMs;
  }

  getJitterMs(): number {
    return this.rttEst.getJitterMs();
  }

  getBadgeInfo(relayConnected: boolean): { text: string; isP2p: boolean } {
    const rtt = this.getRttMs();
    const jitter = this.getJitterMs();
    if(this.preferRelay()) return {text:'WS '+rtt+'ms · RTC backup',isP2p:false};
    const jitterTxt = jitter >= 12 ? ` ±${jitter}` : '';
    if (this.isP2pOpen()) {
      const kind = this.candidateKind || 'P2P';
      return { text: rtt > 0 ? `${kind} ${rtt}ms${jitterTxt}` : kind, isP2p: true };
    }
    if (relayConnected) {
      return { text: rtt > 0 ? `WS ${rtt}ms${jitterTxt}` : 'WS', isP2p: false };
    }
    return { text: 'OFFLINE', isP2p: false };
  }

  async initiateOffer(isRetry = false): Promise<void> {
    if (this.role !== 'host' || !this.isSupported()) return;
    if (!isRetry) this.retries = 0;
    this.closePeerOnly();

    const pc = this.createPc(isRetry);
    this.pc = pc;
    this.setState('connecting', '');

    const ctrl = pc.createDataChannel('match_ctrl', { ordered: true });
    const fast = pc.createDataChannel('match_fast', { ordered: false, maxRetransmits: 0 });
    this.ctrl = ctrl;
    this.fast = fast;
    this.wireChannel(pc, ctrl, true);
    this.wireChannel(pc, fast, false);

    this.connectTimer = window.setTimeout(() => {
      if (this.pc === pc && !this.isP2pOpen()) {
        this.setState('failed', '');
        this.scheduleReconnect(pc);
      }
    }, !isRetry && canTryTurn() ? GAME_CONFIG.webrtc.directAttemptMs : GAME_CONFIG.online.connectTimeoutMs);

    try {
      if(isRetry) {
        await addTurnOnRetry(pc);
        if(this.pc!==pc) return;
      }
      const offer = await pc.createOffer();
      if (this.pc !== pc) return;
      await pc.setLocalDescription(offer);
      if (this.pc===pc && offer.sdp) {
        this.cb.sendSignal({ type: 'peer_rtc_offer', sdp: offer.sdp, retry:isRetry||undefined });
      }
    } catch {
      if (this.pc === pc) {
        this.setState('failed', '');
        this.scheduleReconnect(pc);
      }
    }
  }

  async handleOffer(sdp: string,retry=false): Promise<void> {
    if (this.role !== 'guest' || !this.isSupported()) return;
    // Trickle ICE may arrive before its offer on the signaling relay.
    const earlyCandidates = this.pc ? [] : this.pendingIce;
    this.closePeerOnly();
    this.pendingIce = earlyCandidates;

    const pc = this.createPc(retry);
    this.pc = pc;
    this.setState('connecting', '');

    pc.addEventListener('datachannel', (ev) => {
      if (this.pc !== pc) return;
      const ch = ev.channel;
      if (ch.label === 'match_ctrl') {
        this.ctrl = ch;
        this.wireChannel(pc, ch, true);
      } else if (ch.label === 'match_fast') {
        this.fast = ch;
        this.wireChannel(pc, ch, false);
      }
    });

    try {
      if(retry) {
        await addTurnOnRetry(pc);
        if(this.pc!==pc) return;
      }
      await pc.setRemoteDescription({ type: 'offer', sdp });
      await this.flushPendingIce(pc);
      const answer = await pc.createAnswer();
      if (this.pc !== pc) return;
      await pc.setLocalDescription(answer);
      if (this.pc===pc && answer.sdp) {
        this.cb.sendSignal({ type: 'peer_rtc_answer', sdp: answer.sdp });
      }
    } catch {
      if (this.pc === pc) this.setState('failed', '');
    }
  }

  async handleAnswer(sdp: string): Promise<void> {
    const pc = this.pc;
    if (!pc || this.role !== 'host') return;
    try {
      await pc.setRemoteDescription({ type: 'answer', sdp });
      await this.flushPendingIce(pc);
    } catch {
      if (this.pc === pc) this.setState('failed', '');
    }
  }

  async handleIce(candidate: RtcIceCandidatePayload): Promise<void> {
    const pc = this.pc;
    if (!pc || !pc.remoteDescription) {
      this.pendingIce.push(candidate);
      return;
    }
    try {
      await pc.addIceCandidate(candidate);
    } catch {
      // Ignore stale ICE candidate
    }
  }

  /**
   * Sends a PeerDataMessage using the optimal channel:
   * - `host_snap`: prefer the fast channel, relay when direct transport is unavailable.
   * - `guest_swing`: redundant fast-path (UDP `match_fast` + reliable `match_ctrl`).
   * - `guest_move`: ordered control channel for both press and release.
   * - Falls back transparently to WS `peer_relay` if P2P DataChannel isn't open.
   */
  send(message: PeerDataMessage, allowWsFallback = true): void {
    if (this.pc && ['disconnected','failed'].includes(this.pc.connectionState)) {
      if (allowWsFallback) this.cb.sendSignal({ type: 'peer_relay', payload: message });
      return;
    }
    const fastOpen = this.fast?.readyState === 'open';
    const ctrlOpen = this.ctrl?.readyState === 'open';

    // Only sequenced traffic may race the two routes. Keep movement
    // press/release ordered and retain reliable delivery of impacts.
    if(allowWsFallback && this.preferRelay() &&
       (message.type==='host_snap' || message.type==='guest_swing' || message.type==='host_ball_event')) {
      this.cb.sendSignal({type:'peer_relay',payload:message});
      if(message.type==='host_snap') return;
    }
    if (ctrlOpen || (fastOpen && message.type !== 'guest_move')) {
      const payload = JSON.stringify(message);
      try {
        if (message.type === 'host_snap') {
          if (fastOpen && this.fast) {
            if (this.fast.bufferedAmount <= GAME_CONFIG.online.maxSnapBufferedBytes) {
              this.fast.send(payload);
            } else if(allowWsFallback && this.cb.relayReady?.()) {
              // A stalled data channel can remain open. Keep a sparse stream
              // alive on WS until it drains. Both WS endpoints drop backlog.
              const now=performance.now();
              if(now-this.lastRescue>=100) {
                this.lastRescue=now;
                this.cb.sendSignal({type:'peer_relay',payload:message});
              }
            }
            return;
          }
          // Keep the reliable control channel free for shots and state.
          if(allowWsFallback) this.cb.sendSignal({type:'peer_relay',payload:message});
          return;
        }

        if (message.type === 'peer_ping' || message.type === 'peer_pong') {
          const ch = fastOpen && this.fast ? this.fast : this.ctrl;
          ch?.send(payload);
          return;
        }

        if (message.type === 'guest_swing') {
          if (fastOpen && this.fast) this.fast.send(payload);
          if (ctrlOpen && this.ctrl) this.ctrl.send(payload);
          return;
        }

        const ch = ctrlOpen && this.ctrl ? this.ctrl : this.fast;
        ch?.send(payload);
        return;
      } catch {
        // Fall through to WS relay below
      }
    }

    if (allowWsFallback) {
      this.cb.sendSignal({ type: 'peer_relay', payload: message });
    }
  }

  handleRelayedMessage(msg: PeerDataMessage): void {
    // A probe must return over the same transport, even with a healthy RTC link.
    if(msg.type==='peer_ping' && msg.sentAt<0) {
      this.cb.sendSignal({type:'peer_relay',payload:{type:'peer_pong',sentAt:msg.sentAt,receivedAt:Date.now()}});
      return;
    }
    if(msg.type==='peer_pong' && msg.sentAt<0) {
      this.relay.reply(msg.sentAt,performance.now(),this.rttEst.getRttMs());
      return;
    }
    if (this.handleInternalPing(msg)) return;
    this.cb.onData(msg);
  }

  startRelayPingLoop(): void {
    this.stopPingLoop();
    this.pingTimer = window.setInterval(
      () => this.sendPing(),
      this.isP2pOpen() ? GAME_CONFIG.online.pingIntervalMs : 1200,
    );
    this.sendPing();
  }

  close(): void {
    this.retries = 0;
    this.stopPingLoop();
    this.closePeerOnly();
    this.rttEst.reset();
    this.remoteRttMs = 0;
    if (this.state !== 'idle' && this.state !== 'closed') {
      this.setState('closed', '');
    }
  }

  private createPc(retry:boolean): RTCPeerConnection {
    const pc = new RTCPeerConnection({
      iceServers: GAME_CONFIG.webrtc.iceServers.map((s) => ({ urls: s.urls })),
      bundlePolicy: 'max-bundle',
      iceCandidatePoolSize: retry ? 0 : GAME_CONFIG.webrtc.iceCandidatePoolSize,
    });

    pc.addEventListener('icecandidate', (ev) => {
      if (!ev.candidate || this.pc !== pc) return;
      this.cb.sendSignal({ type: 'peer_rtc_ice', candidate: serializeIce(ev.candidate) });
    });

    pc.addEventListener('connectionstatechange', () => {
      if (this.pc !== pc) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        if (!this.isP2pOpen()) {
          this.setState('failed', '');
        }
        if (this.role === 'host') {
          this.scheduleReconnect(pc);
        }
      } else if (pc.connectionState === 'connected') {
        if (this.isP2pOpen() && this.reconnectTimer !== null) {
          window.clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
      } else if (pc.connectionState === 'closed') {
        this.setState('closed', '');
      }
    });
    return pc;
  }

  private wireChannel(pc: RTCPeerConnection, ch: RTCDataChannel, isCtrl: boolean): void {
    ch.addEventListener('open', () => {
      if (this.pc !== pc || !isCtrl) return;
      this.retries = 0;
      if (this.connectTimer !== null) {
        window.clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      if (this.reconnectTimer !== null) {
        window.clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      // The previous route's RTT must not drive shot compensation on a new one.
      this.rttEst.reset();
      this.remoteRttMs=0;
      this.setState('open', this.candidateKind || 'P2P');
      this.startRelayPingLoop();
      void detectCandidateKind(pc).then((kind) => {
        if (this.pc === pc && this.state === 'open') {
          this.candidateKind = kind;
          this.cb.onState('open', kind);
        }
      });
    });

    ch.addEventListener('message', (ev) => {
      if (this.pc !== pc) return;
      const msg = parsePeerMessage(ev.data);
      if (!msg) return;
      if (this.handleInternalPing(msg)) return;
      this.cb.onData(msg);
    });

    ch.addEventListener('close', () => {
      if (this.pc !== pc || !isCtrl) return;
      this.setState('closed', '');
      this.rttEst.reset();
      this.remoteRttMs=0;
      this.startRelayPingLoop();
      this.scheduleReconnect(pc);
    });
  }

  private handleInternalPing(msg: PeerDataMessage): boolean {
    if (msg.type === 'peer_ping') {
      if (msg.echoRttMs !== undefined) {
        this.remoteRttMs = Math.round(msg.echoRttMs);
      }
      this.send({ type: 'peer_pong', sentAt: msg.sentAt, receivedAt: Date.now() }, !this.isP2pOpen());
      return true;
    }
    if (msg.type === 'peer_pong') {
      const rtt = this.rttEst.complete(
        msg.sentAt,
        performance.now(),
        Math.max(0, Date.now() - msg.sentAt),
      );
      this.cb.onRtt(rtt, this.rttEst.getJitterMs());
      return true;
    }
    return false;
  }

  private sendPing(): void {
    if(this.isP2pOpen() && this.cb.relayReady?.()) {
      const probe=this.relay.probe(performance.now(),this.rttEst.getRttMs());
      if(probe!==undefined) this.cb.sendSignal({type:'peer_relay',payload:{type:'peer_ping',sentAt:probe}});
    }
    const sentAt = Date.now();
    this.rttEst.markSent(sentAt, performance.now());
    const current = this.rttEst.getRttMs();
    this.send(
      { type: 'peer_ping', sentAt, echoRttMs: current > 0 ? current : undefined },
      !this.isP2pOpen(),
    );
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(pc: RTCPeerConnection): void {
    if (this.role !== 'host') return;
    if (this.retries >= GAME_CONFIG.online.maxReconnectAttempts) return;
    if (this.reconnectTimer !== null) return;
    const delay = this.retries===0 && canTryTurn() && pc.connectionState!=='disconnected' ? 0 : GAME_CONFIG.online.reconnectDelayMs * Math.pow(1.6, this.retries);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.pc !== pc || this.isP2pOpen()) return;
      this.retries += 1;
      void this.initiateOffer(true);
    }, delay);
  }

  private closePeerOnly(): void {
    if (this.connectTimer !== null) {
      window.clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const ctrl = this.ctrl;
    const fast = this.fast;
    const pc = this.pc;
    this.ctrl = null;
    this.fast = null;
    this.pc = null;
    this.pendingIce = [];
    try {
      ctrl?.close();
      fast?.close();
      pc?.close();
    } catch {
      // ignore close errors
    }
  }

  private setState(next: RtcLinkState, kind: string): void {
    if(next!=='open' || this.state!=='open') this.relay=new RelayComparison();
    this.state = next;
    this.candidateKind = kind;
    this.cb.onState(next, kind);
  }

  private async flushPendingIce(pc: RTCPeerConnection): Promise<void> {
    while (this.pendingIce.length > 0) {
      const next = this.pendingIce.shift();
      if (!next) continue;
      try {
        await pc.addIceCandidate(next);
      } catch {
        // Ignore stale candidate
      }
    }
  }
}
