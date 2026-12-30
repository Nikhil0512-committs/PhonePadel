export type GamePhase =
  | 'lobby'
  | 'setup'
  | 'tutorial'
  | 'test_lab'
  | 'match'
  | 'wall_rally'
  | 'paused'
  | 'result';

export type GameMode = 'match' | 'wall_rally' | 'online_1v1';

export type CourtRuleset = 'classic' | 'padel_walls';

export type CourtTheme = 'sakura' | 'fjord' | 'orbit' | 'coastline' | 'skyline' | 'baseline' | 'tokyo' | 'royal' | 'volcano';

export type MovementMode = 'auto' | 'assisted';

export type MoveDir = -1 | 0 | 1;

export type Difficulty = 'easy' | 'medium' | 'hard';

export type PlayerSlot = 1 | 2;

export type Handedness = 'right' | 'left';

export type SwingSide = 'forehand' | 'backhand';

export type ShotType =
  | 'serve'
  | 'dink'
  | 'drop'
  | 'drive'
  | 'topspin'
  | 'slice'
  | 'volley'
  | 'lob'
  | 'bandeja'
  | 'smash';

export type ShotHint = 'auto' | 'dink' | 'drop' | 'drive' | 'topspin' | 'slice' | 'volley' | 'lob' | 'bandeja' | 'smash';

export type CourtSide = 'right' | 'left';

export type FeedbackKind = 'hit' | 'miss' | 'fault' | 'point';

export type TimingLabel = 'EARLY' | 'PERFECT' | 'LATE' | 'MISS';

export type CharacterId = 'jake' | 'marcus' | 'maya' | 'ryan' | 'kai' | 'mira' | 'rowan' | 'nia' | 'axel' | 'zane' | 'aria' | 'rex';

export type MenuActionType =
  | 'remote'
  | 'set_mode'
  | 'set_ruleset'
  | 'set_theme'
  | 'set_movement'
  | 'set_difficulty'
  | 'set_character'
  | 'set_target_score'
  | 'arm_super'
  | 'start'
  | 'pause'
  | 'resume'
  | 'recalibrate'
  | 'restart'
  | 'quit'
  | 'rematch'
  | 'tutorial_start'
  | 'tutorial_prev'
  | 'tutorial_next'
  | 'tutorial_try'
  | 'test_lab_start'
  | 'test_lab_feed';

export type TutorialMotionKind =
  | 'two_bounce'
  | 'serve'
  | 'forehand_backhand'
  | 'dink'
  | 'drop'
  | 'drive'
  | 'topspin'
  | 'slice'
  | 'volley'
  | 'lob'
  | 'bandeja'
  | 'smash';

export interface TutorialSyncInfo {
  index: number;
  total: number;
  id: TutorialMotionKind;
  title: string;
  phoneCue: string;
  shotHint: ShotHint;
  practicing: boolean;
  completed: boolean;
}

export type PlatformKind = 'android' | 'ios' | 'desktop';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SensorVector {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  w: number;
  x: number;
  y: number;
  z: number;
}

export type OrientationMode = 'full' | 'degraded_gyro' | 'degraded_gravity';

export type SwingSource = 'sensor' | 'keyboard' | 'touch' | 'replay' | 'ai' | 'tutorial';

export enum SwingPhase {
  IDLE = 'IDLE',
  PREPARATION = 'PREPARATION',
  FORWARD_SWING = 'FORWARD_SWING',
  STRIKE = 'STRIKE',
  RECOVERY = 'RECOVERY',
}

export interface MotionSample {
  /** Timestamp in milliseconds (monotonic or epoch). */
  t: number;
  /** Linear acceleration excluding gravity, m/s^2 (device frame). */
  ax: number;
  ay: number;
  az: number;
  /** Acceleration including gravity, m/s^2 (device frame). */
  gx: number;
  gy: number;
  gz: number;
  /** Rotation rate (deg/s): alpha (z), beta (x), gamma (y). */
  ra: number;
  rb: number;
  rg: number;
  /** Optional flags distinguishing genuinely missing sensors from legitimate 0 readings. */
  hasLinearAccel?: boolean;
  hasGravity?: boolean;
  hasGyro?: boolean;
  /** Optional DeviceOrientation Euler angles (deg) when available. */
  orientAlpha?: number;
  orientBeta?: number;
  orientGamma?: number;
  /** Screen orientation angle in degrees (0, 90, 180, 270). */
  screenAngleDeg?: number;
  /** Optional platform hint so sign normalization matches device. */
  platform?: PlatformKind;
}

export interface ProcessedMotionSample {
  t: number;
  dtSec: number;
  valid: boolean;
  confidence: number;
  orientationMode: OrientationMode;
  linearDevice: SensorVector;
  gravityDevice: SensorVector;
  gyroDevice: SensorVector;
  /** Player-relative coordinates: +X = right, +Y = up, +Z = forward toward opposing court. */
  linearPlayer: SensorVector;
  gravityPlayer: SensorVector;
  gyroPlayer: SensorVector;
  wrist?: SensorVector;
  orientationQuat: Quat;
  screenAngleDeg: number;
  raw: MotionSample;
}

