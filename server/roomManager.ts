import crypto from 'node:crypto';
import { GAME_CONFIG } from '../src/shared/config.js';
import type {
  ClientToServerMessage,
  ServerToClientMessage,
} from '../src/shared/protocol.js';
import type { ConnectedPlayerInfo, Handedness, PlayerSlot } from '../src/shared/types.js';

export interface SocketSender {
  sessionKey?: string;
  send(message: ServerToClientMessage): void;
  close?(code?: number, reason?: string): void;
}

interface PlayerRecord {
  slot: PlayerSlot;
  token: string;
  socket: SocketSender | null;
  connected: boolean;
  calibrated: boolean;
  ready: boolean;
  hand: Handedness;
  rttMs: number;
  lastSeenAt: number;
  relayUntil?:number;
}

interface RoomRecord {
  pin:string;
  pinFailures:number;
  retryAt:number;
  code: string;
  screenToken: string;
  screenSocket: SocketSender | null;
  guestScreenToken: string | null;
  guestScreenSocket: SocketSender | null;
  players: Map<PlayerSlot, PlayerRecord>;
  createdAt: number;
  lastActivityAt: number;
  emptySinceAt: number | null;
}

type SocketAttachment =
  | { role: 'screen'; roomCode: string }
  | { role: 'guest_screen'; roomCode: string }
  | { role: 'player'; roomCode: string; slot: PlayerSlot };

export interface RoomManagerOptions {
  now?: () => number;
  randomByte?: () => number;
}

/**
 * In-memory room & message relay manager.
 * Holds no game physics or scoring state — only rooms, tokens, slots, and message routing.
 */
export class RoomManager {
  private rooms = new Map<string, RoomRecord>();
  private socketAttachments = new WeakMap<SocketSender, SocketAttachment>();
  private readonly now: () => number;
  private readonly randomByte: () => number;

  constructor(options: RoomManagerOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.randomByte = options.randomByte ?? (() => crypto.randomBytes(1)[0] ?? 0);
  }

  pairedAccount(code:unknown,token:unknown,pin:unknown){
    if(typeof code!=='string'||typeof token!=='string'||!token||typeof pin!=='string')return;
    const room=this.rooms.get(code), player=room?.players.get(1);
    if(!room?.screenSocket?.sessionKey || !player?.connected || !player.socket || player.token!==token)return;
    const now=this.now();
    if(now>=room.retryAt){room.pinFailures=0;room.retryAt=now+60000;}
    if(room.pinFailures>=5)return;
    if(room.pin!==pin){room.pinFailures++;return;}
    return {key:room.screenSocket.sessionKey,room:room.code,screenToken:room.screenToken};
  }

  controllerRelaySession(code:unknown,token:unknown) {
    if(typeof code!=='string'||typeof token!=='string'||!token) return;
    const room=this.rooms.get(code);
    if(!room?.screenSocket?.sessionKey) return;
    for(const p of room.players.values()){
      if(p.connected && p.socket && p.token===token && (p.relayUntil??0)>this.now())
        return room.screenSocket.sessionKey;
    }
  }

  hasRelayPeer(key:string) {
    if(!key) return false;
    for(const room of this.rooms.values()) {
      if(!room.screenSocket) continue;
      if(room.guestScreenSocket?.sessionKey===key) return true;
      if(room.screenSocket.sessionKey===key && (room.guestScreenSocket ||
         [...room.players.values()].some(p=>p.connected && p.socket))) return true;
    }
    return false;
  }

  onlineSessions():string[] {
    const ids=new Set<string>();
    for(const room of this.rooms.values()){
      const key=room.screenSocket?.sessionKey;
      if(key) ids.add(key);
    }
    return [...ids];
  }

