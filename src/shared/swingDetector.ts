import { GAME_CONFIG } from './config.js';
import {
  SensorProcessor,
  isValidMotionSample,
  normalizeRawSample,
  quatFromDeviceOrientation,
  quatFromTwoVectors,
  quatIdentity,
  vecDot,
  vecMag,
  vecNormalize,
  type SensorAvailability,
} from './sensorFusion.js';
import { SwingPhase } from './types.js';
import type {
  CalibrationData,
  Handedness,
  MotionSample,
  OrientationMode,
  ProcessedMotionSample,
  Quat,
  SensorVector,
  SwingEvent,
  SwingRecording,
  SwingSide,
} from './types.js';

export { SwingPhase };

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function applyDeadzone(v: number, dz: number): number {
  const abs = Math.abs(v);
  if (abs <= dz) return 0;
  return Math.sign(v) * ((abs - dz) / (1 - dz));
}

function meanVec(vs: SensorVector[]): SensorVector {
  if (vs.length === 0) return { x: 0, y: 0, z: 0 };
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const v of vs) {
    sx += v.x;
    sy += v.y;
    sz += v.z;
  }
  const inv = 1 / vs.length;
  return { x: sx * inv, y: sy * inv, z: sz * inv };
}

function stdDevVec(vs: SensorVector[], mean: SensorVector): number {
  if (vs.length <= 1) return 0;
  let sumSq = 0;
  for (const v of vs) {
    const dx = v.x - mean.x;
    const dy = v.y - mean.y;
    const dz = v.z - mean.z;
    sumSq += dx * dx + dy * dy + dz * dz;
  }
  return Math.sqrt(sumSq / vs.length);
}

export function createDefaultCalibration(hand: Handedness = 'right'): CalibrationData {
  const neutralGravity = { x: 0, y: 9.2, z: 3.3 };
  return {
    version: GAME_CONFIG.calibration.version,
    hand,
    neutralGravity,
    neutralQuat: quatFromTwoVectors(neutralGravity, { x: 0, y: 1, z: 0 }),
    neutralAccelBias: { x: 0, y: 0, z: 0 },
    neutralGyroBias: { x: 0, y: 0, z: 0 },
    screenAngleDeg: 0,
    leftAimScale: 1,
    rightAimScale: 1,
    upLiftScale: 1,
    downLiftScale: 1,
    typicalSpeedMps: GAME_CONFIG.swingDetection.minRefStrokeSpeedMps,
    sensorQuality: 1,
    orientationMode: 'degraded_gyro',
    practicePeakAccel: GAME_CONFIG.swingDetection.defaultMaxAccel * 0.72,
    practicePeakRot: GAME_CONFIG.swingDetection.defaultMaxRot * 0.72,
    practiceCount: 0,
    calibratedAt: 0,
  };
}

/**
 * Single-pass platform sign normalizer (delegates to sensorFusion).
 * Do NOT call before passing samples into SwingDetector — SensorProcessor normalizes once internally.
 */
export function normalizeSample(sample: MotionSample): MotionSample {
  return normalizeRawSample(sample);
}

/**
 * Computes average pure gravity & resting accel bias from still samples during calibration.
 */
export function computeNeutralCalibration(
  samples: MotionSample[],
  hand: Handedness,
): Pick<CalibrationData, 'hand' | 'neutralGravity' | 'neutralAccelBias' | 'neutralGyroBias' | 'neutralQuat' | 'screenAngleDeg' | 'orientationMode'> {
  const valid = samples.filter(isValidMotionSample);
  if (valid.length === 0) {
    const def = createDefaultCalibration(hand);
    return {
      hand,
      neutralGravity: def.neutralGravity,
      neutralAccelBias: def.neutralAccelBias,
      neutralGyroBias: def.neutralGyroBias,
      neutralQuat: def.neutralQuat,
      screenAngleDeg: 0,
      orientationMode: def.orientationMode,
    };
  }
  const norm = valid.map(normalizeRawSample);
  const gravs: SensorVector[] = [];
  const accs: SensorVector[] = [];
  const gyros: SensorVector[] = [];
  let orientCount = 0;
  let lastQuat: Quat = quatIdentity();
  let gyroSeen = false;

  for (const s of norm) {
    const gMag = Math.hypot(s.gx, s.gy, s.gz);
    if (s.hasGravity !== false && gMag > 4) {
      gravs.push(s.hasLinearAccel !== false ? { x: s.gx - s.ax, y: s.gy - s.ay, z: s.gz - s.az } : { x: s.gx, y: s.gy, z: s.gz });
    }
    if (s.hasLinearAccel !== false) {
      accs.push({ x: s.ax, y: s.ay, z: s.az });
    }
    if (s.hasGyro !== false) {
      const rMag = Math.hypot(s.ra, s.rb, s.rg);
      if (rMag > 0.05) gyroSeen = true;
      gyros.push({ x: s.rb, y: s.rg, z: s.ra });
    }
    if (Number.isFinite(s.orientAlpha) && Number.isFinite(s.orientBeta) && Number.isFinite(s.orientGamma)) {
      orientCount += 1;
      lastQuat = quatFromDeviceOrientation(s.orientAlpha!, s.orientBeta!, s.orientGamma!);
    }
  }

  const neutralGravity = gravs.length > 0 ? meanVec(gravs) : { x: 0, y: 9.2, z: 3.3 };
  const neutralAccelBias = accs.length > 0 ? meanVec(accs) : { x: 0, y: 0, z: 0 };
  const neutralGyroBias = gyros.length > 0 ? meanVec(gyros) : { x: 0, y: 0, z: 0 };
  const orientationMode: OrientationMode =
    orientCount > 0 ? 'full' : gyroSeen ? 'degraded_gyro' : 'degraded_gravity';
  const neutralQuat =
    orientCount > 0 ? lastQuat : quatFromTwoVectors(neutralGravity, { x: 0, y: 1, z: 0 });
  const screenAngleDeg = valid[valid.length - 1]?.screenAngleDeg ?? 0;

  return {
    hand,
    neutralGravity,
    neutralAccelBias,
    neutralGyroBias,
    neutralQuat,
    screenAngleDeg,
    orientationMode,
  };
}

export interface NeutralValidationResult {
  ok: boolean;
  reason?: string;
  neutral?: Pick<
    CalibrationData,
    'hand' | 'neutralGravity' | 'neutralAccelBias' | 'neutralGyroBias' | 'neutralQuat' | 'screenAngleDeg' | 'orientationMode'
  >;
  accelStd: number;
  gyroStd: number;
  sampleCount: number;
}

/**
 * Validates that neutral calibration samples are valid, sufficient, and stationary.
 */
