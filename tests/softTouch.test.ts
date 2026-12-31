import {expect,it} from 'vitest';
import {SwingDetector,generateSyntheticSwingTrace} from '../src/shared/swingDetector';
import {createBallState,predictFirstLanding} from '../src/shared/physics';
import {planShot} from '../src/shared/shotPlanner';
import {GAME_CONFIG} from '../src/shared/config';
import {ballAtFrame} from '../src/screen/playback';

function push(platform:'android'|'ios',stepMs:number,force:number,width=64) {
  return generateSyntheticSwingTrace('stationary',0,{platform,stepMs,includeOrientation:true}).map(s=>{
    const pulse=force*Math.exp(-(((s.t-190)/width)**2));
    const sign=GAME_CONFIG.swingDetection.platformAccelSign[platform];
    return {...s,az:-pulse*sign,gz:s.gz-pulse*sign,ay:pulse*.15*sign,gy:s.gy+pulse*.15*sign};
  });
}
it.each(['android','ios'] as const)('lands a short %s forward push in the opposite kitchen',platform=>{
  for(const step of [8,16,25,33,50]){
    for(const mode of ['balanced','relaxed','competitive'] as const){
      const detector=new SwingDetector();
      detector.setResponseMode(mode);
      detector.setSoftTouchEnabled(true);
      const swings=detector.replayTrace(push(platform,step,2.6));
      expect(swings,mode+' '+step).toHaveLength(1);
      for(const hitter of [1,2] as const){
        const side=hitter===1?1:-1;
        for(const depth of [2.4,5.5]){
          const ball=createBallState({x:0,y:.65,z:side*depth});
          const shot=planShot({hitter,ballPos:ball.pos,swing:swings[0]!,timingOffsetMs:0});
          expect(shot.shotType).toBe(depth===2.4?'dink':'drop');
          Object.assign(ball,{active:true,vel:shot.velocity,topspin:shot.topspin,sidespin:shot.sidespin});
          const landing=predictFirstLanding(ball);
          expect(landing.found).toBe(true);
          expect(-side*landing.pos.z).toBeGreaterThan(0);
          expect(-side*landing.pos.z).toBeLessThan(GAME_CONFIG.court.kitchenDepth);
        }
      }
    }
  }
});

it('ignores slow movement before serve, noise, backward motion and one-off jolts',()=>{
  const detector=new SwingDetector();
  expect(detector.replayTrace(push('android',16,3))).toHaveLength(0);
  detector.setSoftTouchEnabled(true);
  for(const step of [8,16,33,50]){
    for(const force of [.7,-4])expect(detector.replayTrace(push('android',step,force))).toHaveLength(0);
    const samples=push('ios',step,0);
    samples[7]!.az=-4;
    expect(detector.replayTrace(samples)).toHaveLength(0);
    expect(detector.replayTrace(generateSyntheticSwingTrace('forehand',0,{stepMs:step,includeBackswing:true}))).toHaveLength(1);
  }
});

it('leaves ordinary shots unchanged across sampling rates and backswing styles',()=>{
  for(const kind of ['straight_drive','right_drive','left_drive','forehand','backhand','topspin',
    'dink','smash','lob','drop','right_slice'] as const) {
    for(const platform of ['android','ios'] as const) for(const includeBackswing of [true,false])
      for(const stepMs of [8,16,25,33,40,50]) {
        const samples=generateSyntheticSwingTrace(kind,0,{platform,includeBackswing,stepMs,jitterMs:2});
        const regular=new SwingDetector().replayTrace(samples);
        const detector=new SwingDetector();
        detector.setSoftTouchEnabled(true);
        expect(detector.replayTrace(samples)).toEqual(regular);
      }
  }
});

it('tracks physics without adding a second delay after uneven frames',()=>{
  const step=1/120;
  let t=0;
  const pos=(seconds:number)=>({x:2*seconds,y:1,z:14*seconds});
  for(const dt of [.016,.016,.027,.006,.035,.008,.017]){
    t+=dt;
    const tick=Math.floor(t/step);
    const frame=ballAtFrame(pos((tick-1)*step),pos(tick*step),t/step-tick);
    expect(frame.z).toBeCloseTo(pos(t-step).z,9);
  }
});

it.each(['ios','android'] as const)('captures a light push once at different %s sensor rates',platform=>{
  for(const step of [8,16,25,33,40,50]){
    const d=new SwingDetector();
    d.setSoftTouchEnabled(true);
    const events=d.replayTrace(push(platform,step,1.4));
    expect(events,platform+' '+step).toHaveLength(1);
    expect(events[0]!.power).toBeLessThan(.3);
    expect(d.replayTrace(push(platform,step,.85))).toHaveLength(0);
  }
});


it.each(['android','ios'] as const)('distinguishes a sustained slow %s push from hand drift',platform=>{
  for(const step of [8,16,25,33,40,50]) {
    const detector=new SwingDetector();
    detector.setSoftTouchEnabled(true);
    const trace=push(platform,step,.85,120);
    const swings=detector.replayTrace(trace);
    expect(swings,platform+' '+step).toHaveLength(1);
    expect(swings[0]!.power).toBeLessThan(.25);
    for(const depth of [2.4,5.5]){
      const ball=createBallState({x:0,y:.7,z:depth});
      const hit=planShot({hitter:1,ballPos:ball.pos,swing:swings[0]!,timingOffsetMs:0});
      expect(hit.shotType).toBe(depth===2.4?'dink':'drop');
      expect(-hit.predictedLanding.z).toBeGreaterThan(0);
      expect(-hit.predictedLanding.z).toBeLessThan(GAME_CONFIG.court.kitchenDepth);
    }
    expect(detector.replayTrace(push(platform,step,.7,120))).toHaveLength(0);
    expect(detector.replayTrace(push(platform,step,-.95,120))).toHaveLength(0);
    detector.setSoftTouchEnabled(false);
    expect(detector.replayTrace(trace)).toHaveLength(0);
  }
});

it.each(['android','ios'] as const)('carries overpowered flat %s motions long from either end',platform=>{
  for(const step of [8,16,25,33,40,50]) for(const force of [32,44]){
    const detector=new SwingDetector();
    detector.setSoftTouchEnabled(true);
    const swings=detector.replayTrace(push(platform,step,force,68));
    expect(swings).toHaveLength(1);
    for(const hitter of [1,2] as const){
      const side=hitter===1?1:-1;
      const ball=createBallState({x:0,y:.95,z:5.1*side});
      const shot=planShot({hitter,ballPos:ball.pos,swing:swings[0]!,timingOffsetMs:0});
      Object.assign(ball,{active:true,vel:shot.velocity,topspin:shot.topspin,sidespin:shot.sidespin});
      const land=predictFirstLanding(ball);
      expect(land.found).toBe(true);
      expect(land.hitNet).toBe(false);
      expect(-side*land.pos.z>GAME_CONFIG.court.halfLength,platform+' '+step+' '+force).toBe(force===44);
    }
  }
});