  matchSessions(code: string, token: string) {
    const room = this.rooms.get(code);
    if (!room || room.screenToken !== token || !room.screenSocket?.sessionKey) return;
    return { host: room.screenSocket.sessionKey, guest: room.guestScreenSocket?.sessionKey ?? '' };
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  hasRoom(code: string): boolean {
    return this.rooms.has(code.toUpperCase());
  }

  getPlayersSnapshot(code: string): ConnectedPlayerInfo[] {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return [];
    const list: ConnectedPlayerInfo[] = [];
    for (const slot of [1, 2] as PlayerSlot[]) {
      const p = room.players.get(slot);
      if (p) {
        list.push({
          slot: p.slot,
          connected: p.connected,
          calibrated: p.calibrated,
          ready: p.ready,
          hand: p.hand,
          rttMs: p.rttMs,
        });
      }
    }
    return list;
  }

  handleMessage(socket: SocketSender, message: ClientToServerMessage): void {
    const ts = this.now();

    if (message.type === 'ping') {
      const att = this.socketAttachments.get(socket);
      if (att && att.role === 'player' && message.echoRttMs !== undefined) {
        const room = this.rooms.get(att.roomCode);
        const player = room?.players.get(att.slot);
        if (player) {
          player.rttMs = Math.round(message.echoRttMs);
          player.lastSeenAt = ts;
        }
      }
      socket.send({
        type: 'pong',
        sentAt: message.sentAt,
        receivedAt: ts,
      });
      return;
    }

    if (message.type === 'pong') {
      const att = this.socketAttachments.get(socket);
      if (att && att.role === 'player') {
        const room = this.rooms.get(att.roomCode);
        const player = room?.players.get(att.slot);
        if (player) {
          player.rttMs = Math.max(0, Math.round(ts - message.sentAt));
          player.lastSeenAt = ts;
        }
      }
      return;
    }

    if (message.type === 'create_room') {
      this.createRoom(socket, ts);
      return;
    }

    if (message.type === 'join') {
      this.joinRoom(socket, message.roomCode.toUpperCase(), message.playerToken, ts);
      return;
    }

    if (message.type === 'join_guest_screen') {
      this.joinGuestScreen(socket, message.roomCode.toUpperCase(), message.guestToken, ts);
      return;
    }

    const attachment = this.socketAttachments.get(socket);
    if (!attachment) {
      socket.send({
        type: 'error',
        code: 'NOT_JOINED',
        message: 'Create or join a room before sending messages.',
      });
      return;
    }

    const room = this.rooms.get(attachment.roomCode);
    if (!room) {
      socket.send({
        type: 'error',
        code: 'ROOM_NOT_FOUND',
        message: 'Room expired or does not exist.',
      });
      return;
    }

    room.lastActivityAt = ts;

    if (attachment.role === 'player') {
      const player = room.players.get(attachment.slot);
      if (!player) return;
      player.lastSeenAt = ts;

      switch (message.type) {
        case 'swing':
        case 'sensor_sample':
        case 'menu_action':
        case 'move_input':
        case 'rtc_answer':
        case 'rtc_ice':
          room.screenSocket?.send({
            ...message,
            playerNumber: attachment.slot,
          });
          break;
        case 'ready':
          player.ready = message.ready;
          if (message.hand) player.hand = message.hand;
          if (typeof message.calibrated === 'boolean') player.calibrated = message.calibrated;
          room.screenSocket?.send({
            ...message,
            playerNumber: attachment.slot,
          });
          break;
        default:
          socket.send({
            type: 'error',
            code: 'FORBIDDEN_MESSAGE',
            message: `Controllers cannot send ${message.type}.`,
          });
          break;
      }
      return;
    }

    // Guest screen-originated signaling & relay messages (forwards strictly to host screenSocket)
    if (attachment.role === 'guest_screen') {
      switch (message.type) {
        case 'peer_rtc_offer':
        case 'peer_rtc_answer':
        case 'peer_rtc_ice':
        case 'peer_relay':
          room.screenSocket?.send(message);
          break;
        default:
          socket.send({
            type: 'error',
            code: 'FORBIDDEN_MESSAGE',
            message: `Guest screens cannot send ${message.type}.`,
          });
          break;
      }
      return;
    }

    // Screen-originated messages
    switch (message.type) {
      case 'feedback': {
        if (message.targetPlayer) {
          room.players.get(message.targetPlayer)?.socket?.send(message);
        } else {
          for (const p of room.players.values()) {
            if (p.connected) p.socket?.send(message);
          }
        }
        break;
      }
      case 'state': {
        for (const p of room.players.values()) {
          if (p.connected) p.socket?.send(message);
        }
        break;
      }
      case 'rtc_offer':
      case 'rtc_ice': {
        if (message.targetPlayer) {
          const player=room.players.get(message.targetPlayer);
          if(player?.connected && player.socket) {
            if(message.type==='rtc_offer') player.relayUntil=message.retry ? this.now()+15000 : 0;
            player.socket.send(message);
          }
        }
        break;
      }
      case 'peer_rtc_offer':
      case 'peer_rtc_answer':
      case 'peer_rtc_ice':
      case 'peer_relay': {
        room.guestScreenSocket?.send(message);
        break;
      }
      default:
        socket.send({
          type: 'error',
          code: 'FORBIDDEN_MESSAGE',
          message: `Screens cannot send ${message.type}.`,
        });
        break;
    }
  }

  handleDisconnect(socket: SocketSender): void {
    const attachment = this.socketAttachments.get(socket);
    if (!attachment) return;
    this.socketAttachments.delete(socket);

    const room = this.rooms.get(attachment.roomCode);
    if (!room) return;
    const ts = this.now();

    if (attachment.role === 'screen') {
      if (room.screenSocket === socket) {
        room.screenSocket = null;
        room.guestScreenSocket?.send({
          type: 'guest_screen_status',
          connected: Boolean(room.guestScreenSocket),
          hostConnected: false,
        });
      }
    } else if (attachment.role === 'guest_screen') {
      if (room.guestScreenSocket === socket) {
        room.guestScreenSocket = null;
        room.screenSocket?.send({
          type: 'guest_screen_status',
          connected: false,
          hostConnected: Boolean(room.screenSocket),
        });
      }
    } else {
      const player = room.players.get(attachment.slot);
      if (player && player.socket === socket) {
        player.socket = null;
        player.connected = false;
        player.lastSeenAt = ts;
        room.screenSocket?.send({
          type: 'player_disconnected',
          playerNumber: attachment.slot,
          players: this.getPlayersSnapshot(room.code),
        });
      }
    }

    this.updateEmptyMarker(room, ts);
  }

  /**
   * Expires rooms that have had neither a connected screen nor any connected phone
   * for at least emptyRoomExpiryMs (10 minutes).
   */
  cleanupExpiredRooms(): number {
    const ts = this.now();
    const expiry = GAME_CONFIG.server.emptyRoomExpiryMs;
    let removed = 0;

    for (const [code, room] of this.rooms.entries()) {
      if (room.emptySinceAt !== null && ts - room.emptySinceAt >= expiry) {
        this.rooms.delete(code);
        removed += 1;
      }
    }
    return removed;
  }

  private createRoom(socket: SocketSender, ts: number): void {
    // Detach previous attachment if socket re-creates a room
    this.handleDisconnect(socket);

    const code = this.generateUniqueCode();
    const screenToken = crypto.randomUUID();
    const room: RoomRecord = {
      pin:String(crypto.randomInt(100000,1000000)),pinFailures:0,retryAt:0,
      code,
      screenToken,
      screenSocket: socket,
      guestScreenToken: null,
      guestScreenSocket: null,
      players: new Map(),
      createdAt: ts,
      lastActivityAt: ts,
      emptySinceAt: null,
    };
    this.rooms.set(code, room);
    this.socketAttachments.set(socket, { role: 'screen', roomCode: code });
    socket.send({
      type: 'room_created',pin:room.pin,
      roomCode: code,
      screenToken,
    });
  }

  private joinRoom(
    socket: SocketSender,
    code: string,
    playerToken: string,
    ts: number,
  ): void {
    const room = this.rooms.get(code);
    if (!room) {
      socket.send({
        type: 'error',
        code: 'ROOM_NOT_FOUND',
        message: `Room "${code}" was not found. Check the code on the big screen.`,
      });
      return;
    }

    // Detach any prior room/slot attachment before mutating target slot state.
    this.handleDisconnect(socket);

    // Check if this playerToken already owns a slot (rejoin after refresh or locked screen)
    let matchedPlayer: PlayerRecord | null = null;
    for (const p of room.players.values()) {
      if (p.token === playerToken) {
        matchedPlayer = p;
        break;
      }
    }

    let rejoined = false;
    let targetSlot: PlayerSlot;

    if (matchedPlayer) {
      rejoined = true;
      targetSlot = matchedPlayer.slot;
      if (matchedPlayer.socket && matchedPlayer.socket !== socket) {
        this.socketAttachments.delete(matchedPlayer.socket);
        matchedPlayer.socket.close?.(4001, 'Replaced by rejoined session');
      }
      matchedPlayer.relayUntil=0;
      matchedPlayer.socket = socket;
      matchedPlayer.connected = true;
      matchedPlayer.lastSeenAt = ts;
    } else {
      // Assign lowest available slot (1 or 2) up to maxPlayersPerRoom
      const slot = this.findAvailableSlot(room);
      if (!slot) {
        socket.send({
          type: 'error',
          code: 'ROOM_FULL',
          message: `Room "${code}" already has 2 players connected.`,
        });
        return;
      }
      targetSlot = slot;
      room.players.set(slot, {
        slot,
        token: playerToken,
        socket,
        connected: true,
        calibrated: false,
        ready: false,
        hand: 'right',
        rttMs: 0,
        lastSeenAt: ts,
      });
    }

    room.lastActivityAt = ts;
    room.emptySinceAt = null;
    this.socketAttachments.set(socket, { role: 'player', roomCode: code, slot: targetSlot });

    const players = this.getPlayersSnapshot(code);
    const joinedPayload: ServerToClientMessage = {
      type: 'joined',
      roomCode: code,
      playerNumber: targetSlot,
      rejoined,
      players,
    };
    socket.send(joinedPayload);
    room.screenSocket?.send(joinedPayload);
  }

  private findAvailableSlot(room: RoomRecord): PlayerSlot | null {
    const max = GAME_CONFIG.server.maxPlayersPerRoom;
    for (let s = 1; s <= max; s++) {
      const slot = s as PlayerSlot;
      if (!room.players.has(slot)) return slot;
    }
    return null;
  }

  private joinGuestScreen(
    socket: SocketSender,
    code: string,
    guestToken: string,
    ts: number,
  ): void {
    const room = this.rooms.get(code);
    if (!room) {
      socket.send({
        type: 'error',
        code: 'ROOM_NOT_FOUND',
        message: `Online match "${code}" was not found. Check the invite link or room code.`,
      });
      return;
    }

    this.handleDisconnect(socket);

    const sameToken = room.guestScreenToken !== null && room.guestScreenToken === guestToken;
    if (room.guestScreenSocket && room.guestScreenSocket !== socket && !sameToken) {
      socket.send({
        type: 'error',
        code: 'ROOM_FULL',
        message: `Online match "${code}" already has an opponent connected.`,
      });
      return;
    }

    const rejoined = sameToken;
    if (room.guestScreenSocket && room.guestScreenSocket !== socket) {
      this.socketAttachments.delete(room.guestScreenSocket);
      room.guestScreenSocket.close?.(4001, 'Replaced by rejoined guest screen');
    }

    room.guestScreenToken = guestToken;
    room.guestScreenSocket = socket;
    room.lastActivityAt = ts;
    room.emptySinceAt = null;
    this.socketAttachments.set(socket, { role: 'guest_screen', roomCode: code });

    socket.send({
      type: 'guest_screen_joined',
      roomCode: code,
      hostConnected: Boolean(room.screenSocket),
      rejoined,
    });
    room.screenSocket?.send({
      type: 'guest_screen_status',
      connected: true,
      hostConnected: Boolean(room.screenSocket),
    });
  }

  private updateEmptyMarker(room: RoomRecord, ts: number): void {
    const anyPlayerConnected = [...room.players.values()].some((p) => p.connected);
    if (!room.screenSocket && !room.guestScreenSocket && !anyPlayerConnected) {
      if (room.emptySinceAt === null) {
        room.emptySinceAt = ts;
      }
    } else {
      room.emptySinceAt = null;
    }
  }

  private generateUniqueCode(): string {
    const alphabet = GAME_CONFIG.server.roomCodeAlphabet;
    const len = GAME_CONFIG.server.roomCodeLength;
    for (let attempt = 0; attempt < 200; attempt++) {
      let code = '';
      for (let i = 0; i < len; i++) {
        code += alphabet[this.randomByte() % alphabet.length];
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('Failed to generate unique room code');
  }
}
