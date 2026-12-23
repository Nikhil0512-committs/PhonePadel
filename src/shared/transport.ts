import type { ClientToServerMessage, ServerToClientMessage } from './protocol.js';

export type TransportStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

/**
 * Single transport abstraction so WebRTC DataChannels can replace WebSockets later
 * without changing screen or controller logic.
 */
export interface ConnectionTransport {
  readonly status: TransportStatus;
  readonly rttMs: number;
  connect(): void;
  disconnect(): void;
  send(message: ClientToServerMessage): void;
  onMessage(handler: (message: ServerToClientMessage) => void): () => void;
  onStatus(handler: (status: TransportStatus) => void): () => void;
  onRtt(handler: (rttMs: number) => void): () => void;
}
