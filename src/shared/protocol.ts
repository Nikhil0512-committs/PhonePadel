import { shopPrices, premiumCourts, unlockXP, cosmeticIds, type Gear } from './progression.js';
import type {
  CalibrationData,
  CharacterId,
  ConnectedPlayerInfo,
  CourtRuleset,
  CourtSide,
  CourtTheme,
  Difficulty,
  FeedbackKind,
  GameMode,
  GamePhase,
  Handedness,
  MenuActionType,
  MotionSample,
  MoveDir,
  MovementMode,
  OnlinePeerStats,
  PlatformKind,
  PlayerSlot,
  ShotHint,
  ShotType,
  SwingEvent,
  SwingSide,
  SwingSource,
  TimingLabel,
  TutorialMotionKind,
  TutorialSyncInfo,
} from './types.js';

export interface CreateRoomMessage {
  type: 'create_room';
}

export interface RoomCreatedMessage {
  type: 'room_created';
  pin?:string;
  roomCode: string;
  screenToken: string;
}

export interface JoinMessage {
  type: 'join';
  roomCode: string;
  playerToken: string;
}

export interface JoinedMessage {
  type: 'joined';
  roomCode: string;
  playerNumber: PlayerSlot;
  rejoined: boolean;
  players: ConnectedPlayerInfo[];
}

export interface SwingMessage {
  type: 'swing';
  playerNumber?: PlayerSlot;
  seq: number;
  time: number;
  strikeTime?: number;
  emitTime?: number;
  power: number;
  side: SwingSide;
  /** Canonical normalized lateral aim in [-1, 1] (-1 = player's left, +1 = player's right). */
  aimX?: number;
  /** Backward-compatible alias for aimX. */
  faceAngle: number;
  /** Vertical paddle lift in [-1, 1], positive = upward (lob/underhand), negative = downward (smash). */
  lift: number;
  faceYaw?: number;
  spinIntent?: number;
  aimConfidence?: number;
  shotHint?: ShotHint;
  superShot?: boolean;
  source?: SwingSource;
  sensorHz?:number;
  peakAccel?: number;
  peakRot?: number;
  durationMs?: number;
}

export interface FeedbackMessage {
  superShot?:boolean;
  type: 'feedback';
  targetPlayer?: PlayerSlot;
  kind: FeedbackKind;
  shot?: ShotType;
  timing?: TimingLabel;
  reason?: string;
  power?: number;
}

// Only bounded menu state crosses the link. Commands never contain markup or selectors.
export const remoteCommand=/^(?:signout[0-9]{6}|challengeJoin[A-Z]{4}|review(?:open|next|close|all|return|serve)|store:[0-9]{6}:[0-9]{8}:(?:[a-z]{1,12}|[0-9]{3})|duo|celebrate|cycle|sound|voice|graphics|leave|friends|bots|challenge|king|start|ready|seat[0-3]|easy|medium|hard|to(?:5|7|11)|best[135]|join(?:[A-Z]{4}|[0-9]{6}))$/;

export interface StateMessage {
  setup?:{store?:{owned:string[];gear:Gear;solar:boolean;receipt:string};courts?:string[];coins?:number;mastery?:number;best:number; code:string; status:string; graphics:string; sound:boolean; voice:string;
    host?:boolean; full?:boolean; ready?:boolean; busy?:boolean; seats?:string};
  myTeam?:PlayerSlot;
  energyPct?:number;
  impact?:{power?:number;timing?:TimingLabel;id:number;shot:ShotType;sweet:boolean};
  doubles?: boolean;
  guestScreen?:boolean;
  myReady?:boolean;
  rivalReady?:boolean;
  king?: boolean;
  competition?: string;
  xp?: number;
  type: 'state';
  phase: GamePhase;
  mode: GameMode;
  ruleset?: CourtRuleset;
  theme?: CourtTheme;
  movementMode?: MovementMode;
  difficulty: Difficulty;
  superCharge?: number;
  superArmed?: boolean;
  score: {
    p1: number;
    p2: number;
  };
  whoServes: PlayerSlot;
  serveSide: CourtSide;
  rallyCount: number;
  longestRally: number;
  bestWallRally: number;
  winner?: PlayerSlot;
  character?: CharacterId;
  cpuCharacter?: CharacterId;
  targetScore?: number;
  banner?: string;
  tutorial?: TutorialSyncInfo;
  players: ConnectedPlayerInfo[];
}

export interface PingMessage {
  type: 'ping';
  sentAt: number;
  echoRttMs?: number;
}

export interface PongMessage {
  type: 'pong';
  sentAt: number;
  receivedAt: number;
}

export interface SensorSampleMessage {
  type: 'sensor_sample';
  playerNumber?: PlayerSlot;
  sample: MotionSample;
}

export interface ReadyMessage {
  type: 'ready';
  playerNumber?: PlayerSlot;
  ready: boolean;
  hand?: Handedness;
  calibrated?: boolean;
  calibration?: CalibrationData;
}

export interface MenuActionMessage {
  command?:string;
  type: 'menu_action';
  playerNumber?: PlayerSlot;
  action: MenuActionType;
  mode?: GameMode;
  ruleset?: CourtRuleset;
  theme?: CourtTheme;
  movementMode?: MovementMode;
  difficulty?: Difficulty;
  character?: CharacterId;
  targetScore?: number;
}

export interface MoveInputMessage {
  type: 'move_input';
  playerNumber?: PlayerSlot;
  /** -1 = forward (rush net), 0 = hold depth, 1 = back (defend baseline). */
  dir: MoveDir;
}

