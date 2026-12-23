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

async function detectCandidateKind(pc: RTCPeerConnection): Promise<string> {
  try {
    const stats = await pc.getStats();
    let localId = '';
    stats.forEach((report) => {
      if (report.type === 'transport' && report.selectedCandidatePairId) {
        const pair = stats.get(report.selectedCandidatePairId) as
          | { localCandidateId?: string }
          | undefined;
        if (pair?.localCandidateId) localId = pair.localCandidateId;
      }
      if (!localId && report.type === 'candidate-pair' && report.nominated && report.state === 'succeeded') {
        localId = String(report.localCandidateId ?? '');
      }
    });
    if (localId) {
      const local = stats.get(localId) as { candidateType?: string } | undefined;
      if (local?.candidateType === 'host' || local?.candidateType === 'prflx') return 'LAN';
      if (local?.candidateType === 'srflx') return 'P2P';
      if (local?.candidateType === 'relay') return 'RELAY';
    }
  } catch {
    // diagnostic only
  }
  return 'P2P';
}

export interface ScreenPeerCallbacks {
  sendSignal: (msg: ClientToServerMessage) => void;
  onData: (msg: PeerDataMessage) => void;
  onState: (state: RtcLinkState, candidateKind: string) => void;
  onRtt: (rttMs: number, jitterMs: number) => void;
}

/**
 * Direct Screen-to-Screen WebRTC DataChannel link for Online 1v1.
 * Keeps Cloudflare/WS relay completely out of the live gameplay loop once P2P opens,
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
  private remoteRttMs = 0;
  private connectTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private retries = 0;

  constructor(role: PeerRole, cb: ScreenPeerCallbacks) {
    this.role = role;
    this.cb = cb;
  }

  isSupported(): boolean {
    return GAME_CONFIG.webrtc.enabled && typeof RTCPeerConnection !== 'undefined';
  }

  isP2pOpen(): boolean {
    return Boolean(this.ctrl && this.ctrl.readyState === 'open');
  }

  getState(): RtcLinkState {
    return this.state;
  }

  getCandidateKind(): string {
    return this.candidateKind;
  }

  getRttMs(): number {
    return this.rttEst.getRttMs() || this.remoteRttMs;
  }

  getJitterMs(): number {
    return this.rttEst.getJitterMs();
  }

  getBadgeInfo(relayConnected: boolean): { text: string; isP2p: boolean } {
    const rtt = this.getRttMs();
    const jitter = this.getJitterMs();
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

    const pc = this.createPc();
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
    }, GAME_CONFIG.online.connectTimeoutMs);

    try {
      const offer = await pc.createOffer();
      if (this.pc !== pc) return;
      await pc.setLocalDescription(offer);
      if (offer.sdp) {
        this.cb.sendSignal({ type: 'peer_rtc_offer', sdp: offer.sdp });
      }
    } catch {
      if (this.pc === pc) {
        this.setState('failed', '');
        this.scheduleReconnect(pc);
      }
    }
  }

  async handleOffer(sdp: string): Promise<void> {
    if (this.role !== 'guest' || !this.isSupported()) return;
    // Trickle ICE may arrive before its offer on the signaling relay.
    const earlyCandidates = this.pc ? [] : this.pendingIce;
    this.closePeerOnly();
    this.pendingIce = earlyCandidates;

    const pc = this.createPc();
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
      await pc.setRemoteDescription({ type: 'offer', sdp });
      await this.flushPendingIce(pc);
      const answer = await pc.createAnswer();
      if (this.pc !== pc) return;
      await pc.setLocalDescription(answer);
      if (answer.sdp) {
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

    if (ctrlOpen || (fastOpen && message.type !== 'guest_move')) {
      const payload = JSON.stringify(message);
      try {
        if (message.type === 'host_snap') {
          if (fastOpen && this.fast) {
            if (this.fast.bufferedAmount <= GAME_CONFIG.online.maxSnapBufferedBytes) {
              this.fast.send(payload);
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

  private createPc(): RTCPeerConnection {
    const pc = new RTCPeerConnection({
      iceServers: GAME_CONFIG.webrtc.iceServers.map((s) => ({ urls: s.urls })),
      bundlePolicy: 'max-bundle',
      iceCandidatePoolSize: GAME_CONFIG.webrtc.iceCandidatePoolSize,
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
        if (this.reconnectTimer !== null) {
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
      this.startRelayPingLoop();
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
    const delay = GAME_CONFIG.online.reconnectDelayMs * Math.pow(1.6, this.retries);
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