export interface CalibrationData {
  /** Schema version (3 = directional orientation-aware calibration). */
  version?: number;
  hand: Handedness;
  /** Neutral gravity vector when holding phone like a paddle facing the screen (normalized device frame). */
  neutralGravity: SensorVector;
  /** Neutral orientation quaternion establishing initial player-relative heading/frame. */
  neutralQuat?: Quat;
  /** Peak linear acceleration observed across practice swings (m/s^2). */
  practicePeakAccel: number;
  /** Peak rotation speed observed across practice swings (deg/s). */
  practicePeakRot: number;
  /** Number of completed practice swings. */
  practiceCount: number;
  /** Resting linear acceleration bias (normalized device frame). */
  neutralAccelBias: SensorVector;
  /** Resting gyroscope bias (deg/s). */
  neutralGyroBias?: SensorVector;
  /** Screen angle at calibration time (deg). */
  screenAngleDeg?: number;
  /** Directional calibration response scales & expected sensor quality. */
  leftAimScale?: number;
  rightAimScale?: number;
  upLiftScale?: number;
  downLiftScale?: number;
  typicalSpeedMps?: number;
  sensorQuality?: number;
  orientationMode?: OrientationMode;
  calibratedAt: number;
}

export interface SwingEvent {
  seq: number;
  /** Event timestamp (backward-compatible alias for emitTime/strikeTime). */
  time: number;
  /** Estimated physical strike timestamp in sender clock (ms). */
  strikeTime?: number;
  /** Detector emit timestamp in sender clock (ms). */
  emitTime?: number;
  /** Normalized strength 0..1 scaled against calibration practice swings. */
  power: number;
  /** Stroke side for animation/form — independent of landing direction. */
  side: SwingSide;
  /** Canonical normalized lateral aim in [-1, 1]: -1 = player's left, +1 = player's right. */
  aimX?: number;
  /** Backward-compatible alias for aimX. */
  faceAngle: number;
  /** Vertical paddle lift in [-1, 1], positive = upward (lob/underhand), negative = downward (smash/slice). */
  lift: number;
  /** Relative face yaw around player up (+Y) in [-1, 1]. */
  faceYaw?: number;
  /** Explicit lateral spin/brushing intent in [-1, 1] decoupled from aimX. */
  spinIntent?: number;
  /** Confidence in directional aim extraction in [0, 1]. */
  aimConfidence?: number;
  /** Optional explicit shot modifier from phone thumb pills or keyboard shortcuts. */
  shotHint?: ShotHint;
  /** True when the player triggers a charged Signature Super Shot. */
  superShot?: boolean;
  /** Event origin for deduplication and replay isolation. */
  source?: SwingSource;
  /** Raw diagnostic values useful for tuning & debug view. */
  peakAccel?: number;
  peakRot?: number;
  durationMs?: number;
}

export interface ShotIntent {
  aimX: number;
  power: number;
  lift: number;
  spinIntent: number;
  shotType: ShotType;
  timingQuality: number;
}

export interface BallisticSolution {
  velocity: Vec3;
  predictedLanding: Vec3;
  landingErrorM: number;
  converged: boolean;
  hitNet: boolean;
}

export interface DeviceInfoSnapshot {
  platform: PlatformKind;
  userAgent: string;
  screenAngleDeg: number;
  hasLinearAccel: boolean;
  hasGravity: boolean;
  hasGyro: boolean;
  hasOrientation: boolean;
  sampleRateHz: number;
  orientationMode: OrientationMode;
}

export interface SwingDiagnosticSummary {
  seq: number;
  shotType: ShotType;
  aimInput: number;
  intendedTargetX: number;
  intendedTargetZ: number;
  predictedLandingX: number;
  predictedLandingZ: number;
  landingErrorM: number;
  converged: boolean;
  hitNet: boolean;
  netClearanceM: number;
  topspin: number;
  sidespin: number;
  timingOffsetMs: number;
  aimAssistDeltaX: number;
  velocity: Vec3;
  expectedDirection?: 'left' | 'center' | 'right';
}

export interface SwingRecording {
  version: number;
  configVersion: string;
  deviceInfo: DeviceInfoSnapshot;
  calibration: CalibrationData;
  expectedGesture: string;
  sensitivity: number;
  rawSamples: MotionSample[];
  processedSamples: ProcessedMotionSample[];
  detectedSwings: SwingEvent[];
  plannedShots: SwingDiagnosticSummary[];
  actualLandings: Vec3[];
}

export interface MatchScoreSnapshot {
  p1: number;
  p2: number;
  server: PlayerSlot;
  serveSide: CourtSide;
  rallyCount: number;
  longestRally: number;
  winner?: PlayerSlot;
  bestWallRally: number;
}

export interface OnlinePeerStats {
  p1Hits: number;
  p1PerfectHits: number;
  p1Winners: number;
  p1Faults: number;
  p2Hits: number;
  p2PerfectHits: number;
  p2Winners: number;
  p2Faults: number;
  fastestShotKmh: number;
  shotCounts: Partial<Record<ShotType, number>>;
}

export interface ConnectedPlayerInfo {
  slot: PlayerSlot;
  connected: boolean;
  calibrated: boolean;
  ready: boolean;
  hand: Handedness;
  rttMs: number;
}

export interface MatchStats {
  p1Hits: number;
  p1PerfectHits: number;
  p1Winners: number;
  p1Faults: number;
  fastestShotKmh: number;
  shotCounts: Partial<Record<ShotType, number>>;
}
