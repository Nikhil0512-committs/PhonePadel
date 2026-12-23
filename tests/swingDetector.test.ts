import { quatFromDeviceOrientation } from '../src/shared/sensorFusion.js';
import { describe, expect, it } from 'vitest';
import {
  SwingDetector,
  buildCalibrationFromPractice,
  computeNeutralCalibration,
  createDefaultCalibration,
  generateSyntheticSwingTrace,
} from '../src/shared/swingDetector.js';
import type { MotionSample } from '../src/shared/types.js';

describe('swing detector', () => {
  it('detects 0 false hits during idle jitter and walking', () => {
    const detector = new SwingDetector(createDefaultCalibration('right'));
    const idle: MotionSample[] = [];
    for (let i = 0; i < 400; i++) {
      idle.push({
        t: i * 16,
        ax: Math.sin(i * 0.4) * 1.8,
        ay: Math.cos(i * 0.3) * 2.2,
        az: Math.sin(i * 0.2) * 1.5,
        gx: 0.2,
        gy: 9.2 + Math.sin(i * 0.1) * 0.4,
        gz: 3.3,
        ra: Math.sin(i * 0.5) * 45,
        rb: Math.cos(i * 0.4) * 35,
        rg: Math.sin(i * 0.3) * 30,
        platform: 'android',
      });
    }
    expect(detector.replayTrace(idle)).toHaveLength(0);
  });

  it('registers forehand/backhand once each without double-counting recovery', () => {
    const detector = new SwingDetector(createDefaultCalibration('right'));
    const fh = detector.replayTrace(generateSyntheticSwingTrace('forehand', 0));
    expect(fh).toHaveLength(1);
    expect(fh[0]?.side).toBe('forehand');

    const bh = detector.replayTrace(generateSyntheticSwingTrace('backhand', 1000));
    expect(bh).toHaveLength(1);
    expect(bh[0]?.side).toBe('backhand');

    // Left-handed mirrors forehand/backhand side detection
    const leftDet = new SwingDetector(createDefaultCalibration('left'));
    const leftFh = leftDet.replayTrace(generateSyntheticSwingTrace('forehand', 0));
    expect(leftFh).toHaveLength(1);
    expect(leftFh[0]?.side).toBe('backhand');
  });

  it('distinguishes lob upward lift and smash downward lift', () => {
    const detector = new SwingDetector(createDefaultCalibration('right'));
    const lob = detector.replayTrace(generateSyntheticSwingTrace('lob', 0));
    const smash = detector.replayTrace(generateSyntheticSwingTrace('smash', 1000));

    expect(lob).toHaveLength(1);
    expect(smash).toHaveLength(1);
    expect(lob[0]!.lift).toBeGreaterThan(0.35);
    expect(smash[0]!.lift).toBeLessThan(-0.3);
  });

  it('registers at least 18 of 20 real-cadence swings once each', () => {
    const detector = new SwingDetector(createDefaultCalibration('right'));
    const fullTrace: MotionSample[] = [];
    const kinds: ('forehand' | 'backhand' | 'lob' | 'smash')[] = [
      'forehand',
      'backhand',
      'lob',
      'smash',
    ];
    for (let i = 0; i < 20; i++) {
      const trace = generateSyntheticSwingTrace(kinds[i % kinds.length]!, i * 950);
      fullTrace.push(...trace);
    }

    const detected = detector.replayTrace(fullTrace);
    expect(detected.length).toBeGreaterThanOrEqual(18);
    expect(detected.length).toBeLessThanOrEqual(20);
  });

  it('handles iOS sign inversion and scales power from practice calibration', () => {
    const androidTrace = generateSyntheticSwingTrace('forehand', 0);
    const iosTrace = androidTrace.map((s) => ({
      ...s,
      ax: -s.ax,
      ay: -s.ay,
      az: -s.az,
      gx: -s.gx,
      gy: -s.gy,
      gz: -s.gz,
      platform: 'ios' as const,
    }));

    const d1 = new SwingDetector(createDefaultCalibration('right'));
    const d2 = new SwingDetector(createDefaultCalibration('right'));
    const rAndroid = d1.replayTrace(androidTrace);
    const rIos = d2.replayTrace(iosTrace);

    expect(rAndroid).toHaveLength(1);
    expect(rIos).toHaveLength(1);
    expect(rIos[0]!.power).toBeCloseTo(rAndroid[0]!.power, 2);
    expect(rIos[0]!.lift).toBeCloseTo(rAndroid[0]!.lift, 2);

    // Practice calibration scaling
    const neutral = computeNeutralCalibration(androidTrace.slice(0, 5), 'right');
    const practice = [rAndroid[0]!, rAndroid[0]!, rAndroid[0]!];
    const cal = buildCalibrationFromPractice(neutral, practice);
    expect(cal.practiceCount).toBe(3);

    const calibratedDet = new SwingDetector(cal);
    const scaled = calibratedDet.replayTrace(androidTrace);
    expect(scaled).toHaveLength(1);
    expect(scaled[0]!.power).toBeGreaterThan(0.45);
    expect(scaled[0]!.power).toBeLessThan(0.85);
  });

  it('keeps power monotonic (slow < medium < fast) and prevents linear accel from skewing faceAngle/lift', () => {
    const makeSpeedTrace = (scale: number): MotionSample[] => {
      const out: MotionSample[] = [];
      for (let i = 0; i < 34; i++) {
        const env = Math.exp(-Math.pow((i - 10) / 2.6, 2));
        const ax = 0;
        const ay = 3 * scale * env;
        const az = -18 * scale * env; // pure forward accel must NOT trigger left/right pull or smash lift!
        out.push({
          t: i * 16,
          ax,
          ay,
          az,
          gx: ax,
          gy: 9.2 + ay,
          gz: 3.3 + az,
          ra: 0,
          rb: 220 * scale * env,
          rg: 0,
          platform: 'android',
        });
      }
      return out;
    };

    // Even after gentle calibration, slow swing stays low-power and fast swing stays strong!
    const gentleCal = buildCalibrationFromPractice(
      { hand: 'right', neutralGravity: { x: 0, y: 9.2, z: 3.3 }, neutralAccelBias: { x: 0, y: 0, z: 0 } },
      [{ seq: 1, time: 0, power: 0.3, side: 'forehand', faceAngle: 0, lift: 0, peakAccel: 11, peakRot: 170 }],
    );
    const det = new SwingDetector(gentleCal);
    const slow = det.replayTrace(makeSpeedTrace(0.85))[0]!;
    const med = det.replayTrace(makeSpeedTrace(1.2))[0]!;
    const fast = det.replayTrace(makeSpeedTrace(1.8))[0]!;

    expect(slow.power).toBeLessThan(med.power);
    expect(med.power).toBeLessThan(fast.power);
    expect(slow.power).toBeLessThan(0.55);
    expect(fast.power).toBeGreaterThan(0.8);

    // Pure linear accel on X/Z must NOT corrupt faceAngle or lift!
    expect(Math.abs(fast.faceAngle)).toBeLessThan(0.1);
    expect(fast.lift).toBeGreaterThan(-0.2);
  });

  it('detects forehand/backhand reliably using upright portrait grip (3D yaw projection)', () => {
    const portraitCal = createDefaultCalibration('right');
    portraitCal.neutralGravity = { x: 0, y: 9.8, z: 0 };
    const det = new SwingDetector(portraitCal);
    const makeYawTrace = (rgPeak: number): MotionSample[] =>
      Array.from({ length: 30 }, (_, i) => {
        const env = Math.exp(-Math.pow((i - 10) / 2.6, 2));
        return {
          t: i * 16,
          ax: 14 * env,
          ay: 0,
          az: -10 * env,
          gx: 14 * env,
          gy: 9.8,
          gz: -10 * env,
          ra: 0,
          rb: 0,
          rg: rgPeak * env,
          platform: 'android',
        };
      });

    expect(det.replayTrace(makeYawTrace(320))[0]?.side).toBe('forehand');
    expect(det.replayTrace(makeYawTrace(-320))[0]?.side).toBe('backhand');
  });

  it('supports light sensitivity preset for gentle dinks without idle false hits', () => {
    const dinkTrace: MotionSample[] = Array.from({ length: 30 }, (_, i) => {
      const env = Math.exp(-Math.pow((i - 10) / 2.6, 2));
      return {
        t: i * 16,
        ax: 5.5 * env,
        ay: 2.0 * env,
        az: -4.2 * env, // mag ~7.2 m/s^2
        gx: 5.5 * env,
        gy: 9.2 + 2.0 * env,
        gz: 3.3 - 4.2 * env,
        ra: 85 * env,
        rb: 35 * env,
        rg: 65 * env, // mag ~112 deg/s
        platform: 'android',
      };
    });

    const lightDet = new SwingDetector(createDefaultCalibration('right'));
    lightDet.setSensitivityMultiplier(0.72);
    expect(lightDet.replayTrace(dinkTrace)).toHaveLength(1);

    const idle: MotionSample[] = Array.from({ length: 200 }, (_, i) => ({
      t: i * 16,
      ax: Math.sin(i * 0.4) * 1.4,
      ay: Math.cos(i * 0.3) * 1.5,
      az: Math.sin(i * 0.2) * 1.0,
      gx: 0.2,
      gy: 9.2,
      gz: 3.3,
      ra: Math.sin(i * 0.5) * 35,
      rb: Math.cos(i * 0.4) * 28,
      rg: Math.sin(i * 0.3) * 24,
      platform: 'android',
    }));
    expect(lightDet.replayTrace(idle)).toHaveLength(0);
  });

  it('derives positive/negative lift from vertical hand motion even without wrist pitch rotation', () => {
    const det = new SwingDetector(createDefaultCalibration('right'));
    const makeVertTrace = (ayPeak: number): MotionSample[] =>
      Array.from({ length: 30 }, (_, i) => {
        const env = Math.exp(-Math.pow((i - 10) / 2.6, 2));
        return {
          t: i * 16,
          ax: 6 * env,
          ay: ayPeak * env,
          az: -6 * env,
          gx: 6 * env,
          gy: 9.2 + ayPeak * env,
          gz: 3.3 - 6 * env,
          ra: 120 * env,
          rb: 0, // locked wrist — pure upward/downward arm sweep!
          rg: 130 * env,
          platform: 'android',
        };
      });

    const up = det.replayTrace(makeVertTrace(16))[0]!;
    const down = det.replayTrace(makeVertTrace(-18))[0]!;
    expect(up.lift).toBeGreaterThan(0.25);
    expect(down.lift).toBeLessThan(-0.3);
  });

  it('steers faceAngle clearly right when slicing right and left when slicing left', () => {
    const det = new SwingDetector(createDefaultCalibration('right'));
    const makeSlice = (dirSign: 1 | -1): MotionSample[] =>
      Array.from({ length: 30 }, (_, i) => {
        const env = Math.exp(-Math.pow((i - 10) / 2.6, 2));
        return {
          t: i * 16,
          ax: dirSign * 14 * env,
          ay: -5 * env,
          az: -10 * env,
          gx: dirSign * 14 * env,
          gy: 9.2 - 5 * env,
          gz: 3.3 - 10 * env,
          ra: dirSign * 80 * env,
          rb: -95 * env,
          rg: dirSign * 220 * env,
          platform: 'android',
        };
      });

    const rightSlice = det.replayTrace(makeSlice(1))[0]!;
    const leftSlice = det.replayTrace(makeSlice(-1))[0]!;
    expect(rightSlice.faceAngle).toBeGreaterThan(0.45);
    expect(leftSlice.faceAngle).toBeLessThan(-0.45);
  });

  it('stays directionally consistent across 15, 20, 30, 60, 100, and 120 Hz and jittered intervals', () => {
    const rates = [15, 20, 30, 60, 100, 120];
    for (const hz of rates) {
      const det = new SwingDetector(createDefaultCalibration('right'));
      const left = det.replayTrace(
        generateSyntheticSwingTrace('left_drive', 0, {
          stepMs: 1000 / hz,
          jitterMs: hz >= 30 ? 2 : 1,
          includeBackswing: true,
        }),
      );
      const right = det.replayTrace(
        generateSyntheticSwingTrace('right_drive', 2000, {
          stepMs: 1000 / hz,
          jitterMs: hz >= 30 ? 2 : 1,
          includeBackswing: true,
        }),
      );
      expect(left.length).toBe(1);
      expect(right.length).toBe(1);
      expect(left[0]!.aimX ?? left[0]!.faceAngle).toBeLessThan(-0.2);
      expect(right[0]!.aimX ?? right[0]!.faceAngle).toBeGreaterThan(0.2);
    }
  });

  it('rejects stationary/tilted phones, validates directional calibration, and isolates replay state', async () => {
    const { buildDirectionalCalibration, replayRecording, validateNeutralSamples } = await import(
      '../src/shared/swingDetector.js'
    );
    const det = new SwingDetector(createDefaultCalibration('right'));
    expect(det.replayTrace(generateSyntheticSwingTrace('stationary', 0))).toHaveLength(0);
    expect(det.replayTrace(generateSyntheticSwingTrace('tilted_grip', 0, { includeOrientation: true }))).toHaveLength(0);

    // Directional calibration rejects non-stationary neutral hold & indistinguishable L/R
    const movingSamples = generateSyntheticSwingTrace('right_drive', 0);
    expect(validateNeutralSamples(movingSamples, 'right').ok).toBe(false);

    const neutralCheck = validateNeutralSamples(generateSyntheticSwingTrace('stationary', 0), 'right');
    expect(neutralCheck.ok).toBe(true);
    const badCal = buildDirectionalCalibration({
      neutral: neutralCheck.neutral!,
      leftSwings: [{ seq: 1, time: 0, power: 0.6, side: 'backhand', aimX: 0.2, faceAngle: 0.2, lift: 0 }],
      rightSwings: [{ seq: 2, time: 0, power: 0.6, side: 'forehand', aimX: 0.3, faceAngle: 0.3, lift: 0 }],
      upSwings: [],
      downSwings: [],
    });
    expect(badCal.ok).toBe(false);

    const goodCal = buildDirectionalCalibration({
      neutral: neutralCheck.neutral!,
      leftSwings: [{ seq: 1, time: 0, power: 0.6, side: 'backhand', aimX: -0.65, faceAngle: -0.65, lift: 0 }],
      rightSwings: [{ seq: 2, time: 0, power: 0.6, side: 'forehand', aimX: 0.65, faceAngle: 0.65, lift: 0 }],
      upSwings: [{ seq: 3, time: 0, power: 0.5, side: 'forehand', aimX: 0, faceAngle: 0, lift: 0.55 }],
      downSwings: [{ seq: 4, time: 0, power: 0.5, side: 'forehand', aimX: 0, faceAngle: 0, lift: -0.45 }],
    });
    expect(goodCal.ok).toBe(true);
    expect(goodCal.calibration?.version).toBe(3);

    // Isolated replay must NOT mutate live detector phase or calibration!
    const livePhaseBefore = det.getPhase();
    const rec = replayRecording({
      version: 1,
      configVersion: '3.0.0',
      deviceInfo: {
        platform: 'android',
        userAgent: 'test',
        screenAngleDeg: 0,
        hasLinearAccel: true,
        hasGravity: true,
        hasGyro: true,
        hasOrientation: false,
        sampleRateHz: 60,
        orientationMode: 'degraded_gyro',
      },
      calibration: goodCal.calibration!,
      expectedGesture: 'left_slice',
      sensitivity: 1.0,
      rawSamples: generateSyntheticSwingTrace('left_slice', 5000),
      processedSamples: [],
      detectedSwings: [],
      plannedShots: [],
      actualLandings: [],
    });
    expect(rec.swings.length).toBe(1);
    expect(rec.legacyWarning).toBe(true);
    expect(det.getPhase()).toBe(livePhaseBefore);
  });
});

