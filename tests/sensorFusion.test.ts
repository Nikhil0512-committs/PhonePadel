import { describe, expect, it } from 'vitest';
import {
  SensorProcessor,
  applyScreenRotation,
  isValidMotionSample,
  quatConjugate,
  quatFromDeviceOrientation,
  quatRotateVec,
} from '../src/shared/sensorFusion.js';
import { createDefaultCalibration } from '../src/shared/swingDetector.js';
import type { MotionSample } from '../src/shared/types.js';

describe('sensorFusion', () => {
  it('keeps stationary Android and iOS phones near zero player-relative acceleration', () => {
    const cal = createDefaultCalibration('right');
    const pAnd = new SensorProcessor(cal);
    const pIos = new SensorProcessor(cal);

    for (let i = 0; i < 20; i++) {
      const rAnd = pAnd.process({
        t: i * 16,
        ax: 0,
        ay: 0,
        az: 0,
        gx: 0,
        gy: 9.2,
        gz: 3.3,
        ra: 0,
        rb: 0,
        rg: 0,
        hasLinearAccel: true,
        hasGravity: true,
        hasGyro: true,
        platform: 'android',
      });
      const rIos = pIos.process({
        t: i * 16,
        ax: 0,
        ay: 0,
        az: 0,
        gx: 0,
        gy: -9.2,
        gz: -3.3,
        ra: 0,
        rb: 0,
        rg: 0,
        hasLinearAccel: true,
        hasGravity: true,
        hasGyro: true,
        platform: 'ios',
      });
      expect(Math.hypot(rAnd.linearPlayer.x, rAnd.linearPlayer.y, rAnd.linearPlayer.z)).toBeLessThan(0.05);
      expect(Math.hypot(rIos.linearPlayer.x, rIos.linearPlayer.y, rIos.linearPlayer.z)).toBeLessThan(0.05);
    }
  });

  it('prevents false ~2g spikes when stationary phone rotates with missing linear acceleration', () => {
    const qNeutral = quatFromDeviceOrientation(0, 90, 0);
    const cal = createDefaultCalibration('right');
    cal.neutralQuat = qNeutral;
    cal.neutralGravity = quatRotateVec(quatConjugate(qNeutral), { x: 0, y: 0, z: 9.81 });
    const proc = new SensorProcessor(cal);

    // Rotate phone consistently (alpha=45, beta=60, gamma=25) -> rotate gravity into device frame via q*!
    const qTilt = quatFromDeviceOrientation(45, 60, 25);
    const gravTilt = quatRotateVec(quatConjugate(qTilt), { x: 0, y: 0, z: 9.81 });

    for (let i = 0; i < 20; i++) {
      const sample: MotionSample = {
        t: i * 16,
        ax: 0,
        ay: 0,
        az: 0,
        gx: gravTilt.x,
        gy: gravTilt.y,
        gz: gravTilt.z,
        ra: 0,
        rb: 0,
        rg: 0,
        hasLinearAccel: false,
        hasGravity: true,
        hasGyro: false,
        orientAlpha: 45,
        orientBeta: 60,
        orientGamma: 25,
      };
      const out = proc.process(sample);
      expect(out.orientationMode).toBe('full');
      expect(Math.hypot(out.linearPlayer.x, out.linearPlayer.y, out.linearPlayer.z)).toBeLessThan(0.2);
    }
  });

  it('rejects non-finite and implausible sensor readings and resets cleanly on timestamp gaps', () => {
    expect(
      isValidMotionSample({ t: 0, ax: NaN, ay: 0, az: 0, gx: 0, gy: 9.8, gz: 0, ra: 0, rb: 0, rg: 0 }),
    ).toBe(false);
    expect(
      isValidMotionSample({ t: 0, ax: 999, ay: 0, az: 0, gx: 0, gy: 9.8, gz: 0, ra: 0, rb: 0, rg: 0 }),
    ).toBe(false);

    const proc = new SensorProcessor(createDefaultCalibration('right'));
    proc.process({ t: 0, ax: 0, ay: 0, az: 0, gx: 0, gy: 9.2, gz: 3.3, ra: 0, rb: 0, rg: 0 });
    // Simulate 2-second tab background gap -> dtSec clamped to 0 so no spike!
    const afterGap = proc.process({ t: 2000, ax: 1, ay: 0, az: 0, gx: 1, gy: 9.2, gz: 3.3, ra: 50, rb: 0, rg: 0 });
    expect(afterGap.dtSec).toBe(0);
  });

  it('rotates vectors cleanly for landscape screen orientations and reports degraded modes', () => {
    expect(applyScreenRotation({ x: 1, y: 0, z: 0 }, 90)).toEqual({ x: 0, y: 1, z: 0 });
    expect(applyScreenRotation({ x: 1, y: 0, z: 0 }, 180)).toEqual({ x: -1, y: 0, z: 0 });
    expect(applyScreenRotation({ x: 1, y: 0, z: 0 }, 270)).toEqual({ x: 0, y: -1, z: 0 });

    const proc = new SensorProcessor(createDefaultCalibration('right'));
    const gravOnly = proc.process({
      t: 0,
      ax: 0,
      ay: 0,
      az: 0,
      gx: 0,
      gy: 9.2,
      gz: 3.3,
      ra: 0,
      rb: 0,
      rg: 0,
      hasLinearAccel: false,
      hasGravity: true,
      hasGyro: false,
    });
    expect(gravOnly.orientationMode).toBe('degraded_gravity');
    expect(gravOnly.confidence).toBeLessThan(0.7);
  });
});