export function validateNeutralSamples(samples: MotionSample[], hand: Handedness): NeutralValidationResult {
  const cfg = GAME_CONFIG.calibration;
  const valid = samples.filter(isValidMotionSample);
  if (valid.length < Math.max(4, cfg.minSamplesPerGesture * 2)) {
    return { ok: false, reason: 'Too few valid sensor samples. Hold steady and try again.', accelStd: 0, gyroStd: 0, sampleCount: valid.length };
  }
  const norm = valid.map(normalizeRawSample);
  const accs = norm.map((s) =>
    s.hasLinearAccel !== false ? { x: s.ax, y: s.ay, z: s.az } : { x: s.gx, y: s.gy, z: s.gz },
  );
  const gyros = norm.map((s) => ({ x: s.rb, y: s.rg, z: s.ra }));
  const accelStd = stdDevVec(accs, meanVec(accs));
  const gyroStd = stdDevVec(gyros, meanVec(gyros));

  if (accelStd > cfg.maxNeutralAccelStd || gyroStd > cfg.maxNeutralGyroStd) {
    return {
      ok: false,
      reason: 'Phone moved during neutral hold. Keep it still facing the screen.',
      accelStd,
      gyroStd,
      sampleCount: valid.length,
    };
  }
  const neutral = computeNeutralCalibration(valid, hand);
  return { ok: true, neutral, accelStd, gyroStd, sampleCount: valid.length };
}

export interface DirectionalCalibrationInput {
  neutral: Pick<
    CalibrationData,
    'hand' | 'neutralGravity' | 'neutralAccelBias' | 'neutralGyroBias' | 'neutralQuat' | 'screenAngleDeg' | 'orientationMode'
  >;
  leftSwings: SwingEvent[];
  rightSwings: SwingEvent[];
  upSwings: SwingEvent[];
  downSwings: SwingEvent[];
  powerSwings?: SwingEvent[];
}

export interface DirectionalCalibrationResult {
  ok: boolean;
  reason?: string;
  calibration?: CalibrationData;
}

/**
 * Derives a version-3 directional calibration from labelled neutral + left + right + up + down swings.
 * Rejects calibration if left/right movements are not clearly distinguishable.
 */
export function buildDirectionalCalibration(input: DirectionalCalibrationInput): DirectionalCalibrationResult {
  const cCfg = GAME_CONFIG.calibration;
  const sCfg = GAME_CONFIG.swingDetection;
  if (input.leftSwings.length === 0 || input.rightSwings.length === 0) {
    return { ok: false, reason: 'Need at least one left and one right calibration swing.' };
  }
  const avgLeft = input.leftSwings.reduce((s, ev) => s + (ev.aimX ?? ev.faceAngle), 0) / input.leftSwings.length;
  const avgRight = input.rightSwings.reduce((s, ev) => s + (ev.aimX ?? ev.faceAngle), 0) / input.rightSwings.length;
  if (avgRight - avgLeft < cCfg.minLeftRightSeparation || avgLeft >= -0.05 || avgRight <= 0.05) {
    return {
      ok: false,
      reason: `Left (${avgLeft.toFixed(2)}) and Right (${avgRight.toFixed(2)}) swings could not be clearly separated. Swing clearly across your body.`,
    };
  }

  const all = [...input.leftSwings, ...input.rightSwings, ...input.upSwings, ...input.downSwings, ...(input.powerSwings ?? [])];
  // A single wrist flick or clipped acceleration spike during setup
  // should not make ordinary strokes feel weak for the rest of the session.
  const typical=(values:number[])=>{
    const sorted=values.sort((a,b)=>a-b);
    const core=sorted.length>=5 ? sorted.slice(1,-1) : sorted;
    return core.reduce((sum,v)=>sum+v,0)/Math.max(1,core.length);
  };
  const avgAccel=typical(all.map(ev=>ev.peakAccel ?? sCfg.minPracticePeakAccel));
  const avgRot=typical(all.map(ev=>ev.peakRot ?? sCfg.minPracticePeakRot));

  const avgUp = input.upSwings.length > 0 ? input.upSwings.reduce((s, ev) => s + ev.lift, 0) / input.upSwings.length : 0.55;
  const avgDown = input.downSwings.length > 0 ? input.downSwings.reduce((s, ev) => s + ev.lift, 0) / input.downSwings.length : -0.5;

  const leftAimScale = clamp(0.68 / Math.max(0.25, Math.abs(avgLeft)), 0.72, 1.55);
  const rightAimScale = clamp(0.68 / Math.max(0.25, Math.abs(avgRight)), 0.72, 1.55);
  const upLiftScale = avgUp > 0.15 ? clamp(0.62 / avgUp, 0.75, 1.45) : 1.0;
  const downLiftScale = avgDown < -0.15 ? clamp(0.55 / Math.abs(avgDown), 0.75, 1.45) : 1.0;
  const avgConf = all.reduce((s, ev) => s + (ev.aimConfidence ?? 0.8), 0) / Math.max(1, all.length);

  return {
    ok: true,
    calibration: {
      version: cCfg.version,
      hand: input.neutral.hand,
      neutralGravity: input.neutral.neutralGravity,
      neutralAccelBias: input.neutral.neutralAccelBias,
      neutralGyroBias: input.neutral.neutralGyroBias ?? { x: 0, y: 0, z: 0 },
      neutralQuat: input.neutral.neutralQuat,
      screenAngleDeg: input.neutral.screenAngleDeg ?? 0,
      orientationMode: input.neutral.orientationMode ?? 'degraded_gyro',
      leftAimScale,
      rightAimScale,
      upLiftScale,
      downLiftScale,
      typicalSpeedMps: sCfg.minRefStrokeSpeedMps,
      sensorQuality: clamp(avgConf, 0.3, 1),
      practicePeakAccel: clamp(avgAccel, sCfg.minPracticePeakAccel, sCfg.defaultMaxAccel * 1.6),
      practicePeakRot: clamp(avgRot, sCfg.minPracticePeakRot, sCfg.defaultMaxRot * 1.8),
      practiceCount: all.length,
      calibratedAt: Date.now(),
    },
  };
}

export interface SwingDetectorDiagnostics {
  phase: SwingPhase;
  candidateStartMs: number;
  peakTimeMs: number;
  liveVelocity: SensorVector;
  lastProcessed: ProcessedMotionSample | null;
  availability: SensorAvailability;
  lastSwing: SwingEvent | null;
}

/**
 * Phase-based player-relative swing detector using:
 * - Orientation-aware SensorProcessor (quaternion tracking + dynamic gravity compensation + single-pass sign normalization)
 * - Timestamped ring buffer of ProcessedMotionSample
 * - Trapezoidal short-window velocity estimation in player frame (+X right, +Y up, +Z forward)
 * - Explicit 5-phase state machine: IDLE -> PREPARATION -> FORWARD_SWING -> STRIKE -> RECOVERY
 * - Contact-local directional feature extraction (-80 ms .. +25 ms around strike timestamp)
 * - Independent aimX, power, lift, faceYaw, spinIntent, side, and aimConfidence
 */
