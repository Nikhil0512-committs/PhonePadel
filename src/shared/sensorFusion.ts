import { GAME_CONFIG } from './config.js';
import type {
  CalibrationData,
  MotionSample,
  OrientationMode,
  PlatformKind,
  ProcessedMotionSample,
  Quat,
  SensorVector,
} from './types.js';

const DEG_TO_RAD = Math.PI / 180;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function isFiniteVec(v: SensorVector): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

export function vecMag(v: SensorVector): number {
  return Math.hypot(v.x, v.y, v.z);
}

export function vecSub(a: SensorVector, b: SensorVector): SensorVector {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function vecDot(a: SensorVector, b: SensorVector): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function vecCross(a: SensorVector, b: SensorVector): SensorVector {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function vecNormalize(v: SensorVector, fallback: SensorVector = { x: 0, y: 1, z: 0 }): SensorVector {
  const m = vecMag(v);
  if (m < 1e-5 || !Number.isFinite(m)) return { ...fallback };
  return { x: v.x / m, y: v.y / m, z: v.z / m };
}

export function quatIdentity(): Quat {
  return { w: 1, x: 0, y: 0, z: 0 };
}

export function quatNormalize(q: Quat): Quat {
  const n = Math.hypot(q.w, q.x, q.y, q.z);
  if (n < 1e-6 || !Number.isFinite(n)) return quatIdentity();
  return { w: q.w / n, x: q.x / n, y: q.y / n, z: q.z / n };
}

export function quatConjugate(q: Quat): Quat {
  return { w: q.w, x: -q.x, y: -q.y, z: -q.z };
}

export function quatMultiply(a: Quat, b: Quat): Quat {
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  };
}

export function quatFromAxisAngle(axis: SensorVector, angleRad: number): Quat {
  const u = vecNormalize(axis, { x: 0, y: 1, z: 0 });
  const half = angleRad * 0.5;
  const s = Math.sin(half);
  return quatNormalize({ w: Math.cos(half), x: u.x * s, y: u.y * s, z: u.z * s });
}

export function quatRotateVec(q: Quat, v: SensorVector): SensorVector {
  const qv: Quat = { w: 0, x: v.x, y: v.y, z: v.z };
  const res = quatMultiply(quatMultiply(q, qv), quatConjugate(q));
  return { x: res.x, y: res.y, z: res.z };
}

/**
 * Computes shortest-arc quaternion rotating unit vector `from` onto unit vector `to`.
 */
export function quatFromTwoVectors(from: SensorVector, to: SensorVector): Quat {
  const u = vecNormalize(from);
  const v = vecNormalize(to);
  const dot = clamp(vecDot(u, v), -1, 1);
  if (dot > 0.999999) return quatIdentity();
  if (dot < -0.999999) {
    const ortho = Math.abs(u.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 };
    return quatFromAxisAngle(vecCross(u, ortho), Math.PI);
  }
  const c = vecCross(u, v);
  return quatNormalize({ w: 1 + dot, x: c.x, y: c.y, z: c.z });
}

/**
 * W3C DeviceOrientation Euler angles (alpha Z, beta X, gamma Y in degrees, intrinsic Z-X'-Y'')
 * converted to quaternion mapping device frame -> world (ENU) frame.
 */
export function quatFromDeviceOrientation(alphaDeg: number, betaDeg: number, gammaDeg: number): Quat {
  const a = alphaDeg * DEG_TO_RAD;
  const b = betaDeg * DEG_TO_RAD;
  const g = gammaDeg * DEG_TO_RAD;
  const qz = quatFromAxisAngle({ x: 0, y: 0, z: 1 }, a);
  const qx = quatFromAxisAngle({ x: 1, y: 0, z: 0 }, b);
  const qy = quatFromAxisAngle({ x: 0, y: 1, z: 0 }, g);
  return quatNormalize(quatMultiply(quatMultiply(qz, qx), qy));
}

/**
 * Applies screen rotation compensation (0/90/180/270 deg) in the device XY plane
 * so portrait vs landscape grip rotates cleanly into upright user-facing frame.
 */
export function applyScreenRotation(v: SensorVector, screenAngleDeg = 0): SensorVector {
  const norm = ((Math.round(screenAngleDeg / 90) * 90) % 360 + 360) % 360;
  const nz = (n: number) => (n === 0 ? 0 : n);
  switch (norm) {
    case 90:
      return { x: nz(-v.y), y: nz(v.x), z: nz(v.z) };
    case 180:
      return { x: nz(-v.x), y: nz(-v.y), z: nz(v.z) };
    case 270:
      return { x: nz(v.y), y: nz(-v.x), z: nz(v.z) };
    default:
      return { x: nz(v.x), y: nz(v.y), z: nz(v.z) };
  }
}

/**
 * Converts a vector in the player's calibrated neutral upright device frame
 * (+X right, +Y up, +Z out of screen toward face) into player-relative court frame:
 * +X = player's right, +Y = up, +Z = forward toward opposing court.
 */
export function neutralDeviceToPlayer(v: SensorVector): SensorVector {
  return { x: v.x, y: v.y, z: -v.z };
}

/**
 * Normalizes raw sensor signs between iOS Safari and Android Chrome.
 * MUST be called EXACTLY ONCE per raw sample inside SensorProcessor.
 */
export function normalizeRawSample(sample: MotionSample): MotionSample {
  const platform: PlatformKind = sample.platform ?? 'android';
  const sign = GAME_CONFIG.swingDetection.platformAccelSign[platform];
  return {
    ...sample,
    ax: sample.ax * sign,
    ay: sample.ay * sign,
    az: sample.az * sign,
    gx: sample.gx * sign,
    gy: sample.gy * sign,
    gz: sample.gz * sign,
  };
}

/**
 * Validates that a raw sample contains finite, physically plausible values.
 */
export function isValidMotionSample(sample: MotionSample): boolean {
  const cfg = GAME_CONFIG.sensorValidation;
  if (!Number.isFinite(sample.t)) return false;
  if (!isFiniteVec({ x: sample.ax, y: sample.ay, z: sample.az })) return false;
  if (!isFiniteVec({ x: sample.gx, y: sample.gy, z: sample.gz })) return false;
  if (!isFiniteVec({ x: sample.ra, y: sample.rb, z: sample.rg })) return false;

  const aMag = Math.hypot(sample.ax, sample.ay, sample.az);
  const gMag = Math.hypot(sample.gx, sample.gy, sample.gz);
  const rMag = Math.hypot(sample.ra, sample.rb, sample.rg);
  if (aMag > cfg.maxAccelMps2) return false;
  if (gMag > cfg.maxGravityMps2) return false;
  if (rMag > cfg.maxGyroDegPerSec) return false;
  return true;
}

export interface SensorAvailability {
  hasLinearAccel: boolean;
  hasGravity: boolean;
  hasGyro: boolean;
  hasOrientation: boolean;
  frozen: boolean;
  stuckZeroLinearAccel: boolean;
  sampleRateHz: number;
  orientationMode: OrientationMode;
}

/**
 * Orientation-aware sensor processor handling:
 * - Single-pass platform sign normalization
 * - Missing/frozen/invalid sensor detection
 * - Quaternion orientation tracking (DeviceOrientation when present, else gyro + gravity tilt fusion)
 * - Orientation-aware dynamic gravity compensation (NEVER subtracting stale neutral gravity!)
 * - Time-constant smoothing independent of sampling frequency (15 Hz - 120 Hz)
 * - Player-relative coordinate transform (+X right, +Y up, +Z forward toward opposing court)
 */
export class SensorProcessor {
  private neutralQuat: Quat = quatIdentity();
  private neutralGravityDevice: SensorVector = { x: 0, y: 9.2, z: 3.3 };
  private neutralAccelBias: SensorVector = { x: 0, y: 0, z: 0 };
  private neutralGyroBias: SensorVector = { x: 0, y: 0, z: 0 };
  private screenAngleDeg = 0;

  private orientationQuat: Quat = quatIdentity();
  private gravityEstDevice: SensorVector = { x: 0, y: 9.2, z: 3.3 };
  private initialized = false;
  private lastT = -Infinity;
  private avgDtSec = 1 / 60;

  private prevRawSig = '';
  private repeatedRawCount = 0;
  private seenNonZeroLinear = false;
  private seenGravity = false;
  private seenGyro = false;
  private seenOrientation = false;
  private needsHeading = true;
  private refreshYaw = false;

  // Only on restoring a phone session. Gravity defines tilt, but the player
  // may now face a different direction relative to the device compass.
  anchorSessionHeading() {
    this.refreshYaw = !this.needsHeading;
  }
  private previousGyro?: SensorVector;
  private quietSeconds=0;
  private readonly trim={x:0,y:0,z:0};
  private stuckZeroLinear = false;

  constructor(calibration?: CalibrationData) {
    if (calibration) this.applyCalibration(calibration);
  }

  applyCalibration(cal: CalibrationData): void {
    this.trim.x=this.trim.y=this.trim.z=this.quietSeconds=0;
    this.refreshYaw = false;
    this.needsHeading = cal.orientationMode !== 'full' || !cal.neutralQuat;
    this.neutralGravityDevice = { ...cal.neutralGravity };
    this.neutralAccelBias = { ...cal.neutralAccelBias };
    this.neutralGyroBias = cal.neutralGyroBias ? { ...cal.neutralGyroBias } : { x: 0, y: 0, z: 0 };
    this.screenAngleDeg = cal.screenAngleDeg ?? 0;
    this.neutralQuat = cal.neutralQuat
      ? quatNormalize(cal.neutralQuat)
      : quatFromTwoVectors(this.neutralGravityDevice, { x: 0, y: 1, z: 0 });
    this.orientationQuat = { ...this.neutralQuat };
    this.gravityEstDevice = { ...this.neutralGravityDevice };
    this.initialized = true;
  }

  setNeutralFrame(neutralQuat: Quat, neutralGravity: SensorVector, accelBias: SensorVector, gyroBias: SensorVector, screenAngleDeg = 0): void {
    this.trim.x=this.trim.y=this.trim.z=this.quietSeconds=0;
    this.refreshYaw = false;
    this.needsHeading = false;
    this.neutralQuat = quatNormalize(neutralQuat);
    this.neutralGravityDevice = { ...neutralGravity };
    this.neutralAccelBias = { ...accelBias };
    this.neutralGyroBias = { ...gyroBias };
    this.screenAngleDeg = screenAngleDeg;
    this.orientationQuat = { ...this.neutralQuat };
    this.gravityEstDevice = { ...neutralGravity };
    this.initialized = true;
  }

  reset(): void {
    this.lastT = -Infinity;
    this.previousGyro = undefined;
    this.quietSeconds=0;
    this.trim.x=this.trim.y=this.trim.z=0;
    this.orientationQuat = { ...this.neutralQuat };
    this.gravityEstDevice = { ...this.neutralGravityDevice };
    this.repeatedRawCount = 0;
    this.prevRawSig = '';
  }

  getAvailability(): SensorAvailability {
    const mode: OrientationMode = this.seenOrientation
      ? 'full'
      : this.seenGyro
        ? 'degraded_gyro'
        : 'degraded_gravity';
    return {
      hasLinearAccel: !this.stuckZeroLinear,
      hasGravity: this.seenGravity,
      hasGyro: this.seenGyro,
      hasOrientation: this.seenOrientation,
      frozen: this.repeatedRawCount >= GAME_CONFIG.sensorValidation.frozenSampleCount,
      stuckZeroLinearAccel: this.stuckZeroLinear,
      sampleRateHz: this.avgDtSec > 1e-4 ? Math.round(1 / this.avgDtSec) : 0,
      orientationMode: mode,
    };
  }

  getNeutralQuat(): Quat {
    return { ...this.neutralQuat };
  }

  getOrientationQuat(): Quat {
    return { ...this.orientationQuat };
  }

  process(raw: MotionSample): ProcessedMotionSample {
    const vCfg = GAME_CONFIG.sensorValidation;
    const fCfg = GAME_CONFIG.sensorFusion;

    const valid = isValidMotionSample(raw);
    const s = normalizeRawSample(raw);
    const screenAngle = raw.screenAngleDeg ?? this.screenAngleDeg;

    // Detect frozen identical stream
    const sig = `${s.ax.toFixed(3)},${s.ay.toFixed(3)},${s.az.toFixed(3)},${s.gx.toFixed(2)},${s.gy.toFixed(2)},${s.gz.toFixed(2)},${s.ra.toFixed(1)},${s.rb.toFixed(1)},${s.rg.toFixed(1)}`;
    if (sig === this.prevRawSig) {
      this.repeatedRawCount += 1;
    } else {
      this.repeatedRawCount = 0;
      this.prevRawSig = sig;
    }

    // Track sensor availability without treating missing as legit zero
    const rawLinMag = Math.hypot(s.ax, s.ay, s.az);
    const rawGravMag = Math.hypot(s.gx, s.gy, s.gz);
    const rawGyroMag = Math.hypot(s.ra, s.rb, s.rg);
    const hasOrient =
      Number.isFinite(raw.orientAlpha) &&
      Number.isFinite(raw.orientBeta) &&
      Number.isFinite(raw.orientGamma);
    const explicitLinearPresent = raw.hasLinearAccel !== false;
    const explicitGravPresent = raw.hasGravity !== false && rawGravMag > 0.5;
    const explicitGyroPresent = raw.hasGyro !== false;

    if (explicitLinearPresent && rawLinMag > vCfg.stuckZeroAccelMag) this.seenNonZeroLinear = true;
    if (explicitGravPresent) this.seenGravity = true;
    if (explicitGyroPresent && rawGyroMag > 0.1) this.seenGyro = true;
    if (hasOrient) this.seenOrientation = true;

    // Detect stuck-zero linear acceleration only when gravity visibly deviates from resting 9.81 m/s^2
    if (!this.seenNonZeroLinear && explicitGravPresent && Math.abs(rawGravMag - 9.81) > vCfg.stuckZeroGravityDelta) {
      this.stuckZeroLinear = true;
    }

    // Timestep computation with gap protection (backgrounding, reconnects, tab switches)
    let dtSec = this.avgDtSec;
    if (Number.isFinite(this.lastT)) {
      const rawDt = (s.t - this.lastT) / 1000;
      if (rawDt < -0.5 || rawDt > vCfg.maxDtSec) {
        // Sensor gap or clock jump: keep orientation smooth, zero dt delta so no artificial spike!
        dtSec = 0;
        if (explicitGravPresent) {
          this.gravityEstDevice = { x: s.gx, y: s.gy, z: s.gz };
        }
      } else {
        dtSec = clamp(rawDt, vCfg.minDtSec, vCfg.maxDtSec);
        this.avgDtSec = this.avgDtSec * 0.85 + dtSec * 0.15;
      }
    } else {
      dtSec = 0;
      if (explicitGravPresent && !this.initialized) {
        this.gravityEstDevice = { x: s.gx, y: s.gy, z: s.gz };
        this.neutralGravityDevice = { x: s.gx, y: s.gy, z: s.gz };
        this.neutralQuat = quatFromTwoVectors(this.gravityEstDevice, { x: 0, y: 1, z: 0 });
        this.orientationQuat = { ...this.neutralQuat };
        this.initialized = true;
      }
    }
    this.lastT = s.t;

    const gravRawDevice: SensorVector = explicitGravPresent
      ? { x: s.gx, y: s.gy, z: s.gz }
      : { ...this.gravityEstDevice };

    const gyroDevice: SensorVector = explicitGyroPresent
      ? {
          x: s.rb - this.neutralGyroBias.x, // beta -> X
          y: s.rg - this.neutralGyroBias.y, // gamma -> Y
          z: s.ra - this.neutralGyroBias.z, // alpha -> Z
        }
      : { x: 0, y: 0, z: 0 };

    // Subtract only a small, session-local residual. Never rotate the saved
    // neutral frame to match a backswing or sustained aiming gesture.
    if(explicitGyroPresent) {
      gyroDevice.x-=this.trim.x;
      gyroDevice.y-=this.trim.y;
      gyroDevice.z-=this.trim.z;
    }

    // 1. Update live orientation quaternion (device -> world-up frame)
    let orientationMode: OrientationMode;
    if (hasOrient) {
      orientationMode = 'full';
      this.orientationQuat = quatFromDeviceOrientation(
        raw.orientAlpha!,
        raw.orientBeta!,
        raw.orientGamma!,
      );
      // DeviceOrientation is in an Earth frame, while the default calibration
      // is tilt-only. Anchor the first heading instead of rotating aim by compass yaw.
      if (this.needsHeading) {
        this.neutralQuat = { ...this.orientationQuat };
        this.needsHeading = false;
      } else if (this.refreshYaw) {
        // Keep only twist about world Z, leaving the calibrated tilt intact.
        const delta=quatMultiply(this.orientationQuat,quatConjugate(this.neutralQuat));
        if(Math.hypot(delta.w,delta.z)>.5) {
          const yaw=quatNormalize({w:delta.w,x:0,y:0,z:delta.z});
          this.neutralQuat=quatNormalize(quatMultiply(yaw,this.neutralQuat));
          this.refreshYaw=false;
        }
      }
    } else if (explicitGyroPresent && dtSec > 0) {
      orientationMode = 'degraded_gyro';
      // Integrate angular velocity: q_dot = 0.5 * q * omega_dev
      const omegaRad: SensorVector = {
        x: (gyroDevice.x + (this.previousGyro?.x ?? gyroDevice.x)) * 0.5 * DEG_TO_RAD,
        y: (gyroDevice.y + (this.previousGyro?.y ?? gyroDevice.y)) * 0.5 * DEG_TO_RAD,
        z: (gyroDevice.z + (this.previousGyro?.z ?? gyroDevice.z)) * 0.5 * DEG_TO_RAD,
      };
      const angle = vecMag(omegaRad) * dtSec;
      if (angle > 1e-6) {
        const dq = quatFromAxisAngle(omegaRad, angle);
        this.orientationQuat = quatNormalize(quatMultiply(this.orientationQuat, dq));
      }
      // Complementary tilt correction pulls estimated gravity back toward measured gravity
      if (explicitGravPresent) {
        const expectedUpWorld = { x: 0, y: 1, z: 0 };
        const measUpWorld = quatRotateVec(this.orientationQuat, vecNormalize(gravRawDevice));
        const isCalm =
          rawGyroMag < fCfg.calmGyroDegPerSec &&
          Math.abs(rawGravMag - 9.81) < fCfg.calmAccelMps2;
        const gain = isCalm ? fCfg.accelTiltCorrectionRate : fCfg.accelTiltCorrectionRate * 0.12;
        const corrAlpha = 1 - Math.exp(-gain * dtSec);
        const tiltErrAxis = vecCross(measUpWorld, expectedUpWorld);
        const tiltErrMag = vecMag(tiltErrAxis);
        if (tiltErrMag > 1e-5) {
          const qCorr = quatFromAxisAngle(tiltErrAxis, Math.asin(clamp(tiltErrMag, 0, 1)) * corrAlpha);
          this.orientationQuat = quatNormalize(quatMultiply(qCorr, this.orientationQuat));
        }
      }
    } else {
      orientationMode = 'degraded_gravity';
      if (explicitGravPresent) {
        this.orientationQuat = quatFromTwoVectors(this.gravityEstDevice, { x: 0, y: 1, z: 0 });
      }
    }

    this.previousGyro = gyroDevice;

    // 2. Orientation-aware dynamic gravity estimation (NEVER subtract stale neutralGravity!)
    const useLinearSensor = explicitLinearPresent && !this.stuckZeroLinear;
    let linearDevice: SensorVector;

    if (useLinearSensor) {
      linearDevice = {
        x: s.ax - this.neutralAccelBias.x,
        y: s.ay - this.neutralAccelBias.y,
        z: s.az - this.neutralAccelBias.z,
      };
      // Pure gravity measurement when linear accel is available: g_pure = accelWithG - linearAccel
      if (explicitGravPresent) {
        const pureG = vecSub(gravRawDevice, { x: s.ax, y: s.ay, z: s.az });
        const pureGMag = vecMag(pureG);
        if (pureGMag > 5.0 && pureGMag < 15.5) {
          const isCalm = rawLinMag < fCfg.calmAccelMps2 && rawGyroMag < fCfg.calmGyroDegPerSec;
          const tau = isCalm ? fCfg.gravityTauIdleSec : fCfg.gravityTauSwingSec;
          const alpha = dtSec > 0 ? 1 - Math.exp(-dtSec / tau) : 0.25;
          this.gravityEstDevice = {
            x: this.gravityEstDevice.x + (pureG.x - this.gravityEstDevice.x) * alpha,
            y: this.gravityEstDevice.y + (pureG.y - this.gravityEstDevice.y) * alpha,
            z: this.gravityEstDevice.z + (pureG.z - this.gravityEstDevice.z) * alpha,
          };
        }
      } else {
        // Derive gravity from tracked orientation quaternion
        const worldUpGravity = hasOrient ? { x: 0, y: 0, z: 9.81 } : { x: 0, y: 9.81, z: 0 };
        this.gravityEstDevice = quatRotateVec(quatConjugate(this.orientationQuat), worldUpGravity);
      }
    } else if (explicitGravPresent) {
      // Orientation-aware fallback: linearAccel = accelerationIncludingGravity - estimatedCurrentGravity
      const worldUpGravity = hasOrient
        ? { x: 0, y: 0, z: 9.81 } // W3C DeviceOrientation ENU frame uses +Z as world up
        : { x: 0, y: 9.81, z: 0 }; // Internal tilt-only frame uses +Y as world up
      const orientGravity = quatRotateVec(quatConjugate(this.orientationQuat), worldUpGravity);
      const refGravity = hasOrient || (explicitGyroPresent && rawGyroMag > 0.5)
        ? orientGravity
        : this.gravityEstDevice;
      linearDevice = vecSub(gravRawDevice, refGravity);
      const isCalm = rawGyroMag < fCfg.calmGyroDegPerSec && Math.abs(rawGravMag - 9.81) < fCfg.calmAccelMps2;
      const tau = isCalm ? fCfg.gravityTauIdleSec : fCfg.gravityTauSwingSec;
      const alpha = dtSec > 0 ? 1 - Math.exp(-dtSec / tau) : 0.2;
      this.gravityEstDevice = {
        x: this.gravityEstDevice.x + (gravRawDevice.x - this.gravityEstDevice.x) * alpha,
        y: this.gravityEstDevice.y + (gravRawDevice.y - this.gravityEstDevice.y) * alpha,
        z: this.gravityEstDevice.z + (gravRawDevice.z - this.gravityEstDevice.z) * alpha,
      };
    } else {
      linearDevice = { x: 0, y: 0, z: 0 };
    }

    const quiet=valid && explicitGyroPresent && useLinearSensor && !this.stuckZeroLinear &&
      vecMag(linearDevice)<.32 && vecMag(gyroDevice)<1.5 && dtSec>0 && dtSec<.08;
    this.quietSeconds=quiet ? this.quietSeconds+dtSec : 0;
    if(this.quietSeconds>1.2) {
      const rate=1-Math.exp(-dtSec/5);
      for(const axis of ['x','y','z'] as const)
        this.trim[axis]=Math.max(-.65,Math.min(.65,this.trim[axis]+rate*gyroDevice[axis]));
    }

    // 3. Transform device-local vectors into calibrated player-relative frame:
    //    q_rel maps current device frame -> calibrated neutral frame (preserving relative heading when full orient/gyro exists!)
    const qRel = quatNormalize(quatMultiply(quatConjugate(this.neutralQuat), this.orientationQuat));
    const toPlayerFrame = (vDev: SensorVector): SensorVector => {
      const neutralDev = quatRotateVec(qRel, vDev);
      const oriented = applyScreenRotation(neutralDev, screenAngle);
      return neutralDeviceToPlayer(oriented);
    };

    const linearPlayer = toPlayerFrame(linearDevice);
    const gravityPlayer = toPlayerFrame(this.gravityEstDevice);
    const gyroPlayer = toPlayerFrame(gyroDevice);

    let confidence = 1.0;
    if (!valid) confidence = 0;
    else if (this.repeatedRawCount >= vCfg.frozenSampleCount) confidence = 0;
    else if (orientationMode === 'degraded_gravity') confidence = 0.68;
    else if (orientationMode === 'degraded_gyro') confidence = 0.82;
    if (!useLinearSensor && !explicitGravPresent) confidence *= 0.2;
    else if (this.stuckZeroLinear) confidence *= 0.85;

    return {
      t: s.t,
      dtSec,
      valid: valid && this.repeatedRawCount < vCfg.frozenSampleCount,
      confidence,
      orientationMode,
      linearDevice,
      gravityDevice: { ...this.gravityEstDevice },
      gyroDevice,
      linearPlayer,
      gravityPlayer,
      gyroPlayer,
      // q and -q encode the same orientation. Use the shortest rotation.
      wrist: applyScreenRotation(qRel.w<0 ? {x:-qRel.x,y:-qRel.y,z:-qRel.z} : qRel,screenAngle),
      orientationQuat: { ...this.orientationQuat },
      screenAngleDeg: screenAngle,
      raw,
    };
  }
}
