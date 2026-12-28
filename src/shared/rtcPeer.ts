import { readPose, type PaddlePose } from './paddlePose.js';
import { type PhonePair, addTurnOnRetry, canTryTurn, detectCandidateKind } from './turn.client.js';
import { GAME_CONFIG } from './config.js';
import {
  validateIncomingMessage,
  type AnyProtocolMessage,
  type ClientToServerMessage,
  type RtcIceCandidatePayload,
  type ServerToClientMessage,
} from './protocol.js';
import { RttEstimator } from './rttEstimator.js';
import type { PlayerSlot } from './types.js';

export type RtcLinkState = 'idle' | 'connecting' | 'open' | 'failed' | 'closed';

interface ScreenRtcPeerSession {
  slot: PlayerSlot;
  pc: RTCPeerConnection;
  ctrl: RTCDataChannel;
  fast: RTCDataChannel;
  state: RtcLinkState;
  rttMs: number;
  candidateKind: string;
  pendingIce: RtcIceCandidatePayload[];
  connectTimer: number | null;
  reconnectTimer: number | null;
}


export interface ScreenRtcCallbacks {
  onPose?: (slot: PlayerSlot, pose:PaddlePose) => void;
  sendSignal: (msg: ClientToServerMessage) => void;
  onMessage: (slot: PlayerSlot, msg: ServerToClientMessage) => void;
  onState: (slot: PlayerSlot, state: RtcLinkState, candidateKind: string) => void;
  onRtt: (slot: PlayerSlot, rttMs: number) => void;
}

function serializeCandidate(cand: RTCIceCandidate): RtcIceCandidatePayload {
  return {
    candidate: cand.candidate,
    sdpMid: cand.sdpMid,
    sdpMLineIndex: cand.sdpMLineIndex,
    usernameFragment: cand.usernameFragment,
  };
}

function parseChannelMessage(data: unknown): AnyProtocolMessage | null {
  if (typeof data !== 'string') return null;
  try {
    const parsed = JSON.parse(data);
    const validated = validateIncomingMessage(parsed);
    return validated.ok ? validated.value : null;
  } catch {
    return null;
  }
}


/**
 * Manages direct WebRTC DataChannel connections from the big screen to each connected phone.
 * Reuses the existing WebSocket relay strictly for SDP/ICE signaling and seamless fallback.
 */
export class ScreenRtcHub {
  private sessions = new Map<PlayerSlot, ScreenRtcPeerSession>();
  private retryCounts = new Map<PlayerSlot, number>();
  private readonly cb: ScreenRtcCallbacks;

  constructor(cb: ScreenRtcCallbacks) {
    this.cb = cb;
  }

  isSupported(): boolean {
    return GAME_CONFIG.webrtc.enabled && typeof RTCPeerConnection !== 'undefined';
  }

  isOpen(slot: PlayerSlot): boolean {
    const s = this.sessions.get(slot);
    return Boolean(s && s.ctrl.readyState === 'open' && !['failed','disconnected'].includes(s.pc.connectionState));
  }

  getState(slot: PlayerSlot): RtcLinkState {
    return this.sessions.get(slot)?.state ?? 'idle';
  }

  getRttMs(slot: PlayerSlot): number {
    return this.sessions.get(slot)?.rttMs ?? 0;
  }

  getCandidateKind(slot: PlayerSlot): string {
    return this.sessions.get(slot)?.candidateKind ?? '';
  }

  private scheduleReconnect(slot: PlayerSlot, session: ScreenRtcPeerSession): void {
    const retries = this.retryCounts.get(slot) ?? 0;
    if (retries >= GAME_CONFIG.webrtc.maxReconnectAttempts) return;
    if (session.reconnectTimer !== null) return;
    const delay = retries===0 && canTryTurn() && session.pc.connectionState!=='disconnected' ? 0 : GAME_CONFIG.webrtc.reconnectDelayMs * Math.pow(1.6, retries);
    session.reconnectTimer = window.setTimeout(() => {
      session.reconnectTimer = null;
      if (this.sessions.get(slot) !== session || this.isOpen(slot)) return;
      this.retryCounts.set(slot, retries + 1);
      void this.initiateOffer(slot, true);
    }, delay);
  }