export type ResponseMode='relaxed'|'balanced'|'competitive';
const responseTuning={
  relaxed:{start:.9,peak:GAME_CONFIG.swingDetection.peakWindowMs,wait:GAME_CONFIG.swingDetection.windupWaitMs,quiet:65,cooldown:340,drop:.72},
  balanced:{start:1,peak:22,wait:94,quiet:GAME_CONFIG.swingDetection.recoveryHoldMs,cooldown:GAME_CONFIG.swingDetection.cooldownMs,drop:.80},
  competitive:{start:1,peak:14,wait:80,quiet:38,cooldown:255,drop:.86},
};

export class SwingDetector {
  private response:ResponseMode='balanced';
  private idleNoise=0;
  private touchSince=Infinity;
  // The phone enables soft touches only during play. Never interpret
  // adjustments in the lobby, service setup or calibration as a dink.
  setSoftTouchEnabled(enabled:boolean) {
    if(!enabled) this.touchSince=Infinity;
    else if(this.touchSince===Infinity) this.touchSince=this.lastProcessed?.t ?? -Infinity;
  }

  get noiseFloor(){return this.idleNoise;}
  restoreNoise(value:number) {
    this.idleNoise=Number.isFinite(value)?clamp(value,0,2):0;
  }
  setResponseMode(value:ResponseMode) {
    if(this.response===value) return;
    this.response=value;
    this.reset();
  }

  private calibration: CalibrationData;
  private processor: SensorProcessor;
  private ring: ProcessedMotionSample[] = [];
  private phase: SwingPhase = SwingPhase.IDLE;
  private seq = 0;

  private lastProcessed: ProcessedMotionSample | null = null;
  private lastSwing: SwingEvent | null = null;
  private prevLinPlayer: SensorVector = { x: 0, y: 0, z: 0 };
  private liveVelocity: SensorVector = { x: 0, y: 0, z: 0 };
  private activeVelSinceMs = -Infinity;

  private forwardStartMs = 0;
  private peakTimeMs = 0;
  private peakScore = 0;
  private peakAccel = 0;
  private peakRot = 0;
  private forwardSampleCount = 0;
  private quietSince = Infinity;
  private cooldownUntilMs = -Infinity;
  private stillSinceMs = -Infinity;
  private lastAimSign: -1 | 0 | 1 = 0;
  private sensitivityMultiplier = 1.0;

  constructor(calibration: CalibrationData = createDefaultCalibration('right')) {
    this.calibration = calibration;
    this.processor = new SensorProcessor(calibration);
  }

  beginMotionSession(): void {
    this.reset();
    this.processor.anchorSessionHeading();
  }

  setSensitivityMultiplier(mult: number): void {
    this.sensitivityMultiplier = clamp(mult, 0.55, 1.7);
  }

  getSensitivityMultiplier(): number {
    return this.sensitivityMultiplier;
  }

  getCalibration(): CalibrationData {
    return this.calibration;
  }

  setCalibration(calibration: CalibrationData): void {
    this.calibration = calibration;
    this.idleNoise=0;
    this.processor.applyCalibration(calibration);
    this.reset();
  }

  setHandedness(hand: Handedness): void {
    this.calibration = { ...this.calibration, hand };
  }

  getPhase(): SwingPhase {
    return this.phase;
  }

  getDiagnostics(): SwingDetectorDiagnostics {
    return {
      phase: this.phase,
      candidateStartMs: this.forwardStartMs,
      peakTimeMs: this.peakTimeMs,
      liveVelocity: { ...this.liveVelocity },
      lastProcessed: this.lastProcessed,
      availability: this.processor.getAvailability(),
      lastSwing: this.lastSwing,
    };
  }

  reset(): void {
    this.processor.reset();
    this.ring = [];
    this.phase = SwingPhase.IDLE;
    this.lastProcessed = null;
    this.prevLinPlayer = { x: 0, y: 0, z: 0 };
    this.liveVelocity = { x: 0, y: 0, z: 0 };
    this.activeVelSinceMs = -Infinity;
    this.forwardStartMs = 0;
    this.peakTimeMs = 0;
    this.peakScore = 0;
    this.peakAccel = 0;
    this.peakRot = 0;
    this.forwardSampleCount = 0;
    this.quietSince = Infinity;
    this.cooldownUntilMs = -Infinity;
    this.stillSinceMs = -Infinity;
    this.lastAimSign = 0;
  }

  processSample(raw: MotionSample): SwingEvent | null {
    const res = this.processSampleWithDiagnostics(raw);
    return res.swing;
  }

