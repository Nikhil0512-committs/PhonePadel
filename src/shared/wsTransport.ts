import { GAME_CONFIG } from './config.js';
import {
  validateIncomingMessage,
  type ClientToServerMessage,
  type ServerToClientMessage,
} from './protocol.js';
import { RttEstimator } from './rttEstimator.js';
import type { ConnectionTransport, TransportStatus } from './transport.js';

export interface WsTransportOptions {
  url?: string;
  autoReconnect?: boolean;
  pingIntervalMs?: number;
}

function buildDefaultWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export class WebSocketTransport implements ConnectionTransport {
  private ws: WebSocket | null = null;
  private _status: TransportStatus = 'disconnected';
  private rttEst = new RttEstimator();
  private readonly url: string;
  private readonly autoReconnect: boolean;
  private pingIntervalMs: number;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private lastResponse=0;
  private manualClose = false;

  private messageHandlers = new Set<(message: ServerToClientMessage) => void>();
  private statusHandlers = new Set<(status: TransportStatus) => void>();
  private rttHandlers = new Set<(rttMs: number) => void>();

  constructor(options: WsTransportOptions = {}) {
    this.url = options.url ?? buildDefaultWsUrl();
    this.autoReconnect = options.autoReconnect ?? true;
    this.pingIntervalMs = options.pingIntervalMs ?? GAME_CONFIG.server.pingIntervalMs;
  }

  get status(): TransportStatus {
    return this._status;
  }

  get rttMs(): number {
    return this.rttEst.getRttMs();
  }

  get jitterMs(): number {
    return this.rttEst.getJitterMs();
  }

  /** Adjusts heartbeat frequency (e.g., slower when WebRTC P2P is active, faster during WS fallback). */
  setPingIntervalMs(ms: number): void {
    const safe = Math.max(300, Math.round(ms));
    if (safe === this.pingIntervalMs) return;
    this.pingIntervalMs = safe;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.startPingLoop();
    }
  }

  connect(): void {
    this.manualClose = false;
    this.clearReconnectTimer();
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.setStatus(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');
    try {
      const ws = new WebSocket(this.url);
      this.ws = ws;

      ws.addEventListener('open', () => {
        if(this.ws!==ws) return;
        this.lastResponse=performance.now();
        this.setStatus('connected');
        this.startPingLoop();
        this.sendPing();
      });

      ws.addEventListener('message', (event) => {
        if (this.ws!==ws || typeof event.data !== 'string') return;
        this.lastResponse=performance.now();
        this.reconnectAttempt=0;
        let parsed: unknown;
        try {
          parsed = JSON.parse(event.data);
        } catch {
          return;
        }
        const validated = validateIncomingMessage(parsed);
        if (!validated.ok) return;
        const msg = validated.value;

        if (msg.type === 'ping') {
          this.send({ type: 'pong', sentAt: msg.sentAt, receivedAt: Date.now() });
          return;
        }
        if (msg.type === 'pong') {
          const rtt = this.rttEst.complete(msg.sentAt, performance.now(), Math.max(0, Date.now() - msg.sentAt));
          for (const handler of this.rttHandlers) handler(rtt);
          return;
        }

        for (const handler of this.messageHandlers) {
          handler(msg as ServerToClientMessage);
        }
      });

      ws.addEventListener('close', () => {
        if(this.ws!==ws) return;
        this.stopPingLoop();
        this.rttEst.reset();
        this.ws = null;
        if (this.manualClose) {
          this.setStatus('disconnected');
          return;
        }
        if (this.autoReconnect) {
          this.scheduleReconnect();
        } else {
          this.setStatus('disconnected');
        }
      });

      ws.addEventListener('error', () => {
        // close listener handles status transition and reconnect
      });
    } catch {
      if (this.autoReconnect && !this.manualClose) {
        this.scheduleReconnect();
      } else {
        this.setStatus('disconnected');
      }
    }
  }

  disconnect(): void {
    this.manualClose = true;
    this.clearReconnectTimer();
    this.stopPingLoop();
    this.rttEst.reset();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.setStatus('disconnected');
  }

  send(message: ClientToServerMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if(message.type==='peer_relay' && message.payload.type==='host_snap' &&
       this.ws.bufferedAmount>GAME_CONFIG.online.maxSnapBufferedBytes) return;
    // Drop optional telemetry if WS socket buffer is backing up so swings never queue behind it.
    if (message.type === 'sensor_sample' && this.ws.bufferedAmount > GAME_CONFIG.webrtc.maxTelemetryBufferedBytes) {
      return;
    }
    this.ws.send(JSON.stringify(message));
  }

  onMessage(handler: (message: ServerToClientMessage) => void): () => void {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  onStatus(handler: (status: TransportStatus) => void): () => void {
    this.statusHandlers.add(handler);
    return () => this.statusHandlers.delete(handler);
  }

  onRtt(handler: (rttMs: number) => void): () => void {
    this.rttHandlers.add(handler);
    return () => this.rttHandlers.delete(handler);
  }

  private setStatus(next: TransportStatus): void {
    if (this._status === next) return;
    this._status = next;
    for (const handler of this.statusHandlers) handler(next);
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
    this.pingTimer = window.setInterval(() => {
      // Recover half-open sockets even if the network never delivers a close.
      if(performance.now()-this.lastResponse>Math.max(20000,this.pingIntervalMs*5)) {
        const stale=this.ws;
        this.ws=null;
        this.stopPingLoop();
        this.rttEst.reset();
        stale?.close();
        if(this.autoReconnect && !this.manualClose) this.scheduleReconnect();
        else this.setStatus('disconnected');
        return;
      }
      this.sendPing();
    }, this.pingIntervalMs);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(): void {
    this.clearReconnectTimer();
    this.setStatus('reconnecting');
    const delay = Math.min(8000, 400 * Math.pow(1.6, this.reconnectAttempt))*(.85+.3*Math.random());
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => this.connect(), delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
