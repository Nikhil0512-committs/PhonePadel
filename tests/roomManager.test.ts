import { describe, expect, it } from 'vitest';
import { RoomManager, type SocketSender } from '../server/roomManager.js';
import { GAME_CONFIG } from '../src/shared/config.js';
import {
  validateIncomingMessage,
  validatePeerDataMessage,
  type ServerToClientMessage,
} from '../src/shared/protocol.js';
import { TUTORIAL_LESSONS } from '../src/shared/tutorials.js';

function createMockSocket(): SocketSender & { sent: ServerToClientMessage[] } {
  const sent: ServerToClientMessage[] = [];
  return {
    sent,
    send(msg) {
      sent.push(msg);
    },
  };
}

describe('RoomManager & protocol validation', () => {
  it('creates 4-letter rooms, enforces max 2 players, and supports token rejoin', () => {
    let clock = 1000;
    const mgr = new RoomManager({ now: () => clock });
    const screen = createMockSocket();
    const p1 = createMockSocket();
    const p2 = createMockSocket();
    const p3 = createMockSocket();

    mgr.handleMessage(screen, { type: 'create_room' });
    const created = screen.sent[0];
    expect(created?.type).toBe('room_created');
    if (created?.type !== 'room_created') return;
    expect(created.roomCode).toMatch(/^[A-Z]{4}$/);

    mgr.handleMessage(p1, { type: 'join', roomCode: created.roomCode, playerToken: 'tok-p1' });
    expect(p1.sent[0]).toMatchObject({ type: 'joined', playerNumber: 1, rejoined: false });

    mgr.handleMessage(p2, { type: 'join', roomCode: created.roomCode, playerToken: 'tok-p2' });
    expect(p2.sent[0]).toMatchObject({ type: 'joined', playerNumber: 2, rejoined: false });

    // Third player rejected
    mgr.handleMessage(p3, { type: 'join', roomCode: created.roomCode, playerToken: 'tok-p3' });
    expect(p3.sent[0]).toMatchObject({ type: 'error', code: 'ROOM_FULL' });

    // P1 disconnects -> screen receives player_disconnected
    mgr.handleDisconnect(p1);
    expect(screen.sent.some((m) => m.type === 'player_disconnected' && m.playerNumber === 1)).toBe(
      true,
    );

    // P1 refreshes and rejoins with same playerToken -> gets slot 1 back!
    const p1New = createMockSocket();
    mgr.handleMessage(p1New, { type: 'join', roomCode: created.roomCode, playerToken: 'tok-p1' });
    expect(p1New.sent[0]).toMatchObject({ type: 'joined', playerNumber: 1, rejoined: true });

    // Relay swing stamps verified playerNumber=1
    mgr.handleMessage(p1New, {
      type: 'swing',
      seq: 7,
      time: 123,
      power: 0.7,
      side: 'forehand',
      faceAngle: 0.1,
      lift: 0.2,
    });
    const lastScreenMsg = screen.sent[screen.sent.length - 1];
    expect(lastScreenMsg).toMatchObject({ type: 'swing', playerNumber: 1, seq: 7 });
  });

  it('expires empty rooms after 10 minutes', () => {
    let clock = 0;
    const mgr = new RoomManager({ now: () => clock });
    const screen = createMockSocket();
    mgr.handleMessage(screen, { type: 'create_room' });
    expect(mgr.getRoomCount()).toBe(1);

    mgr.handleDisconnect(screen);
    clock += GAME_CONFIG.server.emptyRoomExpiryMs - 1;
    expect(mgr.cleanupExpiredRooms()).toBe(0);

    clock += 2;
    expect(mgr.cleanupExpiredRooms()).toBe(1);
    expect(mgr.getRoomCount()).toBe(0);
  });

  it('rejects malformed or out-of-range messages', () => {
    expect(validateIncomingMessage(null).ok).toBe(false);
    expect(validateIncomingMessage({ type: 'bogus' }).ok).toBe(false);
    expect(validateIncomingMessage({ type: 'join', roomCode: '12', playerToken: 'abc' }).ok).toBe(
      false,
    );
    expect(
      validateIncomingMessage({
        type: 'swing',
        seq: 1,
        time: 0,
        power: 1.5, // invalid > 1
        side: 'forehand',
        faceAngle: 0,
        lift: 0,
      }).ok,
    ).toBe(false);
    expect(
      validateIncomingMessage({
        type: 'swing',
        seq: 1,
        time: 0,
        power: 0.6,
        side: 'backhand',
        faceAngle: -0.2,
        lift: 0.3,
      }).ok,
    ).toBe(true);

    // Every tutorial lesson validates cleanly inside state messages and carries real shot validation rules
    expect(TUTORIAL_LESSONS.length).toBe(12);
    for (const [idx, lesson] of TUTORIAL_LESSONS.entries()) {
      expect(lesson.validation.minPower).toBeLessThan(lesson.validation.maxPower);
      expect(lesson.validation.acceptedShots.length).toBeGreaterThan(0);
      expect(
        validateIncomingMessage({
          type: 'state',
          phase: 'tutorial',
          mode: 'match',
          difficulty: 'medium',
          score: { p1: 0, p2: 0 },
          whoServes: 1,
          serveSide: 'right',
          rallyCount: 0,
          longestRally: 0,
          bestWallRally: 0,
          tutorial: {
            index: idx,
            total: TUTORIAL_LESSONS.length,
            id: lesson.id,
            title: lesson.title,
            phoneCue: lesson.phoneCue,
            shotHint: lesson.shotHint,
            practicing: false,
            completed: false,
          },
          players: [],
        }).ok,
      ).toBe(true);
    }

    // Validate new ruleset/theme/super menu actions & state fields
    expect(
      validateIncomingMessage({ type: 'menu_action', action: 'set_ruleset', ruleset: 'padel_walls' }).ok,
    ).toBe(true);
    for (const th of ['sakura', 'fjord', 'orbit', 'coastline', 'skyline', 'baseline','tokyo','royal','volcano'] as const) {
      expect(
        validateIncomingMessage({ type: 'menu_action', action: 'set_theme', theme: th }).ok,
      ).toBe(true);
    }
    for (const ch of ['jake', 'marcus', 'maya', 'ryan', 'kai', 'mira', 'rowan'] as const) {
      const r = validateIncomingMessage({ type: 'menu_action', action: 'set_character', character: ch });
      expect(r.ok).toBe(true);
      if (r.ok && r.value.type === 'menu_action') expect(r.value.character).toBe(ch);
    }
    const legacyTheme = validateIncomingMessage({ type: 'menu_action', action: 'set_theme', theme: 'park' });
    expect(legacyTheme.ok).toBe(true);
    if (legacyTheme.ok && legacyTheme.value.type === 'menu_action') {
      expect(legacyTheme.value.theme).toBeUndefined();
    }
    expect(
      validateIncomingMessage({ type: 'menu_action', action: 'arm_super' }).ok,
    ).toBe(true);
      expect(
        validateIncomingMessage({
          type: 'state',
          phase: 'match',
          mode: 'match',
          ruleset: 'padel_walls',
          theme: 'fjord',
          movementMode: 'assisted',
          difficulty: 'hard',
          superCharge: 100,
          superArmed: true,
          score: { p1: 4, p2: 3 },
          whoServes: 1,
          serveSide: 'right',
          rallyCount: 6,
          longestRally: 8,
          bestWallRally: 10,
          players: [],
        }).ok,
      ).toBe(true);
    });

  it('validates and relays move_input for Assisted movement mode', () => {
    expect(validateIncomingMessage({ type: 'move_input', dir: -1 }).ok).toBe(true);
    expect(validateIncomingMessage({ type: 'move_input', dir: 0 }).ok).toBe(true);
    expect(validateIncomingMessage({ type: 'move_input', dir: 1 }).ok).toBe(true);
    expect(validateIncomingMessage({ type: 'move_input', dir: 2 }).ok).toBe(false);
    expect(validateIncomingMessage({ type: 'move_input', dir: -2 }).ok).toBe(false);
    expect(validateIncomingMessage({ type: 'move_input', dir: 0.5 }).ok).toBe(false);
    expect(
      validateIncomingMessage({
        type: 'menu_action',
        action: 'set_movement',
        movementMode: 'assisted',
      }).ok,
    ).toBe(true);
    expect(
      validateIncomingMessage({
        type: 'menu_action',
        action: 'set_movement',
        movementMode: 'auto',
      }).ok,
    ).toBe(true);

    const mgr = new RoomManager();
    const screen = createMockSocket();
    const p1 = createMockSocket();

    mgr.handleMessage(screen, { type: 'create_room' });
    const created = screen.sent[0];
    expect(created?.type).toBe('room_created');
    if (created?.type !== 'room_created') return;

    mgr.handleMessage(p1, { type: 'join', roomCode: created.roomCode, playerToken: 'tok-move-p1' });
    mgr.handleMessage(p1, { type: 'move_input', dir: -1, playerNumber: 2 });
    const relayed = screen.sent[screen.sent.length - 1];
    expect(relayed).toMatchObject({ type: 'move_input', dir: -1, playerNumber: 1 });
  });

  it('validates and relays WebRTC signaling messages cleanly', () => {
    expect(validateIncomingMessage({ type: 'rtc_offer', targetPlayer: 1, sdp: 'v=0\r\no=- 1' }).ok).toBe(true);
    expect(validateIncomingMessage({ type: 'rtc_answer', sdp: 'v=0\r\no=- 2' }).ok).toBe(true);
    expect(validateIncomingMessage({ type: 'rtc_offer', sdp: '' }).ok).toBe(false);
    expect(
      validateIncomingMessage({
        type: 'rtc_ice',
        candidate: { candidate: 'candidate:1 1 UDP 2122252543 192.168.1.5 55555 typ host', sdpMid: '0', sdpMLineIndex: 0 },
      }).ok,
    ).toBe(true);
    expect(validateIncomingMessage({ type: 'rtc_ice', candidate: { candidate: 123 } }).ok).toBe(false);

    const mgr = new RoomManager();
    const screen = createMockSocket();
    const p1 = createMockSocket();
    const p2 = createMockSocket();

    mgr.handleMessage(screen, { type: 'create_room' });
    const created = screen.sent[0];
    if (created?.type !== 'room_created') return;

    mgr.handleMessage(p1, { type: 'join', roomCode: created.roomCode, playerToken: 'tok-rtc-1' });
    mgr.handleMessage(p2, { type: 'join', roomCode: created.roomCode, playerToken: 'tok-rtc-2' });

    // Screen targets only player 1 with offer & ICE
    mgr.handleMessage(screen, { type: 'rtc_offer', targetPlayer: 1, sdp: 'offer-p1' });
    expect(p1.sent[p1.sent.length - 1]).toMatchObject({ type: 'rtc_offer', sdp: 'offer-p1' });
    expect(p2.sent.some((m) => m.type === 'rtc_offer')).toBe(false);

    mgr.handleMessage(screen, {
      type: 'rtc_ice',
      targetPlayer: 1,
      candidate: { candidate: 'cand-from-screen', sdpMid: '0', sdpMLineIndex: 0 },
    });
    expect(p1.sent[p1.sent.length - 1]).toMatchObject({
      type: 'rtc_ice',
      candidate: { candidate: 'cand-from-screen' },
    });

    // Player 1 answer & ICE get stamped with verified playerNumber=1
    mgr.handleMessage(p1, { type: 'rtc_answer', sdp: 'answer-p1', playerNumber: 2 });
    expect(screen.sent[screen.sent.length - 1]).toMatchObject({
      type: 'rtc_answer',
      sdp: 'answer-p1',
      playerNumber: 1,
    });

    mgr.handleMessage(p1, {
      type: 'rtc_ice',
      playerNumber: 2,
      candidate: { candidate: 'cand-from-p1', sdpMid: '0', sdpMLineIndex: 0 },
    });
    expect(screen.sent[screen.sent.length - 1]).toMatchObject({
      type: 'rtc_ice',
      playerNumber: 1,
      candidate: { candidate: 'cand-from-p1' },
    });
  });

  it('validates v3 swing fields, test_lab phase/actions, and rejects invalid aimX/spinIntent', () => {
    expect(
      validateIncomingMessage({
        type: 'swing',
        seq: 42,
        time: 1000,
        strikeTime: 940,
        emitTime: 1000,
        power: 0.65,
        side: 'forehand',
        aimX: -0.42,
        faceAngle: -0.42,
        lift: -0.25,
        faceYaw: -0.1,
        spinIntent: 0.2,
        aimConfidence: 0.88,
        source: 'sensor',
      }).ok,
    ).toBe(true);

    expect(
      validateIncomingMessage({
        type: 'swing',
        seq: 43,
        time: 1000,
        power: 0.65,
        side: 'forehand',
        aimX: NaN,
        faceAngle: 0,
        lift: 0,
      }).ok,
    ).toBe(false);

    expect(validateIncomingMessage({ type: 'menu_action', action: 'test_lab_start' }).ok).toBe(true);
    expect(validateIncomingMessage({ type: 'menu_action', action: 'test_lab_feed' }).ok).toBe(true);
    expect(
      validateIncomingMessage({
        type: 'state',
        phase: 'test_lab',
        mode: 'match',
        difficulty: 'medium',
        score: { p1: 0, p2: 0 },
        whoServes: 1,
        serveSide: 'right',
        rallyCount: 0,
        longestRally: 0,
        bestWallRally: 0,
        players: [],
      }).ok,
    ).toBe(true);
  });

  it('supports dual-screen online 1v1 guest pairing, rejoin, signaling, and peer message validation', () => {
    const mgr = new RoomManager();
    const host = createMockSocket();
    const guest1 = createMockSocket();
    const intruder = createMockSocket();
    const p1Phone = createMockSocket();

    mgr.handleMessage(host, { type: 'create_room' });
    const created = host.sent[0];
    expect(created?.type).toBe('room_created');
    if (created?.type !== 'room_created') return;

    // Guest joins host room as separate screen (does NOT consume phone slot 1/2!)
    mgr.handleMessage(guest1, {
      type: 'join_guest_screen',
      roomCode: created.roomCode,
      guestToken: 'guest-tok-1',
    });
    expect(guest1.sent[0]).toMatchObject({
      type: 'guest_screen_joined',
      roomCode: created.roomCode,
      hostConnected: true,
      rejoined: false,
    });
    expect(host.sent[host.sent.length - 1]).toMatchObject({
      type: 'guest_screen_status',
      connected: true,
      hostConnected: true,
    });

    // Phone slot 1 still belongs cleanly to Host's room
    mgr.handleMessage(p1Phone, { type: 'join', roomCode: created.roomCode, playerToken: 'phone-1' });
    expect(p1Phone.sent[0]).toMatchObject({ type: 'joined', playerNumber: 1 });

    // Second different guest screen rejected while first is connected
    mgr.handleMessage(intruder, {
      type: 'join_guest_screen',
      roomCode: created.roomCode,
      guestToken: 'guest-tok-intruder',
    });
    expect(intruder.sent[0]).toMatchObject({ type: 'error', code: 'ROOM_FULL' });

    // Host <-> Guest screen WebRTC signaling & WS relay
    mgr.handleMessage(host, { type: 'peer_rtc_offer', sdp: 'host-offer-sdp' });
    expect(guest1.sent[guest1.sent.length - 1]).toMatchObject({
      type: 'peer_rtc_offer',
      sdp: 'host-offer-sdp',
    });
    mgr.handleMessage(guest1, { type: 'peer_rtc_answer', sdp: 'guest-answer-sdp' });
    expect(host.sent[host.sent.length - 1]).toMatchObject({
      type: 'peer_rtc_answer',
      sdp: 'guest-answer-sdp',
    });
    mgr.handleMessage(guest1, {
      type: 'peer_relay',
      payload: { type: 'guest_move', dir: -1 },
    });
    expect(host.sent[host.sent.length - 1]).toMatchObject({
      type: 'peer_relay',
      payload: { type: 'guest_move', dir: -1 },
    });

    // Controllers are forbidden from spoofing screen-to-screen signaling
    mgr.handleMessage(p1Phone, { type: 'peer_rtc_offer', sdp: 'spoof' });
    expect(p1Phone.sent[p1Phone.sent.length - 1]).toMatchObject({
      type: 'error',
      code: 'FORBIDDEN_MESSAGE',
    });

    // Guest disconnects -> Host notified -> Guest rejoins with same token cleanly
    mgr.handleDisconnect(guest1);
    expect(host.sent[host.sent.length - 1]).toMatchObject({
      type: 'guest_screen_status',
      connected: false,
    });
    const guestRejoin = createMockSocket();
    mgr.handleMessage(guestRejoin, {
      type: 'join_guest_screen',
      roomCode: created.roomCode,
      guestToken: 'guest-tok-1',
    });
    expect(guestRejoin.sent[0]).toMatchObject({
      type: 'guest_screen_joined',
      rejoined: true,
    });

    // PeerDataMessage validation sanity checks
    expect(validateIncomingMessage({ type: 'menu_action', action: 'set_mode', mode: 'online_1v1' }).ok).toBe(true);
    expect(
      validatePeerDataMessage({
        type: 'guest_ready',
        ready: true,
        character: 'maya',
        hand: 'left',
        movementMode: 'assisted',
      }).ok,
    ).toBe(true);
    expect(validatePeerDataMessage({ type: 'guest_move', dir: 2 }).ok).toBe(false);
    expect(
      validatePeerDataMessage({
        type: 'host_snap',
        seq: 5,
        rallyId: 1,
        ballFlightId: 2,
        ballActive: true,
        ballPos: { x: 0, y: 1.1, z: 2.3 },
        ballVel: { x: 0.2, y: 2.1, z: -9.5 },
        topspin: 2.0,
        sidespin: 0,
        p1Pos: { x: 0, y: 0, z: 6.1 },
        p2Pos: { x: 0, y: 0, z: -6.1 },
        p1Speed: 1.2,
        p2Speed: 0.8,
        p1VelX: 0.4,
        p2VelX: -0.2,
      }).ok,
    ).toBe(true);
    expect(
      validatePeerDataMessage({
        type: 'host_snap',
        seq: 6,
        rallyId: 1,
        ballFlightId: 2,
        ballActive: true,
        ballPos: { x: NaN, y: 0, z: 0 },
        ballVel: { x: 0, y: 0, z: 0 },
        topspin: 0,
        sidespin: 0,
        p1Pos: { x: 0, y: 0, z: 0 },
        p2Pos: { x: 0, y: 0, z: 0 },
        p1Speed: 0,
        p2Speed: 0,
        p1VelX: 0,
        p2VelX: 0,
      }).ok,
    ).toBe(false);
    expect(
      validatePeerDataMessage({
        type: 'host_ball_event',
        seq: 1,
        eventKind: 'hit',
        rallyId: 1,
        ballFlightId: 3,
        active: true,
        pos: { x: 0.5, y: 1.0, z: 5.5 },
        vel: { x: -1.1, y: 3.2, z: -11.0 },
        topspin: 3.1,
        sidespin: -0.4,
        hitter: 1,
        shotType: 'topspin',
        timing: 'PERFECT',
        swingSide: 'forehand',
        speedKmh: 58,
      }).ok,
    ).toBe(true);
  });
});