  processSampleWithDiagnostics(raw: MotionSample): { processed: ProcessedMotionSample; swing: SwingEvent | null } {
    const cfg = GAME_CONFIG.swingDetection;
    const fCfg = GAME_CONFIG.sensorFusion;

    // A sensor gap invalidates the partial gesture. Preserve the cooldown
    // when it interrupts follow-through so the same swing cannot fire twice.
    if (this.lastProcessed) {
      const gap = raw.t - this.lastProcessed.t;
      if (gap < -1000 || gap > GAME_CONFIG.sensorValidation.maxDtSec * 1000) {
        const until = this.cooldownUntilMs;
        this.reset();
        if (gap > 0 && raw.t < until) {
          this.phase = SwingPhase.RECOVERY;
          this.cooldownUntilMs = until;
        }
      }
    }

    const p = this.processor.process(raw);
    this.lastProcessed = p;

    if (!p.valid) {
      return { processed: p, swing: null };
    }

    const t = p.t;
    const dt = p.dtSec;

    // Maintain timestamped ring buffer for contact-local window integration
    this.ring.push(p);
    const minKeepT = t - fCfg.ringBufferDurationMs;
    while (this.ring.length > 0 && (this.ring[0]?.t ?? Infinity) < minKeepT) {
      this.ring.shift();
    }

    const lin = p.linearPlayer;
    const gyr = p.gyroPlayer;
    const accelMag = vecMag(lin);
    const rotMag = vecMag(gyr);

    // Update live damped trapezoidal velocity in player-relative frame (+X right, +Y up, +Z forward)
    const isStill = accelMag < fCfg.stillAccelMps2 && rotMag < fCfg.stillGyroDegPerSec;
    if (dt <= 0) {
      this.liveVelocity = { x: 0, y: 0, z: 0 };
      this.activeVelSinceMs = -Infinity;
    } else if (isStill) {
      const decay = Math.exp(-dt / fCfg.velocityDecayIdleSec);
      this.liveVelocity.x *= decay;
      this.liveVelocity.y *= decay;
      this.liveVelocity.z *= decay;
      if (vecMag(this.liveVelocity) < 0.05) {
        this.liveVelocity = { x: 0, y: 0, z: 0 };
        this.activeVelSinceMs = -Infinity;
      }
    } else {
      if (!Number.isFinite(this.activeVelSinceMs)) this.activeVelSinceMs = t;
      const decay =
        t - this.activeVelSinceMs > fCfg.maxVelocityIntegrationMs
          ? Math.exp(-dt / 0.14)
          : Math.exp(-dt / fCfg.velocityDecayActiveSec);
      this.liveVelocity.x = (this.liveVelocity.x + 0.5 * (this.prevLinPlayer.x + lin.x) * dt) * decay;
      this.liveVelocity.y = (this.liveVelocity.y + 0.5 * (this.prevLinPlayer.y + lin.y) * dt) * decay;
      this.liveVelocity.z = (this.liveVelocity.z + 0.5 * (this.prevLinPlayer.z + lin.z) * dt) * decay;
    }
    this.prevLinPlayer = { ...lin };

    const mode=responseTuning[this.response];
    // Learn only at rest. Time weighting keeps 30 and 120 Hz devices comparable.
    if(this.phase===SwingPhase.IDLE && isStill && dt>0)
      this.idleNoise+=(accelMag-this.idleNoise)*(1-Math.exp(-dt/1.2));
    const noiseGuard=clamp((this.idleNoise-.45)*.45,0,.65);
    const accelThresh = cfg.accelStartThreshold * this.sensitivityMultiplier * mode.start + noiseGuard;
    const rotThresh = cfg.rotStartThreshold * this.sensitivityMultiplier;
    const combinedScore = accelMag / accelThresh + rotMag / rotThresh;
    const forwardIntent = lin.z >= -accelMag * 0.42;
    const isBackswing = lin.z < -accelThresh * 0.48 && this.liveVelocity.z < 0.2;

    if (isStill) {
      if (!Number.isFinite(this.stillSinceMs)) this.stillSinceMs = t;
    } else {
      this.stillSinceMs = -Infinity;
    }

    // ---------------------------------------------------------------- RECOVERY
    if (this.phase === SwingPhase.RECOVERY) {
      const belowRecover =
        accelMag < accelThresh * cfg.recoveryAccelRatio &&
        rotMag < rotThresh * cfg.recoveryGyroRatio;
      // Continued motion after the cooldown is still follow-through.
      if (belowRecover) this.quietSince=Math.min(this.quietSince,t);
      const settled=t-this.quietSince>=mode.quiet;
      if (!belowRecover) this.quietSince=Infinity;
      if (!settled || t<this.cooldownUntilMs) return { processed:p, swing:null };
      this.phase=SwingPhase.IDLE;
    }

    // ---------------------------------------------------------------- IDLE / PREPARATION
    if (this.phase === SwingPhase.IDLE || this.phase === SwingPhase.PREPARATION) {
      const crossedBoth = accelMag >= accelThresh && rotMag >= rotThresh * 0.36;
      const crossedAccelOnly = accelMag >= accelThresh * 1.24;
      const triggered = crossedBoth || crossedAccelOnly;

      if (!triggered) {
        if(t>this.touchSince) {
          const touch=this.softTouch(p,accelThresh);
          if(touch) return {processed:p,swing:touch};
        }
        // Exit preparation smoothly if user stops mid-wind-up
        if (this.phase === SwingPhase.PREPARATION && Number.isFinite(this.stillSinceMs) && t - this.stillSinceMs > 120) {
          this.phase = SwingPhase.IDLE;
        }
        return { processed: p, swing: null };
      }

      if (isBackswing) {
        // Wind-up pulling phone backward: enter PREPARATION, NEVER emit a shot or finalize aim!
        this.phase = SwingPhase.PREPARATION;
        return { processed: p, swing: null };
      }

      if (forwardIntent) {
        // Begin FORWARD_SWING phase
        this.phase = SwingPhase.FORWARD_SWING;
        this.forwardStartMs = t;
        this.peakTimeMs = t;
        this.peakScore = combinedScore;
        this.peakAccel = accelMag;
        this.peakRot = rotMag;
        this.forwardSampleCount = 1;
        return { processed: p, swing: null };
      }

      return { processed: p, swing: null };
    }

    // ---------------------------------------------------------------- FORWARD_SWING -> STRIKE
    if (this.phase === SwingPhase.FORWARD_SWING) {
      // Count only supporting motion. Idle samples after a bump are not evidence.
      if (forwardIntent && accelMag>=accelThresh*.45) this.forwardSampleCount += 1;

      // Ignore deceleration reversal spikes (-Z deceleration after a real +Z forward swing peak!)
      const isDecelReversal = lin.z < -accelThresh * 0.55 && this.peakAccel >= accelThresh * 1.2;

      if (!isDecelReversal && combinedScore > this.peakScore * 1.18) {
        // Stronger genuine forward strike replaces gentle wind-up trigger
        this.forwardStartMs = t;
        this.peakTimeMs = t;
        this.peakScore = combinedScore;
        this.peakAccel = Math.max(this.peakAccel, accelMag);
        this.peakRot = Math.max(this.peakRot, rotMag);
      } else if (!isDecelReversal && combinedScore >= this.peakScore) {
        this.peakTimeMs = t;
        this.peakScore = combinedScore;
        this.peakAccel = Math.max(this.peakAccel, accelMag);
        this.peakRot = Math.max(this.peakRot, rotMag);
      }

      const elapsed = t - this.forwardStartMs;
      const sincePeak = t - this.peakTimeMs;
      const isStrong = this.peakScore >= cfg.strongScoreThreshold || this.peakAccel >= accelThresh * 2.4;
      const dropping = combinedScore < this.peakScore * mode.drop || isDecelReversal;
      // Keep the longer confirmation on sparse or ambiguous movements.
      const confirm=this.forwardSampleCount>=3 ? mode.peak : cfg.peakWindowMs;
      const readyStrong = isStrong && sincePeak >= confirm && dropping;
      // A clean forward pulse with a clear release needs less confirmation
      // than an ambiguous wind-up. Keep the longer wait for sparse signals.
      const released=this.forwardSampleCount>=3 && this.liveVelocity.z>.12 &&
        combinedScore<this.peakScore*.55 && !isBackswing;
      const wait=released ? Math.min(mode.wait,64) : mode.wait;
      const readyGentle = !isStrong && elapsed >= wait && sincePeak >= confirm;

      if (elapsed >= cfg.maxPeakWaitMs || readyStrong || readyGentle) {
        // Sparse devices may only capture one peak. Require adjacent motion
        // there too, but allow a weaker sample on either side of the peak.
        if (this.forwardSampleCount < 2 && !this.ring.some(s =>
          s.t!==this.peakTimeMs && Math.abs(s.t-this.peakTimeMs)<=85 &&
          s.linearPlayer.z>0 && vecMag(s.linearPlayer)>=accelThresh*.15)) {
          this.phase = SwingPhase.IDLE;
          return { processed: p, swing: null };
        }

        // Reject a quick shake that reverses without a committed forward stroke.
        if(this.forwardSampleCount>=2 && !this.ring.some(s=>s.t>=this.forwardStartMs &&
          s.t<=this.peakTimeMs+35 && s.linearPlayer.z>accelThresh*.12) &&
          this.peakRot<rotThresh && this.liveVelocity.z<=0) {
          this.phase=SwingPhase.IDLE;
          return {processed:p,swing:null};
        }
        this.phase = SwingPhase.STRIKE;
        const swing = this.extractSwingEvent(t, elapsed);
        this.recover(swing,t);
        return { processed: p, swing };
      }
    }

    return { processed: p, swing: null };
  }

