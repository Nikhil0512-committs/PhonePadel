import { expect, it } from 'vitest';
import { SwingDetector, generateSyntheticSwingTrace, createDefaultCalibration } from '../src/shared/swingDetector.js';
import { classifyShotType, planShot } from '../src/shared/shotPlanner.js';
import { predictFirstLanding, createBallState } from '../src/shared/physics.js';

it.each([8,16,25,40,50])('matches measured gestures to shot types at %i ms intervals',stepMs=>{
  for (const includeOrientation of [true,false]) {
    for (const kind of ['left_drive','right_drive','straight_drive','right_slice','dink','drop','lob','topspin','smash'] as const) {
      const det = new SwingDetector(createDefaultCalibration('right'));
      const trace = generateSyntheticSwingTrace(kind,0,{stepMs,includeOrientation});
      const events = det.replayTrace(trace);
      expect(events, kind).toHaveLength(1);
      const shot = classifyShotType(events[0]!, kind==='smash'?1.8:0.85, kind==='dink'?2:5);
      expect(shot,kind).toBe(kind.endsWith('drive')?'drive':kind==='right_slice'?'slice':kind);
    }
  }
});

it.each([0,90,180,270])('keeps left and right landing direction at compass heading %i',heading=>{
  for (const kind of ['left_drive','right_drive'] as const) {
    const trace = generateSyntheticSwingTrace(kind,0,{ includeOrientation:true,includeBackswing:true })
      .map(s=>({...s,orientAlpha:heading}));
    const detector = new SwingDetector(createDefaultCalibration('right'));
    const swing = detector.replayTrace(trace)[0]!;
    expect(swing.emitTime! - swing.strikeTime!).toBeLessThanOrEqual(48);
    for (const hitter of [1,2] as const) {
      const ball = createBallState({x:0,y:1,z:hitter===1?5:-5});
      const shot = planShot({hitter,ballPos:ball.pos,swing,timingOffsetMs:0});
      Object.assign(ball,{active:true,vel:shot.velocity,topspin:shot.topspin,sidespin:shot.sidespin});
      const landing = predictFirstLanding(ball);
      const expected = (kind==='left_drive'?-1:1)*(hitter===1?1:-1);
      expect(landing.pos.x * expected).toBeGreaterThan(0.5);
    }
  }
});

it('does not force every clear lateral stroke to center on phones without a gyro',()=>{
  for (const direction of [-1,1]) {
    const trace = generateSyntheticSwingTrace(direction===1?'right_drive':'left_drive')
      .map(s=>({...s,hasGyro:false,ra:0,rb:0,rg:0}));
    const swing = new SwingDetector(createDefaultCalibration('right')).replayTrace(trace)[0]!;
    expect(swing.aimX! * direction).toBeGreaterThan(0.3);
  }
});