export interface RtcIceCandidatePayload {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export interface RtcOfferMessage {
  type: 'rtc_offer';
  retry?: boolean;
  targetPlayer?: PlayerSlot;
  playerNumber?: PlayerSlot;
  sdp: string;
}

export interface RtcAnswerMessage {
  type: 'rtc_answer';
  targetPlayer?: PlayerSlot;
  playerNumber?: PlayerSlot;
  sdp: string;
}

export interface RtcIceMessage {
  type: 'rtc_ice';
  targetPlayer?: PlayerSlot;
  playerNumber?: PlayerSlot;
  candidate: RtcIceCandidatePayload;
}

export interface PlayerDisconnectedMessage {
  type: 'player_disconnected';
  playerNumber: PlayerSlot;
  players: ConnectedPlayerInfo[];
}

export interface ErrorMessage {
  type: 'error';
  code: string;
  message: string;
}

export interface JoinGuestScreenMessage {
  type: 'join_guest_screen';
  roomCode: string;
  guestToken: string;
}

export interface GuestScreenJoinedMessage {
  type: 'guest_screen_joined';
  roomCode: string;
  hostConnected: boolean;
  rejoined: boolean;
}

export interface GuestScreenStatusMessage {
  type: 'guest_screen_status';
  connected: boolean;
  hostConnected: boolean;
}

export interface PeerRtcOfferMessage {
  type: 'peer_rtc_offer';
  retry?: boolean;
  sdp: string;
}

export interface PeerRtcAnswerMessage {
  type: 'peer_rtc_answer';
  sdp: string;
}

export interface PeerRtcIceMessage {
  type: 'peer_rtc_ice';
  candidate: RtcIceCandidatePayload;
}

export interface PeerPingMessage {
  type: 'peer_ping';
  sentAt: number;
  echoRttMs?: number;
}

export interface PeerPongMessage {
  type: 'peer_pong';
  sentAt: number;
  receivedAt: number;
}

export interface GuestReadyMessage {
  gear?:Gear;
  type: 'guest_ready';
  ready: boolean;
  character: CharacterId;
  hand: Handedness;
  movementMode: MovementMode;
}

export interface GuestMoveMessage {
  type: 'guest_move';
  dir: MoveDir;
}

export interface GuestSwingMessage {
  type: 'guest_swing';
  swing: SwingMessage;
  rttMs: number;
  aimOverrideX?: number;
}

export type GuestActionKind = 'pause' | 'resume' | 'arm_super' | 'quit' | 'rematch';

export interface GuestActionMessage {
  type: 'guest_action';
  action: GuestActionKind;
}

export interface HostStateMessage {
  energy?: [number,number];
  gear?:Gear;
  bestOf?:1|3|5;
  series?: { p1: number; p2: number };
  matchId?: string;
  type: 'host_state';
  introMs?:number;
  phase: GamePhase;
  mode: GameMode;
  ruleset: CourtRuleset;
  theme: CourtTheme;
  targetScore: number;
  score: { p1: number; p2: number };
  whoServes: PlayerSlot;
  serveSide: CourtSide;
  awaitingServe: boolean;
  serveSeconds?: number;
  rallyCount: number;
  longestRally: number;
  winner?: PlayerSlot;
  p1Character: CharacterId;
  p2Character: CharacterId;
  p1Hand: Handedness;
  p2Hand: Handedness;
  p1MovementMode: MovementMode;
  p2MovementMode: MovementMode;
  p1Ready: boolean;
  p2Ready: boolean;
  p1SuperCharge: number;
  p2SuperCharge: number;
  p1SuperArmed: boolean;
  p2SuperArmed: boolean;
  pausedByDisconnect: boolean;
  banner?: string;
  callout?: string;
  stats?: OnlinePeerStats;
}

export type HostBallEventKind = 'serve' | 'hit' | 'bounce' | 'net' | 'glass' | 'point' | 'clear';

export interface HostBallEventMessage {
  type: 'host_ball_event';
  seq: number;
  eventKind: HostBallEventKind;
  landing?:{x:number;y:number;z:number};
  rallyId: number;
  ballFlightId: number;
  active: boolean;
  pos: { x: number; y: number; z: number };
  vel: { x: number; y: number; z: number };
  topspin: number;
  sidespin: number;
  hitter?: PlayerSlot;
  shotType?: ShotType;
  timing?: TimingLabel;
  swingSide?: SwingSide;
  speedKmh?: number;
  superShot?: boolean;
  glassWall?: 'back' | 'side';
  reason?: string;
  winner?: PlayerSlot;
  faultBy?: PlayerSlot;
  scored?: boolean;
  popupText?: string;
  popupClass?: string;
}

export interface HostSnapMessage {
  energy?: [number,number];
  type: 'host_snap';
  sampledAt?: number;
  eventSeq?: number;
  seq: number;
  rallyId: number;
  ballFlightId: number;
  ballActive: boolean;
  ballPos: { x: number; y: number; z: number };
  ballVel: { x: number; y: number; z: number };
  topspin: number;
  sidespin: number;
  p1Pos: { x: number; y: number; z: number };
  p2Pos: { x: number; y: number; z: number };
  p1Speed: number;
  p2Speed: number;
  p1VelX: number;
  p2VelX: number;
}

export interface HostFeedbackMessage {
  superShot?:boolean;
  type: 'host_feedback';
  kind: FeedbackKind;
  shot?: ShotType;
  timing?: TimingLabel;
  reason?: string;
  power?: number;
}

export type PeerDataMessage =
  | PeerPingMessage
  | PeerPongMessage
  | GuestReadyMessage
  | GuestMoveMessage
  | GuestSwingMessage
  | GuestActionMessage
  | HostStateMessage
  | HostBallEventMessage
  | HostSnapMessage
  | HostFeedbackMessage;

export interface PeerRelayMessage {
  type: 'peer_relay';
  payload: PeerDataMessage;
}

export type ClientToServerMessage =
  | CreateRoomMessage
  | JoinMessage
  | JoinGuestScreenMessage
  | SwingMessage
  | FeedbackMessage
  | StateMessage
  | PingMessage
  | PongMessage
  | SensorSampleMessage
  | ReadyMessage
  | MenuActionMessage
  | MoveInputMessage
  | RtcOfferMessage
  | RtcAnswerMessage
  | RtcIceMessage
  | PeerRtcOfferMessage
  | PeerRtcAnswerMessage
  | PeerRtcIceMessage
  | PeerRelayMessage;

export type ServerToClientMessage =
  | RoomCreatedMessage
  | JoinedMessage
  | GuestScreenJoinedMessage
  | GuestScreenStatusMessage
  | SwingMessage
  | FeedbackMessage
  | StateMessage
  | PingMessage
  | PongMessage
  | SensorSampleMessage
  | ReadyMessage
  | MenuActionMessage
  | MoveInputMessage
  | RtcOfferMessage
  | RtcAnswerMessage
  | RtcIceMessage
  | PeerRtcOfferMessage
  | PeerRtcAnswerMessage
  | PeerRtcIceMessage
  | PeerRelayMessage
  | PlayerDisconnectedMessage
  | ErrorMessage;

export type AnyProtocolMessage = ClientToServerMessage | ServerToClientMessage;

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

const GAME_PHASES = new Set<GamePhase>([
  'lobby',
  'setup',
  'tutorial',
  'test_lab',
  'match',
  'wall_rally',
  'paused',
  'result',
]);
const GAME_MODES = new Set<GameMode>(['match', 'wall_rally', 'online_1v1']);
const GUEST_ACTIONS = new Set<GuestActionKind>(['pause', 'resume', 'arm_super', 'quit', 'rematch']);
const HOST_BALL_EVENTS = new Set<HostBallEventKind>(['serve', 'hit', 'bounce', 'net', 'glass', 'point', 'clear']);
const DIFFICULTIES = new Set<Difficulty>(['easy', 'medium', 'hard']);
const HANDEDNESS = new Set<Handedness>(['left', 'right']);
const SWING_SIDES = new Set<SwingSide>(['forehand', 'backhand']);
const SWING_SOURCES = new Set<SwingSource>(['sensor', 'keyboard', 'touch', 'replay', 'ai', 'tutorial']);
const SHOT_TYPES = new Set<ShotType>([
  'serve',
  'dink',
  'drop',
  'drive',
  'topspin',
  'slice',
  'volley',
  'lob',
  'bandeja',
  'smash',
]);
const SHOT_HINTS = new Set<ShotHint>([
  'auto',
  'dink',
  'drop',
  'drive',
  'topspin',
  'slice',
  'volley',
  'lob',
  'bandeja',
  'smash',
]);
const COURT_SIDES = new Set<CourtSide>(['right', 'left']);
const FEEDBACK_KINDS = new Set<FeedbackKind>(['hit', 'miss', 'fault', 'point']);
const TIMING_LABELS = new Set<TimingLabel>(['EARLY', 'PERFECT', 'LATE', 'MISS']);
const PLATFORMS = new Set<PlatformKind>(['android', 'ios', 'desktop']);
const MENU_ACTIONS = new Set<MenuActionType>([
  'remote',
  'set_mode',
  'set_ruleset',
  'set_theme',
  'set_movement',
  'set_difficulty',
  'set_character',
  'set_target_score',
  'arm_super',
  'start',
  'pause',
  'resume',
  'recalibrate',
  'restart',
  'quit',
  'rematch',
  'tutorial_start',
  'tutorial_prev',
  'tutorial_next',
  'tutorial_try',
  'test_lab_start',
  'test_lab_feed',
]);

const CHARACTER_IDS = new Set<CharacterId>(Object.keys(unlockXP) as CharacterId[]);
const COURT_RULESETS = new Set<CourtRuleset>(['classic', 'padel_walls']);
const COURT_THEMES = new Set<CourtTheme>(['sakura', 'fjord', 'orbit', 'coastline', 'skyline', 'baseline','tokyo','royal','volcano']);
const MOVEMENT_MODES = new Set<MovementMode>(['auto', 'assisted']);

const TUTORIAL_KINDS = new Set<TutorialMotionKind>([
  'two_bounce',
  'serve',
  'forehand_backhand',
  'dink',
  'drop',
  'drive',
  'topspin',
  'slice',
  'volley',
  'lob',
  'bandeja',
  'smash',
]);

function validateTutorialSync(v: unknown): v is TutorialSyncInfo {
  if (!isRecord(v)) return false;
  return (
    isNumInRange(v.index, 0, 50) &&
    isNumInRange(v.total, 1, 50) &&
    TUTORIAL_KINDS.has(v.id as TutorialMotionKind) &&
    isNonEmptyString(v.title, 80) &&
    isNonEmptyString(v.phoneCue, 160) &&
    SHOT_HINTS.has(v.shotHint as ShotHint) &&
    typeof v.practicing === 'boolean' &&
    typeof v.completed === 'boolean'
  );
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function readEnergy(value:unknown):[number,number]|undefined {
  return Array.isArray(value) && value.length===2 && isNumInRange(value[0],0,100) && isNumInRange(value[1],0,100)
    ? [Math.round(value[0]),Math.round(value[1])] : undefined;
}

function isNumInRange(v: unknown, min: number, max: number): v is number {
  return isFiniteNum(v) && v >= min && v <= max;
}

function isPlayerSlot(v: unknown): v is PlayerSlot {
  return v === 1 || v === 2;
}

function isNonEmptyString(v: unknown, maxLen = 128): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= maxLen;
}

function validateSensorVec(v: unknown): v is { x: number; y: number; z: number } {
  return (
    isRecord(v) &&
    isNumInRange(v.x, -200, 200) &&
    isNumInRange(v.y, -200, 200) &&
    isNumInRange(v.z, -200, 200)
  );
}

function validateQuat(v: unknown): boolean {
  return (
    isRecord(v) &&
    isNumInRange(v.w, -2, 2) &&
    isNumInRange(v.x, -2, 2) &&
    isNumInRange(v.y, -2, 2) &&
    isNumInRange(v.z, -2, 2)
  );
}

function validateMotionSample(v: unknown): v is MotionSample {
  if (!isRecord(v)) return false;
  if (
    !isFiniteNum(v.t) ||
    !isNumInRange(v.ax, -200, 200) ||
    !isNumInRange(v.ay, -200, 200) ||
    !isNumInRange(v.az, -200, 200) ||
    !isNumInRange(v.gx, -200, 200) ||
    !isNumInRange(v.gy, -200, 200) ||
    !isNumInRange(v.gz, -200, 200) ||
    !isNumInRange(v.ra, -5000, 5000) ||
    !isNumInRange(v.rb, -5000, 5000) ||
    !isNumInRange(v.rg, -5000, 5000)
  ) {
    return false;
  }
  if (v.platform !== undefined && !PLATFORMS.has(v.platform as PlatformKind)) {
    return false;
  }
  if (v.hasLinearAccel !== undefined && typeof v.hasLinearAccel !== 'boolean') return false;
  if (v.hasGravity !== undefined && typeof v.hasGravity !== 'boolean') return false;
  if (v.hasGyro !== undefined && typeof v.hasGyro !== 'boolean') return false;
  if (v.orientAlpha !== undefined && !isNumInRange(v.orientAlpha, -720, 720)) return false;
  if (v.orientBeta !== undefined && !isNumInRange(v.orientBeta, -360, 360)) return false;
  if (v.orientGamma !== undefined && !isNumInRange(v.orientGamma, -360, 360)) return false;
  if (v.screenAngleDeg !== undefined && !isNumInRange(v.screenAngleDeg, -360, 360)) return false;
  return true;
}

export function validateCalibration(v: unknown): v is CalibrationData {
  if (!isRecord(v)) return false;
  if (
    !HANDEDNESS.has(v.hand as Handedness) ||
    !validateSensorVec(v.neutralGravity) ||
    !validateSensorVec(v.neutralAccelBias) ||
    !isNumInRange(v.practicePeakAccel, 0, 200) ||
    !isNumInRange(v.practicePeakRot, 0, 5000) ||
    !isNumInRange(v.practiceCount, 0, 50) ||
    !isFiniteNum(v.calibratedAt)
  ) {
    return false;
  }
  if (v.neutralQuat !== undefined && !validateQuat(v.neutralQuat)) return false;
  if (v.neutralGyroBias !== undefined && !validateSensorVec(v.neutralGyroBias)) return false;
  if (v.version !== undefined && !isNumInRange(v.version, 1, 20)) return false;
  if (v.leftAimScale !== undefined && !isNumInRange(v.leftAimScale, 0.2, 4)) return false;
  if (v.rightAimScale !== undefined && !isNumInRange(v.rightAimScale, 0.2, 4)) return false;
  if (v.upLiftScale !== undefined && !isNumInRange(v.upLiftScale, 0.2, 4)) return false;
  if (v.downLiftScale !== undefined && !isNumInRange(v.downLiftScale, 0.2, 4)) return false;
  if (v.typicalSpeedMps !== undefined && !isNumInRange(v.typicalSpeedMps, 0.2, 30)) return false;
  if (v.sensorQuality !== undefined && !isNumInRange(v.sensorQuality, 0, 1)) return false;
  return true;
}

function validatePlayerInfo(v: unknown): v is ConnectedPlayerInfo {
  if (!isRecord(v)) return false;
  return (
    isPlayerSlot(v.slot) &&
    typeof v.connected === 'boolean' &&
    typeof v.calibrated === 'boolean' &&
    typeof v.ready === 'boolean' &&
    HANDEDNESS.has(v.hand as Handedness) &&
    isNumInRange(v.rttMs, 0, 30000)
  );
}

export function validateIncomingMessage(
  raw: unknown,
): ValidationResult<AnyProtocolMessage> {
  if (!isRecord(raw) || typeof raw.type !== 'string') {
    return { ok: false, error: 'Message must be an object with string type' };
  }

  switch (raw.type) {
    case 'create_room':
      return { ok: true, value: { type: 'create_room' } };

    case 'room_created': {
      if (!isNonEmptyString(raw.roomCode, 8) || !isNonEmptyString(raw.screenToken, 128)) {
        return { ok: false, error: 'Invalid room_created payload' };
      }
      return {
        ok: true,
        value: {
          type: 'room_created',
          roomCode: raw.roomCode.toUpperCase(),
          screenToken: raw.screenToken,
          pin:typeof raw.pin==='string'&&/^[0-9]{6}$/.test(raw.pin)?raw.pin:undefined,
        },
      };
    }

    case 'join': {
      if (!isNonEmptyString(raw.roomCode, 8) || !isNonEmptyString(raw.playerToken, 128)) {
        return { ok: false, error: 'Invalid join payload' };
      }
      const code = raw.roomCode.trim().toUpperCase();
      if (!/^[A-Z]{4}$/.test(code)) {
        return { ok: false, error: 'Room code must be 4 letters' };
      }
      return {
        ok: true,
        value: {
          type: 'join',
          roomCode: code,
          playerToken: raw.playerToken.trim(),
        },
      };
    }

    case 'joined': {
      if (
        !isNonEmptyString(raw.roomCode, 8) ||
        !isPlayerSlot(raw.playerNumber) ||
        typeof raw.rejoined !== 'boolean' ||
        !Array.isArray(raw.players) ||
        !raw.players.every(validatePlayerInfo)
      ) {
        return { ok: false, error: 'Invalid joined payload' };
      }
      return {
        ok: true,
        value: {
          type: 'joined',
          roomCode: raw.roomCode.toUpperCase(),
          playerNumber: raw.playerNumber,
          rejoined: raw.rejoined,
          players: raw.players,
        },
      };
    }

    case 'swing': {
      if (
        !isNumInRange(raw.seq, 0, Number.MAX_SAFE_INTEGER) ||
        !isFiniteNum(raw.time) ||
        !isNumInRange(raw.power, 0, 1) ||
        !SWING_SIDES.has(raw.side as SwingSide) ||
        !isNumInRange(raw.faceAngle, -1, 1) ||
        !isNumInRange(raw.lift, -1, 1)
      ) {
        return { ok: false, error: 'Invalid swing payload' };
      }
      const msg: SwingMessage = {
        type: 'swing',
        seq: Math.floor(raw.seq),
        time: raw.time,
        power: raw.power,
        side: raw.side as SwingSide,
        faceAngle: raw.faceAngle,
        lift: raw.lift,
      };
      if (raw.playerNumber !== undefined) {
        if (!isPlayerSlot(raw.playerNumber)) return { ok: false, error: 'Invalid playerNumber' };
        msg.playerNumber = raw.playerNumber;
      }
      if(isNumInRange(raw.sensorHz,1,500)) msg.sensorHz=Math.round(raw.sensorHz);
      if (raw.peakAccel !== undefined && isNumInRange(raw.peakAccel, 0, 200)) {
        msg.peakAccel = raw.peakAccel;
      }
      if (raw.peakRot !== undefined && isNumInRange(raw.peakRot, 0, 5000)) {
        msg.peakRot = raw.peakRot;
      }
      if (raw.durationMs !== undefined && isNumInRange(raw.durationMs, 0, 5000)) {
        msg.durationMs = raw.durationMs;
      }
      if (raw.shotHint !== undefined && SHOT_HINTS.has(raw.shotHint as ShotHint)) {
        msg.shotHint = raw.shotHint as ShotHint;
      }
      if (raw.aimX !== undefined) {
        if (!isNumInRange(raw.aimX, -1, 1)) return { ok: false, error: 'Invalid swing aimX' };
        msg.aimX = raw.aimX;
      }
      if (raw.strikeTime !== undefined && isFiniteNum(raw.strikeTime)) {
        msg.strikeTime = raw.strikeTime;
      }
      if (raw.emitTime !== undefined && isFiniteNum(raw.emitTime)) {
        msg.emitTime = raw.emitTime;
      }
      if (raw.faceYaw !== undefined && isNumInRange(raw.faceYaw, -1, 1)) {
        msg.faceYaw = raw.faceYaw;
      }
      if (raw.spinIntent !== undefined && isNumInRange(raw.spinIntent, -1, 1)) {
        msg.spinIntent = raw.spinIntent;
      }
      if (raw.aimConfidence !== undefined && isNumInRange(raw.aimConfidence, 0, 1)) {
        msg.aimConfidence = raw.aimConfidence;
      }
      if (raw.source !== undefined && SWING_SOURCES.has(raw.source as SwingSource)) {
        msg.source = raw.source as SwingSource;
      }
      if (typeof raw.superShot === 'boolean') {
        msg.superShot = raw.superShot;
      }
      return { ok: true, value: msg };
    }

    case 'feedback': {
      if (!FEEDBACK_KINDS.has(raw.kind as FeedbackKind)) {
        return { ok: false, error: 'Invalid feedback kind' };
      }
      const msg: FeedbackMessage = {
        type: 'feedback',
        kind: raw.kind as FeedbackKind,
      };
      if (raw.targetPlayer !== undefined) {
        if (!isPlayerSlot(raw.targetPlayer)) {
          return { ok: false, error: 'Invalid feedback targetPlayer' };
        }
        msg.targetPlayer = raw.targetPlayer;
      }
      if(raw.superShot===true)msg.superShot=true;
      if (raw.shot !== undefined && SHOT_TYPES.has(raw.shot as ShotType)) {
        msg.shot = raw.shot as ShotType;
      }
      if (raw.timing !== undefined && TIMING_LABELS.has(raw.timing as TimingLabel)) {
        msg.timing = raw.timing as TimingLabel;
      }
      if (typeof raw.reason === 'string' && raw.reason.length <= 160) {
        msg.reason = raw.reason;
      }
      if (raw.power !== undefined && isNumInRange(raw.power, 0, 1)) {
        msg.power = raw.power;
      }
      return { ok: true, value: msg };
    }

    case 'state': {
      if (
        !GAME_PHASES.has(raw.phase as GamePhase) ||
        !GAME_MODES.has(raw.mode as GameMode) ||
        !DIFFICULTIES.has(raw.difficulty as Difficulty) ||
        !isRecord(raw.score) ||
        !isNumInRange(raw.score.p1, 0, 99) ||
        !isNumInRange(raw.score.p2, 0, 99) ||
        !isPlayerSlot(raw.whoServes) ||
        !COURT_SIDES.has(raw.serveSide as CourtSide) ||
        !isNumInRange(raw.rallyCount, 0, 9999) ||
        !isNumInRange(raw.longestRally, 0, 9999) ||
        !isNumInRange(raw.bestWallRally, 0, 9999) ||
        !Array.isArray(raw.players) ||
        !raw.players.every(validatePlayerInfo)
      ) {
        return { ok: false, error: 'Invalid state payload' };
      }
      const msg: StateMessage = {
        type: 'state',
        phase: raw.phase as GamePhase,
        mode: raw.mode as GameMode,
        difficulty: raw.difficulty as Difficulty,
        score: { p1: Math.floor(raw.score.p1), p2: Math.floor(raw.score.p2) },
        whoServes: raw.whoServes,
        serveSide: raw.serveSide as CourtSide,
        rallyCount: Math.floor(raw.rallyCount),
        longestRally: Math.floor(raw.longestRally),
        bestWallRally: Math.floor(raw.bestWallRally),
        players: raw.players,
      };
      const setup=raw.setup;
      if(isRecord(setup) && typeof setup.code==='string' && /^(?:[A-Z]{4}|[0-9]{6})?$/.test(setup.code) &&
          typeof setup.best==='number' && [1,3,5].includes(setup.best)) {
        const label=(v:unknown)=>typeof v==='string'?v.slice(0,100).replace(/[<>&"']/g,''):'';
        msg.setup={
          store:isRecord(setup.store)?{
            owned:Array.isArray(setup.store.owned)?setup.store.owned.filter((s):s is string=>typeof s==='string'&&shopPrices.has(s)).slice(0,shopPrices.size):[],
            gear:cosmeticIds(setup.store.gear),solar:setup.store.solar===true,receipt:label(setup.store.receipt)
          }:undefined,
          coins:isNumInRange(setup.coins,0,Number.MAX_SAFE_INTEGER)?setup.coins:undefined,
          courts:premiumCourts.filter(id=>Array.isArray(setup.courts)&&setup.courts.includes(id)),
          best:setup.best,mastery:typeof setup.mastery==='number' && Number.isSafeInteger(setup.mastery) && setup.mastery>=0?setup.mastery:undefined,code:setup.code,status:label(setup.status),graphics:label(setup.graphics),
          sound:setup.sound===true,voice:label(setup.voice),host:setup.host===true,full:setup.full===true,
          ready:setup.ready===true,busy:setup.busy===true,seats:label(setup.seats)};
      }
      if (raw.winner !== undefined) {
        if (!isPlayerSlot(raw.winner)) return { ok: false, error: 'Invalid winner' };
        msg.winner = raw.winner;
      }
      if (typeof raw.banner === 'string' && raw.banner.length <= 160) {
        msg.banner = raw.banner;
      }
      if (raw.character !== undefined && CHARACTER_IDS.has(raw.character as CharacterId)) {
        msg.character = raw.character as CharacterId;
      }
      if(raw.guestScreen===true) msg.guestScreen=true;
      if(raw.myReady===true) msg.myReady=true;
      if(raw.rivalReady===true) msg.rivalReady=true;
      if (raw.doubles === true) msg.doubles=true;
      if(isPlayerSlot(raw.myTeam))msg.myTeam=raw.myTeam;
      if(isNumInRange(raw.energyPct,0,100))msg.energyPct=raw.energyPct;
      const hit=raw.impact;
      if(isRecord(hit)&&isNumInRange(hit.id,1,Number.MAX_SAFE_INTEGER)&&SHOT_TYPES.has(hit.shot as ShotType)) {
        msg.impact={id:hit.id,shot:hit.shot as ShotType,sweet:hit.sweet===true};
        if(isNumInRange(hit.power,0,1))msg.impact.power=hit.power;
        if(TIMING_LABELS.has(hit.timing as TimingLabel))msg.impact.timing=hit.timing as TimingLabel;
      }
      if (raw.king === true) msg.king=true;
      if (typeof raw.competition==='string' && /^[A-Za-z0-9 –·/]+$/.test(raw.competition) && raw.competition.length<=48) msg.competition=raw.competition;
      if (isNumInRange(raw.xp, 0, Number.MAX_SAFE_INTEGER)) msg.xp = raw.xp;
      if (raw.cpuCharacter !== undefined && CHARACTER_IDS.has(raw.cpuCharacter as CharacterId)) {
        msg.cpuCharacter = raw.cpuCharacter as CharacterId;
      }
      if (raw.targetScore !== undefined && isNumInRange(raw.targetScore, 1, 99)) {
        msg.targetScore = Math.floor(raw.targetScore);
      }
      if (raw.ruleset !== undefined && COURT_RULESETS.has(raw.ruleset as CourtRuleset)) {
        msg.ruleset = raw.ruleset as CourtRuleset;
      }
      if (raw.theme !== undefined && COURT_THEMES.has(raw.theme as CourtTheme)) {
        msg.theme = raw.theme as CourtTheme;
      }
      if (raw.movementMode !== undefined && MOVEMENT_MODES.has(raw.movementMode as MovementMode)) {
        msg.movementMode = raw.movementMode as MovementMode;
      }
      if (isNumInRange(raw.superCharge, 0, 100)) {
        msg.superCharge = raw.superCharge;
      }
      if (typeof raw.superArmed === 'boolean') {
        msg.superArmed = raw.superArmed;
      }
      if (raw.tutorial !== undefined) {
        if (!validateTutorialSync(raw.tutorial)) {
          return { ok: false, error: 'Invalid state tutorial payload' };
        }
        msg.tutorial = raw.tutorial;
      }
      return { ok: true, value: msg };
    }

    case 'ping': {
      if (!isFiniteNum(raw.sentAt)) {
        return { ok: false, error: 'Invalid ping sentAt' };
      }
      const msg: PingMessage = { type: 'ping', sentAt: raw.sentAt };
      if (raw.echoRttMs !== undefined && isNumInRange(raw.echoRttMs, 0, 30000)) {
        msg.echoRttMs = raw.echoRttMs;
      }
      return { ok: true, value: msg };
    }

    case 'pong': {
      if (!isFiniteNum(raw.sentAt) || !isFiniteNum(raw.receivedAt)) {
        return { ok: false, error: 'Invalid pong timestamps' };
      }
      return {
        ok: true,
        value: { type: 'pong', sentAt: raw.sentAt, receivedAt: raw.receivedAt },
      };
    }

    case 'sensor_sample': {
      if (!validateMotionSample(raw.sample)) {
        return { ok: false, error: 'Invalid sensor_sample payload' };
      }
      const msg: SensorSampleMessage = { type: 'sensor_sample', sample: raw.sample };
      if (raw.playerNumber !== undefined) {
        if (!isPlayerSlot(raw.playerNumber)) return { ok: false, error: 'Invalid playerNumber' };
        msg.playerNumber = raw.playerNumber;
      }
      return { ok: true, value: msg };
    }

    case 'ready': {
      if (typeof raw.ready !== 'boolean') {
        return { ok: false, error: 'Invalid ready flag' };
      }
      const msg: ReadyMessage = { type: 'ready', ready: raw.ready };
      if (raw.playerNumber !== undefined) {
        if (!isPlayerSlot(raw.playerNumber)) return { ok: false, error: 'Invalid playerNumber' };
        msg.playerNumber = raw.playerNumber;
      }
      if (raw.hand !== undefined && HANDEDNESS.has(raw.hand as Handedness)) {
        msg.hand = raw.hand as Handedness;
      }
      if (typeof raw.calibrated === 'boolean') {
        msg.calibrated = raw.calibrated;
      }
      if (raw.calibration !== undefined) {
        if (!validateCalibration(raw.calibration)) {
          return { ok: false, error: 'Invalid calibration payload' };
        }
        msg.calibration = raw.calibration;
      }
      return { ok: true, value: msg };
    }

    case 'menu_action': {
      if (!MENU_ACTIONS.has(raw.action as MenuActionType)) {
        return { ok: false, error: 'Invalid menu action' };
      }
      const msg: MenuActionMessage = {
        type: 'menu_action',
        action: raw.action as MenuActionType,
      };
      if(msg.action==='remote'){
        if(typeof raw.command!=='string'||!remoteCommand.test(raw.command) ||
            (raw.command.startsWith('store:') && !/:[0-9]{3}$/.test(raw.command) && !shopPrices.has(raw.command.split(':')[3]!)))return {ok:false,error:'Invalid remote control'};
        msg.command=raw.command;
      }
      if (raw.playerNumber !== undefined) {
        if (!isPlayerSlot(raw.playerNumber)) return { ok: false, error: 'Invalid playerNumber' };
        msg.playerNumber = raw.playerNumber;
      }
      if (raw.mode !== undefined && GAME_MODES.has(raw.mode as GameMode)) {
        msg.mode = raw.mode as GameMode;
      }
      if (raw.difficulty !== undefined && DIFFICULTIES.has(raw.difficulty as Difficulty)) {
        msg.difficulty = raw.difficulty as Difficulty;
      }
      if (raw.character !== undefined && CHARACTER_IDS.has(raw.character as CharacterId)) {
        msg.character = raw.character as CharacterId;
      }
      if (raw.targetScore !== undefined && isNumInRange(raw.targetScore, 1, 99)) {
        msg.targetScore = Math.floor(raw.targetScore);
      }
      if (raw.ruleset !== undefined && COURT_RULESETS.has(raw.ruleset as CourtRuleset)) {
        msg.ruleset = raw.ruleset as CourtRuleset;
      }
      if (raw.theme !== undefined && COURT_THEMES.has(raw.theme as CourtTheme)) {
        msg.theme = raw.theme as CourtTheme;
      }
      if (raw.movementMode !== undefined && MOVEMENT_MODES.has(raw.movementMode as MovementMode)) {
        msg.movementMode = raw.movementMode as MovementMode;
      }
      return { ok: true, value: msg };
    }

    case 'move_input': {
      if (raw.dir !== -1 && raw.dir !== 0 && raw.dir !== 1) {
        return { ok: false, error: 'Invalid move_input dir' };
      }
      const msg: MoveInputMessage = { type: 'move_input', dir: raw.dir };
      if (raw.playerNumber !== undefined) {
        if (!isPlayerSlot(raw.playerNumber)) return { ok: false, error: 'Invalid playerNumber' };
        msg.playerNumber = raw.playerNumber;
      }
      return { ok: true, value: msg };
    }

    case 'rtc_offer':
    case 'rtc_answer': {
      if (!isNonEmptyString(raw.sdp, 24000)) {
        return { ok: false, error: `Invalid ${raw.type} sdp` };
      }
      const msg: RtcOfferMessage | RtcAnswerMessage = {
        type: raw.type,
        sdp: raw.sdp,
      };
      if (msg.type==='rtc_offer' && raw.retry===true) msg.retry=true;
      if (raw.targetPlayer !== undefined) {
        if (!isPlayerSlot(raw.targetPlayer)) return { ok: false, error: 'Invalid targetPlayer' };
        msg.targetPlayer = raw.targetPlayer;
      }
      if (raw.playerNumber !== undefined) {
        if (!isPlayerSlot(raw.playerNumber)) return { ok: false, error: 'Invalid playerNumber' };
        msg.playerNumber = raw.playerNumber;
      }
      return { ok: true, value: msg };
    }

    case 'rtc_ice': {
      if (!isRecord(raw.candidate) || typeof raw.candidate.candidate !== 'string' || raw.candidate.candidate.length > 1024) {
        return { ok: false, error: 'Invalid rtc_ice candidate' };
      }
      const cand: RtcIceCandidatePayload = { candidate: raw.candidate.candidate };
      if (raw.candidate.sdpMid === null || typeof raw.candidate.sdpMid === 'string') {
        if (typeof raw.candidate.sdpMid === 'string' && raw.candidate.sdpMid.length > 64) {
          return { ok: false, error: 'Invalid rtc_ice sdpMid' };
        }
        cand.sdpMid = raw.candidate.sdpMid;
      }
      if (raw.candidate.sdpMLineIndex === null || isNumInRange(raw.candidate.sdpMLineIndex, 0, 16)) {
        cand.sdpMLineIndex = raw.candidate.sdpMLineIndex;
      }
      if (raw.candidate.usernameFragment === null || typeof raw.candidate.usernameFragment === 'string') {
        if (typeof raw.candidate.usernameFragment === 'string' && raw.candidate.usernameFragment.length > 128) {
          return { ok: false, error: 'Invalid rtc_ice usernameFragment' };
        }
        cand.usernameFragment = raw.candidate.usernameFragment;
      }
      const msg: RtcIceMessage = { type: 'rtc_ice', candidate: cand };
      if (raw.targetPlayer !== undefined) {
        if (!isPlayerSlot(raw.targetPlayer)) return { ok: false, error: 'Invalid targetPlayer' };
        msg.targetPlayer = raw.targetPlayer;
      }
      if (raw.playerNumber !== undefined) {
        if (!isPlayerSlot(raw.playerNumber)) return { ok: false, error: 'Invalid playerNumber' };
        msg.playerNumber = raw.playerNumber;
      }
      return { ok: true, value: msg };
    }

    case 'player_disconnected': {
      if (
        !isPlayerSlot(raw.playerNumber) ||
        !Array.isArray(raw.players) ||
        !raw.players.every(validatePlayerInfo)
      ) {
        return { ok: false, error: 'Invalid player_disconnected payload' };
      }
      return {
        ok: true,
        value: {
          type: 'player_disconnected',
          playerNumber: raw.playerNumber,
          players: raw.players,
        },
      };
    }

    case 'error': {
      if (!isNonEmptyString(raw.code, 64) || !isNonEmptyString(raw.message, 256)) {
        return { ok: false, error: 'Invalid error payload' };
      }
      return {
        ok: true,
        value: { type: 'error', code: raw.code, message: raw.message },
      };
    }

    case 'join_guest_screen': {
      if (!isNonEmptyString(raw.roomCode, 8) || !isNonEmptyString(raw.guestToken, 128)) {
        return { ok: false, error: 'Invalid join_guest_screen payload' };
      }
      const code = raw.roomCode.trim().toUpperCase();
      if (!/^[A-Z]{4}$/.test(code)) {
        return { ok: false, error: 'Room code must be 4 letters' };
      }
      return {
        ok: true,
        value: { type: 'join_guest_screen', roomCode: code, guestToken: raw.guestToken.trim() },
      };
    }

    case 'guest_screen_joined': {
      if (
        !isNonEmptyString(raw.roomCode, 8) ||
        typeof raw.hostConnected !== 'boolean' ||
        typeof raw.rejoined !== 'boolean'
      ) {
        return { ok: false, error: 'Invalid guest_screen_joined payload' };
      }
      return {
        ok: true,
        value: {
          type: 'guest_screen_joined',
          roomCode: raw.roomCode.toUpperCase(),
          hostConnected: raw.hostConnected,
          rejoined: raw.rejoined,
        },
      };
    }

    case 'guest_screen_status': {
      if (typeof raw.connected !== 'boolean' || typeof raw.hostConnected !== 'boolean') {
        return { ok: false, error: 'Invalid guest_screen_status payload' };
      }
      return {
        ok: true,
        value: {
          type: 'guest_screen_status',
          connected: raw.connected,
          hostConnected: raw.hostConnected,
        },
      };
    }

    case 'peer_rtc_offer':
    case 'peer_rtc_answer': {
      if (!isNonEmptyString(raw.sdp, 24000)) {
        return { ok: false, error: `Invalid ${raw.type} sdp` };
      }
      if(raw.type==='peer_rtc_offer' && raw.retry===true)
        return {ok:true,value:{type:'peer_rtc_offer',sdp:raw.sdp,retry:true}};
      return { ok: true, value: { type: raw.type, sdp: raw.sdp } };
    }

    case 'peer_rtc_ice': {
      if (!isRecord(raw.candidate) || typeof raw.candidate.candidate !== 'string' || raw.candidate.candidate.length > 1024) {
        return { ok: false, error: 'Invalid peer_rtc_ice candidate' };
      }
      const cand: RtcIceCandidatePayload = { candidate: raw.candidate.candidate };
      if (raw.candidate.sdpMid === null || typeof raw.candidate.sdpMid === 'string') {
        if (typeof raw.candidate.sdpMid === 'string' && raw.candidate.sdpMid.length > 64) {
          return { ok: false, error: 'Invalid peer_rtc_ice sdpMid' };
        }
        cand.sdpMid = raw.candidate.sdpMid;
      }
      if (raw.candidate.sdpMLineIndex === null || isNumInRange(raw.candidate.sdpMLineIndex, 0, 16)) {
        cand.sdpMLineIndex = raw.candidate.sdpMLineIndex;
      }
      if (raw.candidate.usernameFragment === null || typeof raw.candidate.usernameFragment === 'string') {
        if (typeof raw.candidate.usernameFragment === 'string' && raw.candidate.usernameFragment.length > 128) {
          return { ok: false, error: 'Invalid peer_rtc_ice usernameFragment' };
        }
        cand.usernameFragment = raw.candidate.usernameFragment;
      }
      return { ok: true, value: { type: 'peer_rtc_ice', candidate: cand } };
    }

    case 'peer_relay': {
      const inner = validatePeerDataMessage(raw.payload);
      if (!inner.ok) return { ok: false, error: inner.error };
      return { ok: true, value: { type: 'peer_relay', payload: inner.value } };
    }

    default:
      return { ok: false, error: `Unknown message type: ${raw.type}` };
  }
}

function validateCourtVec(v: unknown): v is { x: number; y: number; z: number } {
  return (
    isRecord(v) &&
    isNumInRange(v.x, -120, 120) &&
    isNumInRange(v.y, -20, 80) &&
    isNumInRange(v.z, -120, 120)
  );
}

function validatePeerStats(v: unknown): v is OnlinePeerStats {
  if (!isRecord(v)) return false;
  return (
    isNumInRange(v.p1Hits, 0, 9999) &&
    isNumInRange(v.p1PerfectHits, 0, 9999) &&
    isNumInRange(v.p1Winners, 0, 9999) &&
    isNumInRange(v.p1Faults, 0, 9999) &&
    isNumInRange(v.p2Hits, 0, 9999) &&
    isNumInRange(v.p2PerfectHits, 0, 9999) &&
    isNumInRange(v.p2Winners, 0, 9999) &&
    isNumInRange(v.p2Faults, 0, 9999) &&
    isNumInRange(v.fastestShotKmh, 0, 400) &&
    isRecord(v.shotCounts)
  );
}

export function validatePeerDataMessage(raw: unknown): ValidationResult<PeerDataMessage> {
  if (!isRecord(raw) || typeof raw.type !== 'string') {
    return { ok: false, error: 'Peer message must be an object with string type' };
  }

  switch (raw.type) {
    case 'peer_ping': {
      if (!isFiniteNum(raw.sentAt)) return { ok: false, error: 'Invalid peer_ping sentAt' };
      const msg: PeerPingMessage = { type: 'peer_ping', sentAt: raw.sentAt };
      if (raw.echoRttMs !== undefined && isNumInRange(raw.echoRttMs, 0, 30000)) {
        msg.echoRttMs = raw.echoRttMs;
      }
      return { ok: true, value: msg };
    }

    case 'peer_pong': {
      if (!isFiniteNum(raw.sentAt) || !isFiniteNum(raw.receivedAt)) {
        return { ok: false, error: 'Invalid peer_pong timestamps' };
      }
      return { ok: true, value: { type: 'peer_pong', sentAt: raw.sentAt, receivedAt: raw.receivedAt } };
    }

    case 'guest_ready': {
      if (
        typeof raw.ready !== 'boolean' ||
        !CHARACTER_IDS.has(raw.character as CharacterId) ||
        !HANDEDNESS.has(raw.hand as Handedness) ||
        !MOVEMENT_MODES.has(raw.movementMode as MovementMode)
      ) {
        return { ok: false, error: 'Invalid guest_ready payload' };
      }
      return {
        ok: true,
        value: {
          type: 'guest_ready', gear:cosmeticIds(raw.gear),
          ready: raw.ready,
          character: raw.character as CharacterId,
          hand: raw.hand as Handedness,
          movementMode: raw.movementMode as MovementMode,
        },
      };
    }

    case 'guest_move': {
      if (raw.dir !== -1 && raw.dir !== 0 && raw.dir !== 1) {
        return { ok: false, error: 'Invalid guest_move dir' };
      }
      return { ok: true, value: { type: 'guest_move', dir: raw.dir } };
    }

    case 'guest_swing': {
      const inner = validateIncomingMessage(raw.swing);
      if (!inner.ok || inner.value.type !== 'swing') {
        return { ok: false, error: 'Invalid guest_swing swing payload' };
      }
      if (!isNumInRange(raw.rttMs, 0, 5000)) {
        return { ok: false, error: 'Invalid guest_swing rttMs' };
      }
      const msg: GuestSwingMessage = {
        type: 'guest_swing',
        swing: inner.value,
        rttMs: raw.rttMs,
      };
      if (raw.aimOverrideX !== undefined) {
        if (!isNumInRange(raw.aimOverrideX, -1, 1)) {
          return { ok: false, error: 'Invalid guest_swing aimOverrideX' };
        }
        msg.aimOverrideX = raw.aimOverrideX;
      }
      return { ok: true, value: msg };
    }

    case 'guest_action': {
      if (!GUEST_ACTIONS.has(raw.action as GuestActionKind)) {
        return { ok: false, error: 'Invalid guest_action' };
      }
      return { ok: true, value: { type: 'guest_action', action: raw.action as GuestActionKind } };
    }

    case 'host_state': {
      if (
        !GAME_PHASES.has(raw.phase as GamePhase) ||
        !GAME_MODES.has(raw.mode as GameMode) ||
        !COURT_RULESETS.has(raw.ruleset as CourtRuleset) ||
        !COURT_THEMES.has(raw.theme as CourtTheme) ||
        !isNumInRange(raw.targetScore, 1, 99) ||
        !isRecord(raw.score) ||
        !isNumInRange(raw.score.p1, 0, 99) ||
        !isNumInRange(raw.score.p2, 0, 99) ||
        !isPlayerSlot(raw.whoServes) ||
        !COURT_SIDES.has(raw.serveSide as CourtSide) ||
        typeof raw.awaitingServe !== 'boolean' ||
        !isNumInRange(raw.rallyCount, 0, 9999) ||
        !isNumInRange(raw.longestRally, 0, 9999) ||
        !CHARACTER_IDS.has(raw.p1Character as CharacterId) ||
        !CHARACTER_IDS.has(raw.p2Character as CharacterId) ||
        !HANDEDNESS.has(raw.p1Hand as Handedness) ||
        !HANDEDNESS.has(raw.p2Hand as Handedness) ||
        !MOVEMENT_MODES.has(raw.p1MovementMode as MovementMode) ||
        !MOVEMENT_MODES.has(raw.p2MovementMode as MovementMode) ||
        typeof raw.p1Ready !== 'boolean' ||
        typeof raw.p2Ready !== 'boolean' ||
        !isNumInRange(raw.p1SuperCharge, 0, 100) ||
        !isNumInRange(raw.p2SuperCharge, 0, 100) ||
        typeof raw.p1SuperArmed !== 'boolean' ||
        typeof raw.p2SuperArmed !== 'boolean' ||
        typeof raw.pausedByDisconnect !== 'boolean'
      ) {
        return { ok: false, error: 'Invalid host_state payload' };
      }
      const msg: HostStateMessage = {
        type: 'host_state', gear:cosmeticIds(raw.gear),
        introMs: isNumInRange(raw.introMs,0,3000) ? raw.introMs : undefined,
        bestOf: raw.bestOf===3 || raw.bestOf===5 ? raw.bestOf : 1,
        series: isRecord(raw.series) && isNumInRange(raw.series.p1,0,9999) && isNumInRange(raw.series.p2,0,9999)
          ? { p1: Math.floor(raw.series.p1), p2: Math.floor(raw.series.p2) } : undefined,
        phase: raw.phase as GamePhase,
        mode: raw.mode as GameMode,
        ruleset: raw.ruleset as CourtRuleset,
        theme: raw.theme as CourtTheme,
        targetScore: Math.floor(raw.targetScore),
        score: { p1: Math.floor(raw.score.p1), p2: Math.floor(raw.score.p2) },
        whoServes: raw.whoServes,
        serveSide: raw.serveSide as CourtSide,
        awaitingServe: raw.awaitingServe,
        serveSeconds: isNumInRange(raw.serveSeconds,0,10) ? raw.serveSeconds : undefined,
        rallyCount: Math.floor(raw.rallyCount),
        longestRally: Math.floor(raw.longestRally),
        p1Character: raw.p1Character as CharacterId,
        p2Character: raw.p2Character as CharacterId,
        p1Hand: raw.p1Hand as Handedness,
        p2Hand: raw.p2Hand as Handedness,
        p1MovementMode: raw.p1MovementMode as MovementMode,
        p2MovementMode: raw.p2MovementMode as MovementMode,
        p1Ready: raw.p1Ready,
        p2Ready: raw.p2Ready,
        energy: readEnergy(raw.energy),
        p1SuperCharge: raw.p1SuperCharge,
        p2SuperCharge: raw.p2SuperCharge,
        p1SuperArmed: raw.p1SuperArmed,
        p2SuperArmed: raw.p2SuperArmed,
        pausedByDisconnect: raw.pausedByDisconnect,
      };
      if (raw.winner !== undefined) {
        if (!isPlayerSlot(raw.winner)) return { ok: false, error: 'Invalid winner' };
        msg.winner = raw.winner;
      }
      if (typeof raw.banner === 'string' && raw.banner.length <= 160) msg.banner = raw.banner;
      if (typeof raw.matchId === 'string' && /^[a-f0-9-]{36}$/.test(raw.matchId)) msg.matchId = raw.matchId;
      if (typeof raw.callout === 'string' && raw.callout.length <= 80) msg.callout = raw.callout;
      if (raw.stats !== undefined && validatePeerStats(raw.stats)) msg.stats = raw.stats;
      return { ok: true, value: msg };
    }

    case 'host_ball_event': {
      if (
        !isNumInRange(raw.seq, 0, Number.MAX_SAFE_INTEGER) ||
        !HOST_BALL_EVENTS.has(raw.eventKind as HostBallEventKind) ||
        !isNumInRange(raw.rallyId, 0, Number.MAX_SAFE_INTEGER) ||
        !isNumInRange(raw.ballFlightId, 0, Number.MAX_SAFE_INTEGER) ||
        typeof raw.active !== 'boolean' ||
        !validateCourtVec(raw.pos) ||
        !validateCourtVec(raw.vel) ||
        !isNumInRange(raw.topspin, -40, 40) ||
        !isNumInRange(raw.sidespin, -40, 40)
      ) {
        return { ok: false, error: 'Invalid host_ball_event payload' };
      }
      const msg: HostBallEventMessage = {
        type: 'host_ball_event',
        seq: Math.floor(raw.seq),
        eventKind: raw.eventKind as HostBallEventKind,
        rallyId: Math.floor(raw.rallyId),
        ballFlightId: Math.floor(raw.ballFlightId),
        active: raw.active,
        pos: raw.pos,
        vel: raw.vel,
        topspin: raw.topspin,
        sidespin: raw.sidespin,
      };
      if (raw.hitter !== undefined && isPlayerSlot(raw.hitter)) msg.hitter = raw.hitter;
      if(validateCourtVec(raw.landing)) msg.landing={x:raw.landing.x,y:raw.landing.y,z:raw.landing.z};
      if (raw.shotType !== undefined && SHOT_TYPES.has(raw.shotType as ShotType)) msg.shotType = raw.shotType as ShotType;
      if (raw.timing !== undefined && TIMING_LABELS.has(raw.timing as TimingLabel)) msg.timing = raw.timing as TimingLabel;
      if (raw.swingSide !== undefined && SWING_SIDES.has(raw.swingSide as SwingSide)) msg.swingSide = raw.swingSide as SwingSide;
      if (raw.speedKmh !== undefined && isNumInRange(raw.speedKmh, 0, 400)) msg.speedKmh = raw.speedKmh;
      if (typeof raw.superShot === 'boolean') msg.superShot = raw.superShot;
      if (raw.glassWall === 'back' || raw.glassWall === 'side') msg.glassWall = raw.glassWall;
      if (typeof raw.reason === 'string' && raw.reason.length <= 160) msg.reason = raw.reason;
      if (raw.winner !== undefined && isPlayerSlot(raw.winner)) msg.winner = raw.winner;
      if (raw.faultBy !== undefined && isPlayerSlot(raw.faultBy)) msg.faultBy = raw.faultBy;
      if (typeof raw.scored === 'boolean') msg.scored = raw.scored;
      if (typeof raw.popupText === 'string' && raw.popupText.length <= 120) msg.popupText = raw.popupText;
      if (typeof raw.popupClass === 'string' && raw.popupClass.length <= 32) msg.popupClass = raw.popupClass;
      return { ok: true, value: msg };
    }

    case 'host_snap': {
      if (
        !isNumInRange(raw.seq, 0, Number.MAX_SAFE_INTEGER) ||
        !isNumInRange(raw.rallyId, 0, Number.MAX_SAFE_INTEGER) ||
        !isNumInRange(raw.ballFlightId, 0, Number.MAX_SAFE_INTEGER) ||
        typeof raw.ballActive !== 'boolean' ||
        !validateCourtVec(raw.ballPos) ||
        !validateCourtVec(raw.ballVel) ||
        !isNumInRange(raw.topspin, -40, 40) ||
        !isNumInRange(raw.sidespin, -40, 40) ||
        !validateCourtVec(raw.p1Pos) ||
        !validateCourtVec(raw.p2Pos) ||
        !isNumInRange(raw.p1Speed, 0, 40) ||
        !isNumInRange(raw.p2Speed, 0, 40) ||
        !isNumInRange(raw.p1VelX, -40, 40) ||
        !isNumInRange(raw.p2VelX, -40, 40)
      ) {
        return { ok: false, error: 'Invalid host_snap payload' };
      }
      return {
        ok: true,
        value: {
          type: 'host_snap',
          ...(isNumInRange(raw.eventSeq,0,Number.MAX_SAFE_INTEGER)?{eventSeq:Math.floor(raw.eventSeq)}:{}),
          ...(isNumInRange(raw.sampledAt,0,Number.MAX_SAFE_INTEGER)?{sampledAt:raw.sampledAt}:{}),
          seq: Math.floor(raw.seq),
          rallyId: Math.floor(raw.rallyId),
          ballFlightId: Math.floor(raw.ballFlightId),
          ballActive: raw.ballActive,
          ballPos: raw.ballPos,
          ballVel: raw.ballVel,
          topspin: raw.topspin,
          sidespin: raw.sidespin,
          p1Pos: raw.p1Pos,
          p2Pos: raw.p2Pos,
          energy: readEnergy(raw.energy),
          p1Speed: raw.p1Speed,
          p2Speed: raw.p2Speed,
          p1VelX: raw.p1VelX,
          p2VelX: raw.p2VelX,
        },
      };
    }

    case 'host_feedback': {
      if (!FEEDBACK_KINDS.has(raw.kind as FeedbackKind)) {
        return { ok: false, error: 'Invalid host_feedback kind' };
      }
      const msg: HostFeedbackMessage = { type: 'host_feedback', kind: raw.kind as FeedbackKind };
      if(raw.superShot===true)msg.superShot=true;
      if (raw.shot !== undefined && SHOT_TYPES.has(raw.shot as ShotType)) msg.shot = raw.shot as ShotType;
      if (raw.timing !== undefined && TIMING_LABELS.has(raw.timing as TimingLabel)) msg.timing = raw.timing as TimingLabel;
      if (typeof raw.reason === 'string' && raw.reason.length <= 160) msg.reason = raw.reason;
      if (raw.power !== undefined && isNumInRange(raw.power, 0, 1)) msg.power = raw.power;
      return { ok: true, value: msg };
    }

    default:
      return { ok: false, error: `Unknown peer message type: ${raw.type}` };
  }
}

export function swingEventToMessage(event: SwingEvent): SwingMessage {
  const aimX = event.aimX ?? event.faceAngle;
  return {
    type: 'swing',
    seq: event.seq,
    time: event.time,
    strikeTime: event.strikeTime,
    emitTime: event.emitTime,
    power: event.power,
    side: event.side,
    aimX,
    faceAngle: aimX,
    lift: event.lift,
    faceYaw: event.faceYaw,
    spinIntent: event.spinIntent,
    aimConfidence: event.aimConfidence,
    shotHint: event.shotHint,
    superShot: event.superShot,
    source: event.source,
    peakAccel: event.peakAccel,
    peakRot: event.peakRot,
    durationMs: event.durationMs,
  };
}