  private recover(swing:SwingEvent,t:number) {
    this.lastSwing=swing;
    this.phase=SwingPhase.RECOVERY;
    this.quietSince=Infinity;
    this.cooldownUntilMs=t+responseTuning[this.response].cooldown;
  }

  // Look for a small forward push that has already started easing off.
  // Integrated impulse rejects one-sample spikes, even at a low sensor rate.
  private softTouch(p:ProcessedMotionSample,threshold:number):SwingEvent|null {
    // A soft kitchen push is identified by its accumulated forward motion.
    // A longer, lower peak can deliver the same impulse as a quick tap.
    const floor=Math.max(1.12,Math.min(1.8,threshold*.18),this.idleNoise*2.8);
    const tail=this.ring[this.ring.length-2];
    if(!tail || p.linearPlayer.z>=tail.linearPlayer.z || tail.linearPlayer.z<floor*.32) return null;
    let end=p, peak=tail, count=0, impulse=0, start=p.t;
    const earliest=Math.max(p.t-260,this.touchSince,this.cooldownUntilMs);
    let forward=true;
    for(let i=this.ring.length-2;i>=0;i--) {
      const s=this.ring[i]!, v=s.linearPlayer, dt=end.t-s.t;
      if(s.t<=earliest || dt<=0 || dt>75) break;
      if(v.z<floor*.32) {
        // Include only the leading partial interval for sparse sensors.
        if(dt>=30 && v.z>=0 && end!==p) {
          impulse+=(v.z+end.linearPlayer.z)*.0005*dt;
          start=s.t;
          end=s;
        }
        break;
      }
      if(v.z<vecMag(v)*.44 || v.y<-.62*v.z || vecMag(s.gyroPlayer)>125) return null;
      if(v.z<vecMag(v)*.77 || vecMag(s.gyroPlayer)>65) forward=false;
      if(v.z>peak.linearPlayer.z) peak=s;
      if(v.z>=floor*.6) count++;
      impulse+=(v.z+Math.max(0,end.linearPlayer.z))*.0005*dt;
      start=s.t;
      end=s;
    }
    const z=peak.linearPlayer.z;
    // Two readings on a 20 Hz phone can cover the same push as ten at
    // 100 Hz. Require duration and direction rather than a high sample count.
    const sustained=count>=2 && p.t-start>=75 && impulse>=.095 && this.idleNoise<.36 &&
      peak.linearPlayer.z>vecMag(peak.linearPlayer)*.8;
    // Only accept a low peak when a quiet device saw a coherent push
    // build and release. A held tilt or a short bump isn't a stroke.
    const slow=forward && this.idleNoise<.36 && p.t-start>=130 && impulse>=.109 &&
      peak.t-start>=55 && end.linearPlayer.z<z*.82 && z>=Math.max(.76,floor*.63);
    if((!slow && z<(sustained?Math.max(1.04,floor*.9):floor)) || count<2 ||
       p.t-start<48 || impulse<.085 || p.t-peak.t<18 || p.linearPlayer.z>z*.72) return null;
    this.forwardStartMs=start;
    this.peakTimeMs=peak.t;
    this.peakAccel=vecMag(peak.linearPlayer);
    this.peakRot=vecMag(peak.gyroPlayer);
    const shot=this.extractSwingEvent(p.t,p.t-start);
    // Keep automatic classification so the same gesture becomes a drop
    // farther back. Preserve the calibrated lateral direction and handedness.
    shot.power=clamp(.105+impulse*.38+(this.response==='relaxed'?.025:0),.13,.30);
    shot.lift=clamp(shot.lift,.04,.25);
    this.recover(shot,p.t);
    return shot;
  }

