import {expect,it} from 'vitest';
import {SwingDetector,generateSyntheticSwingTrace} from '../src/shared/swingDetector';
import {createBallState,predictFirstLanding} from '../src/shared/physics';
import {planShot} from '../src/shared/shotPlanner';
import {GAME_CONFIG} from '../src/shared/config';
import {BallPresentation} from '../src/screen/playback';

function push(platform:'android'|'ios',stepMs:number,force:number) {
  return generateSyntheticSwingTrace('stationary',0,{platform,stepMs,includeOrientation:true}).map(s=>{
    const pulse=force*Math.exp(-(((s.t-190)/64)**2));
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

it('smooths irregular presentation intervals without delaying steady motion or contact',()=>{
  const view=new BallPresentation();
  let t=0;
  const advance=(dt:number,contact=false)=>view.sample({x:0,y:1,z:(t+=dt)*10},dt,contact).z;
  for(let i=0;i<8;i++) expect(advance(.016)).toBeCloseTo(t*10);
  const z=t*10;
  const late=advance(.027);
  expect(late-z).toBeLessThan(.23);
  expect(advance(.006)).toBeCloseTo(t*10);
  expect(advance(.031,true)).toBeCloseTo(t*10);
  expect(view.sample({x:0,y:1,z:-3},.016).z).toBe(-3);
});