  async initiateOffer(slot: PlayerSlot, isRetry = false): Promise<void> {
    if (!this.isSupported()) return;
    if (!isRetry) this.retryCounts.set(slot, 0);
    this.closePeer(slot);

    const pc = new RTCPeerConnection({
      iceServers: GAME_CONFIG.webrtc.iceServers.map((s) => ({ urls: s.urls })),
      bundlePolicy: 'max-bundle',
      iceCandidatePoolSize: isRetry ? 0 : GAME_CONFIG.webrtc.iceCandidatePoolSize,
    });

    // Reliable ordered channel for swings, state, and feedback.
    const ctrl = pc.createDataChannel('ctrl', { ordered: true });
    // Unreliable zero-retransmit UDP-like channel for pings, telemetry, and low-latency swing fast-path.
    const fast = pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 });

    const session: ScreenRtcPeerSession = {
      slot,
      pc,
      ctrl,
      fast,
      state: 'connecting',
      rttMs: 0,
      candidateKind: '',
      pendingIce: [],
      connectTimer: null,
      reconnectTimer: null,
    };
    this.sessions.set(slot, session);
    this.cb.onState(slot, 'connecting', '');

    session.connectTimer = window.setTimeout(() => {
      const current = this.sessions.get(slot);
      if (current === session && current.ctrl.readyState !== 'open') {
        current.state = 'failed';
        this.cb.onState(slot, 'failed', '');
        this.scheduleReconnect(slot, session);
      }
    }, !isRetry && canTryTurn() ? GAME_CONFIG.webrtc.directAttemptMs : GAME_CONFIG.webrtc.connectTimeoutMs);

    const wireChannel = (ch: RTCDataChannel, isCtrl: boolean) => {
      ch.addEventListener('open', () => {
        const current = this.sessions.get(slot);
        if (current !== session || !isCtrl) return;
        this.retryCounts.set(slot, 0);
        if (session.connectTimer !== null) {
          window.clearTimeout(session.connectTimer);
          session.connectTimer = null;
        }
        if (session.reconnectTimer !== null) {
          window.clearTimeout(session.reconnectTimer);
          session.reconnectTimer = null;
        }
        session.state = 'open';
        this.cb.onState(slot, 'open', session.candidateKind || 'P2P');
        void detectCandidateKind(pc,'STUN').then((kind) => {
          if (this.sessions.get(slot) === session && session.state === 'open') {
            session.candidateKind = kind;
            this.cb.onState(slot, 'open', kind);
          }
        });
      });

      let poseSeq=0;
      ch.addEventListener('message', (ev) => {
        if(this.sessions.get(slot)!==session) return;
        if(!isCtrl && typeof ev.data==='string' && ev.data.startsWith('w:')) {
          const pose=readPose(ev.data,poseSeq);
          if(pose) {poseSeq=pose.seq;this.cb.onPose?.(slot,pose);}
          return;
        }
        const msg = parseChannelMessage(ev.data);
        if (!msg) return;
        if (msg.type === 'ping') {
          if (msg.echoRttMs !== undefined) {
            session.rttMs = Math.round(msg.echoRttMs);
            this.cb.onRtt(slot, session.rttMs);
          }
          const pong = JSON.stringify({
            type: 'pong',
            sentAt: msg.sentAt,
            receivedAt: Date.now(),
          });
          if (session.fast.readyState === 'open') session.fast.send(pong);
          else if (session.ctrl.readyState === 'open') session.ctrl.send(pong);
          return;
        }
        if (msg.type === 'pong') {
          return;
        }
        this.cb.onMessage(slot, {
          ...(msg as ServerToClientMessage),
          playerNumber: slot,
        } as ServerToClientMessage);
      });

      ch.addEventListener('close', () => {
        if (this.sessions.get(slot) !== session || !isCtrl) return;
        session.state = 'closed';
        this.cb.onState(slot, 'closed', '');
        this.scheduleReconnect(slot,session);
      });
    };

    wireChannel(ctrl, true);
    wireChannel(fast, false);

    pc.addEventListener('icecandidate', (ev) => {
      if (!ev.candidate || this.sessions.get(slot) !== session) return;
      this.cb.sendSignal({
        type: 'rtc_ice',
        targetPlayer: slot,
        candidate: serializeCandidate(ev.candidate),
      });
    });

    pc.addEventListener('connectionstatechange', () => {
      if (this.sessions.get(slot) !== session) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        if (session.ctrl.readyState !== 'open') {
          session.state = 'failed';
          this.cb.onState(slot, 'failed', '');
        }
        // Automatically recover P2P after a Wi-Fi blip instead of staying stuck on high-ping WS relay!
        this.scheduleReconnect(slot, session);
      } else if (pc.connectionState === 'connected') {
        if (this.isOpen(slot) && session.reconnectTimer !== null) {
          window.clearTimeout(session.reconnectTimer);
          session.reconnectTimer = null;
        }
      } else if (pc.connectionState === 'closed') {
        session.state = 'closed';
        this.cb.onState(slot, 'closed', '');
      }
    });

    try {
      let relay=false;
      if(isRetry) {
        relay=await addTurnOnRetry(pc);
        if(this.sessions.get(slot)!==session) return;
      }
      const offer = await pc.createOffer();
      if (this.sessions.get(slot) !== session) return;
      await pc.setLocalDescription(offer);
      if (this.sessions.get(slot)===session && offer.sdp) {
        this.cb.sendSignal({
          type: 'rtc_offer',
          retry:relay||undefined,
          targetPlayer: slot,
          sdp: offer.sdp,
        });
      }
    } catch {
      if (this.sessions.get(slot) === session) {
        session.state = 'failed';
        this.cb.onState(slot, 'failed', '');
      }
    }
  }

  async handleAnswer(slot: PlayerSlot, sdp: string): Promise<void> {
    const session = this.sessions.get(slot);
    if (!session) return;
    try {
      await session.pc.setRemoteDescription({ type: 'answer', sdp });
      await this.flushPendingIce(session);
    } catch {
      session.state = 'failed';
      this.cb.onState(slot, 'failed', '');
    }
  }

  async handleIce(slot: PlayerSlot, candidate: RtcIceCandidatePayload): Promise<void> {
    const session = this.sessions.get(slot);
    if (!session) return;
    if (!session.pc.remoteDescription) {
      session.pendingIce.push(candidate);
      return;
    }
    try {
      await session.pc.addIceCandidate(candidate);
    } catch {
      // Ignore stale/incompatible candidate
    }
  }

  send(slot: PlayerSlot, message: ClientToServerMessage): boolean {
    const session = this.sessions.get(slot);
    if (!session || ['failed','disconnected'].includes(session.pc.connectionState)) return false;
    const isUnreliable =
      message.type === 'sensor_sample' || message.type === 'ping' || message.type === 'pong';
    const target = isUnreliable && session.fast.readyState === 'open' ? session.fast : session.ctrl;
    if (target.readyState !== 'open') return false;
    try {
      target.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  closePeer(slot: PlayerSlot): void {
    const session = this.sessions.get(slot);
    if (!session) return;
    this.sessions.delete(slot);
    if (session.connectTimer !== null) {
      window.clearTimeout(session.connectTimer);
      session.connectTimer = null;
    }
    if (session.reconnectTimer !== null) {
      window.clearTimeout(session.reconnectTimer);
      session.reconnectTimer = null;
    }
    try {
      session.ctrl.close();
      session.fast.close();
      session.pc.close();
    } catch {
      // ignore close errors
    }
    this.cb.onState(slot, 'closed', '');
  }

  closeAll(): void {
    for (const slot of [...this.sessions.keys()]) {
      this.closePeer(slot);
    }
  }

  private async flushPendingIce(session: ScreenRtcPeerSession): Promise<void> {
    while (session.pendingIce.length > 0) {
      const next = session.pendingIce.shift();
      if (!next) continue;
      try {
        await session.pc.addIceCandidate(next);
      } catch {
        // Ignore stale candidate
      }
    }
  }
}

export interface ControllerRtcCallbacks {
  sendSignal: (msg: ClientToServerMessage) => void;
  onMessage: (msg: ServerToClientMessage) => void;
  onState: (state: RtcLinkState, candidateKind: string) => void;
  onRtt: (rttMs: number) => void;
}

/**
 * Direct WebRTC DataChannel peer for the phone controller.
 * Falls back cleanly to WebSocket whenever the DataChannel is not open.
 */
export class ControllerRtcLink {
  private pc: RTCPeerConnection | null = null;
  private ctrl: RTCDataChannel | null = null;
  private fast: RTCDataChannel | null = null;
  private state: RtcLinkState = 'idle';
  private rttEst = new RttEstimator();
  private candidateKind = '';
  private pendingIce: RtcIceCandidatePayload[] = [];
  private pingTimer: number | null = null;
  private readonly cb: ControllerRtcCallbacks;

  constructor(cb: ControllerRtcCallbacks) {
    this.cb = cb;
  }

  isSupported(): boolean {
    return GAME_CONFIG.webrtc.enabled && typeof RTCPeerConnection !== 'undefined';
  }

  isOpen(): boolean {
    return Boolean(this.ctrl && this.ctrl.readyState === 'open' && this.pc && !['failed','disconnected'].includes(this.pc.connectionState));
  }

  getState(): RtcLinkState {
    return this.state;
  }

  getRttMs(): number {
    return this.rttEst.getRttMs();
  }

  getJitterMs(): number {
    return this.rttEst.getJitterMs();
  }

  getCandidateKind(): string {
    return this.candidateKind;
  }

  async handleOffer(sdp: string, pair?:PhonePair): Promise<void> {
    if (!this.isSupported()) return;
    // Trickle ICE may arrive before its offer on the signaling relay.
    const earlyCandidates = this.pc ? [] : this.pendingIce;
    this.close();
    this.pendingIce = earlyCandidates;

    const pc = new RTCPeerConnection({
      iceServers: GAME_CONFIG.webrtc.iceServers.map((s) => ({ urls: s.urls })),
      bundlePolicy: 'max-bundle',
      iceCandidatePoolSize: pair ? 0 : GAME_CONFIG.webrtc.iceCandidatePoolSize,
    });
    this.pc = pc;
    this.setState('connecting', '');

    pc.addEventListener('datachannel', (ev) => {
      if (this.pc !== pc) return;
      const ch = ev.channel;
      if (ch.label === 'ctrl') {
        this.ctrl = ch;
        this.wireChannel(pc, ch, true);
      } else if (ch.label === 'fast') {
        this.fast = ch;
        this.wireChannel(pc, ch, false);
      }
    });

    pc.addEventListener('icecandidate', (ev) => {
      if (!ev.candidate || this.pc !== pc) return;
      this.cb.sendSignal({
        type: 'rtc_ice',
        candidate: serializeCandidate(ev.candidate),
      });
    });

    pc.addEventListener('connectionstatechange', () => {
      if (this.pc !== pc) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        if (!this.isOpen()) {
          this.stopPingLoop();
          this.setState('failed', '');
        }
      } else if (pc.connectionState === 'closed') {
        this.stopPingLoop();
        this.setState('closed', '');
      }
    });

    try {
      if(pair) {
        await addTurnOnRetry(pc,pair);
        if(this.pc!==pc) return;
      }
      await pc.setRemoteDescription({ type: 'offer', sdp });
      await this.flushPendingIce(pc);
      const answer = await pc.createAnswer();
      if (this.pc !== pc) return;
      await pc.setLocalDescription(answer);
      if (this.pc===pc && answer.sdp) {
        this.cb.sendSignal({ type: 'rtc_answer', sdp: answer.sdp });
      }
    } catch {
      if (this.pc === pc) {
        this.setState('failed', '');
      }
    }
  }

  async handleIce(candidate: RtcIceCandidatePayload): Promise<void> {
    if (!this.pc) {
      this.pendingIce.push(candidate);
      return;
    }
    if (!this.pc.remoteDescription) {
      this.pendingIce.push(candidate);
      return;
    }
    try {
      await this.pc.addIceCandidate(candidate);
    } catch {
      // Ignore stale candidate
    }
  }

  // Never queue visual hints behind gameplay or relay them through the web server.
  sendPose(packet:string) {
    const channel=this.fast;
    if(!this.isOpen() || channel?.readyState!=='open' || channel.bufferedAmount>0) return;
    try {channel.send(packet);} catch { /* A closing channel may drop an optional pose. */ }
  }

  send(message: ClientToServerMessage): boolean {
    if (this.pc && ['disconnected', 'failed'].includes(this.pc.connectionState)) return false;
    const fastOpen = this.fast?.readyState === 'open';
    const ctrlOpen = this.ctrl?.readyState === 'open';
    if (!fastOpen && !ctrlOpen) return false;

    const payload = JSON.stringify(message);
    try {
      // Telemetry backpressure: drop optional sensor frames if the UDP queue is backing up (zero bufferbloat!).
      if (message.type === 'sensor_sample') {
        if (!fastOpen || !this.fast) return false;
        if (this.fast.bufferedAmount > GAME_CONFIG.webrtc.maxTelemetryBufferedBytes) return true;
        this.fast.send(payload);
        return true;
      }

      if (message.type === 'ping' || message.type === 'pong') {
        const target = fastOpen && this.fast ? this.fast : this.ctrl;
        target?.send(payload);
        return true;
      }

      // Redundant low-latency fast-path for swings: zero-retransmit UDP arrives first,
      // reliable ctrl guarantees delivery on packet loss; screen deduplicates by source:seq!
      if (message.type === 'swing') {
        if (fastOpen && this.fast) this.fast.send(payload);
        if (ctrlOpen && this.ctrl) this.ctrl.send(payload);
        return true;
      }

      // Press and release must stay ordered. Fall back to WebSocket during setup.
      if (message.type === 'move_input' && !ctrlOpen) return false;

      const target = ctrlOpen && this.ctrl ? this.ctrl : this.fast;
      target?.send(payload);
      return true;
    } catch {
      return false;
    }
  }

  close(): void {
    this.stopPingLoop();
    const pc = this.pc;
    const ctrl = this.ctrl;
    const fast = this.fast;
    this.pc = null;
    this.ctrl = null;
    this.fast = null;
    this.pendingIce = [];
    this.rttEst.reset();
    this.candidateKind = '';
    try {
      ctrl?.close();
      fast?.close();
      pc?.close();
    } catch {
      // ignore close errors
    }
    if (this.state !== 'idle' && this.state !== 'closed') {
      this.setState('closed', '');
    }
  }

  private wireChannel(pc: RTCPeerConnection, ch: RTCDataChannel, isCtrl: boolean): void {
    ch.addEventListener('open', () => {
      if (this.pc !== pc || !isCtrl) return;
      this.setState('open', this.candidateKind || 'P2P');
      this.startPingLoop();
      this.sendPing();
      void detectCandidateKind(pc,'STUN').then((kind) => {
        if (this.pc === pc && this.state === 'open') {
          this.candidateKind = kind;
          this.cb.onState('open', kind);
        }
      });
    });

    ch.addEventListener('message', (ev) => {
      if (this.pc !== pc) return;
      const msg = parseChannelMessage(ev.data);
      if (!msg) return;
      if (msg.type === 'pong') {
        const rtt = this.rttEst.complete(msg.sentAt, performance.now(), Math.max(0, Date.now() - msg.sentAt));
        this.cb.onRtt(rtt);
        return;
      }
      this.cb.onMessage(msg as ServerToClientMessage);
    });

    ch.addEventListener('close', () => {
      if (this.pc !== pc || !isCtrl) return;
      this.stopPingLoop();
      this.setState('closed', '');
    });
  }

  private sendPing(): void {
    const sentAt = Date.now();
    this.rttEst.markSent(sentAt, performance.now());
    const currentRtt = this.rttEst.getRttMs();
    this.send({
      type: 'ping',
      sentAt,
      echoRttMs: currentRtt > 0 ? currentRtt : undefined,
    });
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingTimer = window.setInterval(() => this.sendPing(), GAME_CONFIG.webrtc.pingIntervalMs);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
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