  /**
   * Computes contact-local trapezoidal velocity, directional aimX, power, lift, faceYaw, spinIntent,
   * side, and aimConfidence from the ring buffer around `this.peakTimeMs`.
   */
  private extractSwingEvent(emitTime: number, durationMs: number): SwingEvent {
    const cfg = GAME_CONFIG.swingDetection;
    const aimCfg = GAME_CONFIG.aiming;
    const cal = this.calibration;
    const strikeTime = this.peakTimeMs;

    const winStart = strikeTime - aimCfg.velocityWindowBeforeMs;
    const winEnd = strikeTime + aimCfg.velocityWindowAfterMs;

    // Gather active forward stroke samples up to winEnd for drift-free trapezoidal velocity integration
    const integStart = Math.max(this.forwardStartMs - 32, strikeTime - 180);
    const strokeSamples = this.ring.filter(s =>
      s.t >= integStart && s.t <= winEnd &&
      (s.t >= this.forwardStartMs || s.linearPlayer.z >= -1));
    const contactWindow = strokeSamples.filter(s => s.t >= winStart);
    const useWindow = contactWindow.length > 0 ? contactWindow : strokeSamples;

    // Compute contact-local stroke velocity in player frame (+X right, +Y up, +Z forward)
    let vel: SensorVector = { x: 0, y: 0, z: 0 };
    if (strokeSamples.length >= 2) {
      for (let i = 1; i < strokeSamples.length; i++) {
        const a = strokeSamples[i - 1];
        const b = strokeSamples[i];
        if (!a || !b) continue;
        const dt = (b.t - a.t) / 1000;
        if (dt <= 0 || dt > GAME_CONFIG.sensorValidation.maxDtSec) continue;
        // Stop integrating once acceleration clearly flips backward (deceleration tail)
        if (b.t > strikeTime && b.linearPlayer.z < -cfg.accelStartThreshold * 0.5) break;
        vel.x += 0.5 * (a.linearPlayer.x + b.linearPlayer.x) * dt;
        vel.y += 0.5 * (a.linearPlayer.y + b.linearPlayer.y) * dt;
        vel.z += 0.5 * (a.linearPlayer.z + b.linearPlayer.z) * dt;
      }
    } else if (useWindow[0]) {
      // Single-sample low-Hz fallback: scale acceleration by nominal impulse step
      const first = useWindow[0];
      const s0 = first.linearPlayer;
      const dtEff = Math.max(0.032, first.dtSec || 0.05);
      vel = { x: s0.x * dtEff, y: s0.y * dtEff, z: s0.z * dtEff };
    }

    // Contact-local weighted average accel and gyro (strictly ignoring deceleration reversals)
    let wSum = 0;
    let avgAx = 0;
    let avgAy = 0;
    let avgAz = 0;
    let avgGx = 0;
    let avgGy = 0;
    let avgGz = 0;
    let avgSampleConf = 0;
    for (const s of useWindow) {
      if (s.t > strikeTime && s.linearPlayer.z < -cfg.accelStartThreshold * 0.55) continue;
      const proximity = Math.exp(-Math.pow((s.t - strikeTime) / 48, 2));
      const w = Math.max(0.2, proximity * (0.5 + vecMag(s.linearPlayer) / Math.max(1, this.peakAccel)));
      wSum += w;
      avgAx += s.linearPlayer.x * w;
      avgAy += s.linearPlayer.y * w;
      avgAz += s.linearPlayer.z * w;
      avgGx += s.gyroPlayer.x * w;
      avgGy += s.gyroPlayer.y * w;
      avgGz += s.gyroPlayer.z * w;
      avgSampleConf += s.confidence * w;
    }
    if (wSum > 1e-4) {
      const inv = 1 / wSum;
      avgAx *= inv;
      avgAy *= inv;
      avgAz *= inv;
      avgGx *= inv;
      avgGy *= inv;
      avgGz *= inv;
      avgSampleConf *= inv;
    } else {
      avgSampleConf = this.lastProcessed?.confidence ?? 0.6;
    }

    // Compute directional consistency across contact window
    const velHoriz = Math.hypot(vel.x, vel.z);
    const velSpeed = Math.hypot(vel.x, vel.y, vel.z);
    const refDir: SensorVector =
      velHoriz > 0.15
        ? vecNormalize({ x: vel.x, y: 0, z: Math.max(0.05, vel.z) })
        : vecNormalize({ x: avgAx, y: 0, z: Math.max(0.05, avgAz) });
    let alignSum = 0;
    let alignW = 0;
    for (const s of useWindow) {
      if (s.t > strikeTime && s.linearPlayer.z < -cfg.accelStartThreshold * 0.55) continue;
      const hMag = Math.hypot(s.linearPlayer.x, s.linearPlayer.z);
      if (hMag < 1.5) continue;
      const d = vecDot(vecNormalize({ x: s.linearPlayer.x, y: 0, z: s.linearPlayer.z }), refDir);
      alignSum += clamp((d + 1) * 0.5, 0, 1) * hMag;
      alignW += hMag;
    }
    const dirConsistency = alignW > 1e-4 ? alignSum / alignW : 0.72;
    const speedFactor = clamp(velHoriz / Math.max(0.35, aimCfg.minReliableSpeedMps * 0.8), 0.35, 1);
    const aimConfidence = clamp(avgSampleConf * (0.45 + dirConsistency * 0.4 + speedFactor * 0.15), 0, 1);

    // 1. Canonical horizontal aimX from short-window player-relative velocity (NEVER overridden by side/wrist!)
    const denom = Math.max(aimCfg.minReliableSpeedMps, velHoriz);
    let rawAimX = vel.x / denom;
    if (velHoriz < 0.22 && Math.hypot(avgAx, avgAz) > 2) {
      // Ultra-low-Hz fallback using pure player-relative horizontal accel vector
      rawAimX = avgAx / Math.max(6, Math.hypot(avgAx, avgAz));
    }
    // Do not let an earlier wrist flick reverse a clear contact impulse.
    const lateral = avgAx / Math.max(6, Math.hypot(avgAx, avgAz));
    if (lateral * rawAimX < 0) {
      rawAimX = Math.abs(lateral) > .25 ? lateral : 0;
    } else if (Math.abs(lateral)<aimCfg.deadzone && avgAz>cfg.accelStartThreshold) {
      // The contact is straight even if the preparation had some lateral drift.
      rawAimX=0;
    }
    const calScale = rawAimX < 0 ? (cal.leftAimScale ?? 1) : (cal.rightAimScale ?? 1);
    rawAimX = clamp(rawAimX * calScale, -1, 1);

    // Hysteresis deadzone prevents rapid sign flipping right around neutral center
    const dz = this.lastAimSign*rawAimX>0 && Math.abs(lateral)>=aimCfg.deadzone
      ? Math.max(.03,aimCfg.deadzone-aimCfg.deadzoneHysteresis) : aimCfg.deadzone;
    // A wide diagonal still needs forward motion. Directional calibration
    // maps a deliberate left/right stroke to 0.68 before the deadzone.
    const lateralAim = applyDeadzone(rawAimX, dz);
    const magnitude = Math.abs(lateralAim);
    const wide = clamp((magnitude - .12) / (.64 - .12), 0, 1);
    const reach = magnitude + (1-magnitude) * wide * wide * (3-2*wide);
    const aimX = aimConfidence < aimCfg.minDirectionConfidence ? 0 : Math.sign(lateralAim)*reach;
    this.lastAimSign = aimX < -0.02 ? -1 : aimX > 0.02 ? 1 : 0;

    // 2. Monotonic calibrated power curve (speed + peak accel + peak rot; resists premature saturation)
    const refAccel = Math.max(cfg.minPracticePeakAccel, cal.practicePeakAccel);
    const refRot = Math.max(cfg.minPracticePeakRot, cal.practicePeakRot);
    const refSpeed = Math.max(cfg.minRefStrokeSpeedMps, cal.typicalSpeedMps ?? cfg.minRefStrokeSpeedMps);
    // Integrate a fixed contact window instead of weighting a burst of
    // closely spaced readings as if each represented a full sensor tick.
    let impulse=0,rotation=0,span=0;
    for(let i=1;i<strokeSamples.length;i++){
      const a=strokeSamples[i-1]!, b=strokeSamples[i]!;
      const elapsed=b.t-a.t;
      if(elapsed<=0 || elapsed>85) continue;
      const from=Math.max(a.t,strikeTime-28), to=Math.min(b.t,strikeTime+14);
      if(to<=from) continue;
      const k=((from+to)*.5-a.t)/elapsed;
      impulse+=(to-from)*((1-k)*vecMag(a.linearPlayer)+k*vecMag(b.linearPlayer));
      rotation+=(to-from)*((1-k)*vecMag(a.gyroPlayer)+k*vecMag(b.gyroPlayer));
      span+=to-from;
    }
    // Estimate a missed peak between ticks only when both neighbours support
    // a smooth pulse. Cap correction and discount isolated spikes.
    const peakIndex=strokeSamples.findIndex(s=>s.t===strikeTime);
    const left=strokeSamples[peakIndex-1], right=strokeSamples[peakIndex+1];
    const stablePeak=(peak:number,area:number,field:'linearPlayer'|'gyroPlayer')=>{
      if(span>=24 && area/span<peak*.65) return .55*peak+.45*(area/span)/.65;
      if(!left || !right || peak<=0) return peak;
      const a=strikeTime-left.t, b=right.t-strikeTime;
      const l=vecMag(left[field])/peak, r=vecMag(right[field])/peak;
      if(a<=0 || b<=0 || a>45 || b>45 || l<.12 || r<.12 || l>1 || r>1) return peak;
      const rise=-Math.log(l)/a, fall=-Math.log(r)/b;
      const curvature=(rise+fall)/(a+b);
      if(curvature<1e-6) return peak;
      const slope=rise-a*curvature;
      return peak*Math.exp(Math.min(.08,slope*slope/(4*curvature)));
    };
    const accel=stablePeak(this.peakAccel,impulse,'linearPlayer');
    const normAccel = clamp(accel / refAccel, 0, 2.0);
    const normRot = clamp(stablePeak(this.peakRot,rotation,'gyroPlayer') / refRot, 0, 2.0);
    const normSpeed = clamp(velSpeed / refSpeed, 0, 2.0);
    const ratio = normAccel * 0.52 + normRot * 0.22 + normSpeed * 0.26;
    const linearPower = clamp((ratio - cfg.powerCurveFloor) / cfg.powerCurveSpan, 0, 1);
    // A compact forward drive may have almost no wrist rotation. Keep it
    // distinct from a soft drop even when a phone undersamples the peak.
    const accelerationFloor = Math.max(0, accel - 8) * 0.044;
    // Keep touch shots unchanged. Above a firm drive, compress the sensor
    // peak and reserve the last few percent for a sustained hard swing.
    const strength = Math.max(accelerationFloor, Math.pow(linearPower, cfg.powerCurveExp));
    const sustained = clamp((normSpeed - .5) / .55, 0, 1);
    // A committed forward drive can reach full power without a wrist whip.
    // Keep sideways acceleration and single-sample spikes out of this boost.
    const direction=avgAz/Math.max(1,Math.hypot(avgAx,avgAz));
    const forwardLoad=clamp((direction-.78)/.16,0,1)*clamp((dirConsistency-.8)/.16,0,1);
    const effort=accel/refAccel;
    // A 20–30 Hz device may have no reading in the last 32 ms before
    // contact. Check the surrounding pulse rather than the peak alone.
    const supported=effort>1.28 && this.ring.some(sample=>{
      const gap=Math.abs(sample.t-strikeTime);
      return gap>=22 && gap<=65 && sample.linearPlayer.z>accel*.42;
    });
    const extra = Math.max(clamp((effort-1.85)/.8,0,1)*sustained,
      supported ? forwardLoad*clamp((effort-1.28)/.46,0,1) : 0);
    const power = strength <= .68 ? Math.max(.08,strength)
      : Math.min(1, .68 + .24 * (1-Math.exp(-3*(strength-.68))) + .1*extra);

    // 3. Player-relative vertical lift (velocity + vertical accel + pitch gyro)
    const velLift = velSpeed > 0.2 ? vel.y / Math.max(0.6, velSpeed) : 0;
    const accelLift = avgAy * cfg.liftAccelUpWeight;
    const rotLift = avgGx * cfg.liftRotBetaWeight;
    const rawLift = velLift * cfg.liftVelYWeight + accelLift * 0.48 + rotLift * 0.52;
    const liftScale = rawLift >= 0 ? (cal.upLiftScale ?? 1) : (cal.downLiftScale ?? 1);
    // Wrist pitch alone can resemble a lob. Separate a forward brush from a
    // genuinely upward path using the measured impulse in the calibrated frame.
    const rise = avgAy / Math.max(1, Math.hypot(avgAx, avgAz));
    const measuredLift = rawLift * liftScale;
    const liftCeiling = clamp(0.12 + rise * 0.29 + Math.max(0, rise - 1.1) * 0.92, 0.16, 1);
    const lift = clamp(measuredLift, -1, liftCeiling);

    // 4. Face yaw & stroke side (animation/form ONLY, independent of landing aimX!)
    // Use player-relative yaw around up (+Y) blended lightly with roll around forward (-Z) for wrist whip forms.
    const yawSignal = avgGy - avgGz * 0.45;
    const faceYaw = clamp(yawSignal * cfg.faceAngleYawWeight, -1, 1);
    const handedSign = cal.hand === 'right' ? 1 : -1;
    const side: SwingSide = yawSignal * handedSign >= 0 ? 'forehand' : 'backhand';

    // 5. Decoupled lateral spinIntent (ONLY from explicit rotational brushing, NOT from aimX or side!)
    const brushSignal = clamp(faceYaw * 0.55 - avgGz * 0.001, -1, 1);
    const spinIntent = applyDeadzone(brushSignal, 0.22);

    this.seq += 1;
    return {
      seq: this.seq,
      time: emitTime,
      strikeTime,
      emitTime,
      power: Math.round((this.response==='relaxed' ? power+.28*power*(1-power) : power)*1000)/1000,
      side,
      aimX: Math.round(aimX * 1000) / 1000,
      faceAngle: Math.round(aimX * 1000) / 1000,
      lift: Math.round(lift * 1000) / 1000,
      faceYaw: Math.round(faceYaw * 1000) / 1000,
      spinIntent: Math.round(spinIntent * 1000) / 1000,
      aimConfidence: Math.round(aimConfidence * 1000) / 1000,
      source: 'sensor',
      peakAccel: Math.round(this.peakAccel * 100) / 100,
      peakRot: Math.round(this.peakRot * 10) / 10,
      durationMs: Math.round(durationMs),
    };
  }