describe('motion between rallies',()=>{
  it.each([8,16,33,50])('rejects an isolated phone jolt at %i ms sampling', stepMs=>{
    const trace=generateSyntheticSwingTrace('stationary',0,{stepMs,includeOrientation:true});
    Object.assign(trace[Math.floor(trace.length/2)]!,{ax:17,az:-20,ra:180});
    expect(new SwingDetector().replayTrace(trace)).toHaveLength(0);
  });

  it('does not repeat a shot during a prolonged follow-through',()=>{
    const trace=generateSyntheticSwingTrace('straight_drive',0,{includeOrientation:true});
    const sustained=trace.map(s=>s.t<200?s:{...s,ax:0,ay:0,az:-10,rb:90});
    const tail=sustained.slice(-1)[0]!;
    for(let i=1;i<=48;i++) sustained.push({...tail,t:tail.t+i*16});
    expect(new SwingDetector().replayTrace(sustained)).toHaveLength(1);
  });

  it.each([0,95,180,270])('preserves directions after facing %i degrees on a new session',alpha=>{
    for(const kind of ['left_drive','straight_drive','right_drive'] as const) {
      const cal=createDefaultCalibration('right');
      cal.orientationMode='full';
      cal.neutralQuat=quatFromDeviceOrientation(0,70,0);
      const saved={...cal.neutralQuat};
      const detector=new SwingDetector(cal);
      detector.beginMotionSession();
      const trace=generateSyntheticSwingTrace(kind,0,{includeOrientation:true,includeBackswing:true})
        .map(s=>({...s,orientAlpha:alpha}));
      const shots=trace.map(s=>detector.processSample(s)).filter(Boolean);
      expect(shots).toHaveLength(1);
      const x=shots[0]!.aimX!;
      if(kind==='straight_drive') expect(Math.abs(x)).toBeLessThan(.1);
      else expect(x*(kind==='left_drive'?-1:1)).toBeGreaterThan(.65);
      expect(cal.neutralQuat).toEqual(saved);
    }
  });
});