  replayTrace(samples: MotionSample[]): SwingEvent[] {
    this.reset();
    const out: SwingEvent[] = [];
    for (const s of samples) {
      const ev = this.processSample(s);
      if (ev) out.push(ev);
    }
    return out;
  }
}

/**
 * Deterministically replays a saved SwingRecording using a completely ISOLATED detector instance.
 * Never touches any live SwingDetector state.
 */
export function replayRecording(recording: SwingRecording): {
  swings: SwingEvent[];
  processed: ProcessedMotionSample[];
  legacyWarning: boolean;
} {
  const calCopy: CalibrationData = structuredClone(recording.calibration);
  const isolated = new SwingDetector(calCopy);
  isolated.setSensitivityMultiplier(recording.sensitivity);
  const swings: SwingEvent[] = [];
  const processed: ProcessedMotionSample[] = [];
  let hasOrientation = false;
  for (const s of recording.rawSamples) {
    if (Number.isFinite(s.orientAlpha) && Number.isFinite(s.orientBeta) && Number.isFinite(s.orientGamma)) {
      hasOrientation = true;
    }
    const res = isolated.processSampleWithDiagnostics(s);
    processed.push(res.processed);
    if (res.swing) swings.push({ ...res.swing, source: 'replay' });
  }
  return { swings, processed, legacyWarning: !hasOrientation };
}

export function buildCalibrationFromPractice(
  neutral: Pick<CalibrationData, 'hand' | 'neutralGravity' | 'neutralAccelBias' | 'neutralGyroBias' | 'neutralQuat' | 'screenAngleDeg' | 'orientationMode'>,
  practiceSwings: SwingEvent[],
): CalibrationData {
  const cfg = GAME_CONFIG.swingDetection;
  if (practiceSwings.length === 0) {
    return {
      ...createDefaultCalibration(neutral.hand),
      ...neutral,
      practicePeakAccel: cfg.defaultMaxAccel * 0.72,
      practicePeakRot: cfg.defaultMaxRot * 0.72,
      practiceCount: 0,
      calibratedAt: Date.now(),
    };
  }
  const avgAccel =
    practiceSwings.reduce((acc, s) => acc + (s.peakAccel ?? cfg.minPracticePeakAccel), 0) /
    practiceSwings.length;
  const avgRot =
    practiceSwings.reduce((acc, s) => acc + (s.peakRot ?? cfg.minPracticePeakRot), 0) /
    practiceSwings.length;
  return {
    ...createDefaultCalibration(neutral.hand),
    ...neutral,
    version: GAME_CONFIG.calibration.version,
    practicePeakAccel: clamp(avgAccel, cfg.minPracticePeakAccel, cfg.defaultMaxAccel * 1.6),
    practicePeakRot: clamp(avgRot, cfg.minPracticePeakRot, cfg.defaultMaxRot * 1.8),
    practiceCount: practiceSwings.length,
    calibratedAt: Date.now(),
  };
}

export type SyntheticGestureKind =
  | 'forehand'
  | 'backhand'
  | 'dink'
  | 'drop'
  | 'lob'
  | 'smash'
  | 'left_drive'
  | 'right_drive'
  | 'straight_drive'
  | 'left_slice'
  | 'right_slice'
  | 'topspin'
  | 'stationary'
  | 'tilted_grip';

export interface SyntheticTraceOptions {
  stepMs?: number;
  jitterMs?: number;
  includeBackswing?: boolean;
  includeOrientation?: boolean;
  platform?: 'android' | 'ios';
  seed?: number;
}

export function generateSyntheticSwingTrace(
  kind: SyntheticGestureKind,
  startTimeMs = 0,
  options: SyntheticTraceOptions = {},
): MotionSample[] {
  const stepMs = options.stepMs ?? 16;
  const jitterMs = options.jitterMs ?? 0;
  const includeBackswing = options.includeBackswing ?? false;
  const platform = options.platform ?? 'android';
  const sign = GAME_CONFIG.swingDetection.platformAccelSign[platform];
  let rng = options.seed ?? 42;
  const rand = () => {
    rng = (rng * 16807) % 2147483647;
    return rng / 2147483647 - 0.5;
  };

  const totalSteps = Math.max(16, Math.round((includeBackswing ? 680 : 540) / stepMs));
  const peakT = includeBackswing ? 260 : 160;
  const backT = 110;
  const recT = peakT + 195;

  const profiles: Record<SyntheticGestureKind, { ax: number; ay: number; az: number; ra: number; rb: number; rg: number }> = {
    forehand: { ax: 14, ay: 6, az: -15, ra: 290, rb: 45, rg: 160 },
    backhand: { ax: -14, ay: 5, az: -14, ra: -280, rb: 40, rg: -150 },
    dink: { ax: 5, ay: 5, az: -8.5, ra: 110, rb: 50, rg: 75 },
    drop: { ax: 0, ay: 8, az: -8.5, ra: 40, rb: 90, rg: 25 },
    lob: { ax: 3, ay: 16, az: -10, ra: 80, rb: 310, rg: 50 },
    smash: { ax: 8, ay: -18, az: -18, ra: 180, rb: -310, rg: 120 },
    left_drive: { ax: -15, ay: 2, az: -15, ra: -140, rb: 20, rg: -90 },
    right_drive: { ax: 15, ay: 2, az: -15, ra: 140, rb: 20, rg: 90 },
    straight_drive: { ax: 0, ay: 1.5, az: -18, ra: 0, rb: 25, rg: 0 },
    left_slice: { ax: -12, ay: -11, az: -12, ra: -180, rb: -190, rg: -110 },
    right_slice: { ax: 12, ay: -11, az: -12, ra: 180, rb: -190, rg: 110 },
    topspin: { ax: 0, ay: 13, az: -17, ra: 40, rb: 240, rg: 20 },
    stationary: { ax: 0, ay: 0, az: 0, ra: 0, rb: 0, rg: 0 },
    tilted_grip: { ax: 0, ay: 0, az: 0, ra: 0, rb: 0, rg: 0 },
  };
  const profile = profiles[kind];
  const baseG = kind === 'tilted_grip' ? { x: 5.5, y: 7.4, z: 3.3 } : { x: 0, y: 9.2, z: 3.3 };

  const samples: MotionSample[] = [];
  let curT = startTimeMs;
  for (let i = 0; i < totalSteps; i++) {
    const dt = i === 0 ? 0 : Math.max(4, stepMs + (jitterMs > 0 ? rand() * 2 * jitterMs : 0));
    curT += dt;
    const relT = curT - startTimeMs;
    const back = includeBackswing ? -0.45 * Math.exp(-Math.pow((relT - backT) / 36, 2)) : 0;
    const main = Math.exp(-Math.pow((relT - peakT) / 42, 2));
    const recovery = -0.58 * Math.exp(-Math.pow((relT - recT) / 48, 2));
    const env = back + main + recovery;

    const ax = profile.ax * env;
    const ay = profile.ay * env;
    const az = profile.az * env;

    samples.push({
      t: curT,
      ax: ax * sign,
      ay: ay * sign,
      az: az * sign,
      gx: (baseG.x + ax) * sign,
      gy: (baseG.y + ay) * sign,
      gz: (baseG.z + az) * sign,
      ra: profile.ra * env,
      rb: profile.rb * env,
      rg: profile.rg * env,
      hasLinearAccel: true,
      hasGravity: true,
      hasGyro: true,
      ...(options.includeOrientation
        ? { orientAlpha: 0, orientBeta: kind === 'tilted_grip' ? 50 : 70, orientGamma: kind === 'tilted_grip' ? 35 : 0 }
        : {}),
      platform,
    });
  }
  return samples;
}
