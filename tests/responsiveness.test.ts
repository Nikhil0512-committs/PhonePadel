import {GripMonitor} from '../src/controller/paddleView';
import {motionTime} from '../src/controller/motionClock';
import {afterEach,expect,it,vi} from 'vitest';
import {SwingDetector,generateSyntheticSwingTrace} from '../src/shared/swingDetector';
import {CourtScene} from '../src/screen/courtScene';

afterEach(()=>vi.unstubAllGlobals());

it.each(['relaxed','balanced','competitive'] as const)('keeps %s strokes consistent across sensor rates',mode=>{
  const powers:number[]=[];
  for(const platform of ['ios','android'] as const) {
    for(const stepMs of [8,12,16,20,25,33]){
      const detector=new SwingDetector();
      detector.setResponseMode(mode);
      const options={stepMs,jitterMs:3,platform};
      const jolt=generateSyntheticSwingTrace('stationary',0,options);
      Object.assign(jolt[8]!,{ax:17,az:-20,ra:180});
      expect(detector.replayTrace(jolt)).toHaveLength(0);
      for(const seed of [1,2,3,4,5,6,7,8]) {
        const shots=detector.replayTrace(generateSyntheticSwingTrace('straight_drive',0,{...options,seed}));
        expect(shots).toHaveLength(1);
        expect(Math.abs(shots[0]!.aimX!)).toBeLessThan(.1);
        powers.push(shots[0]!.power);
      }
    }
  }
  const mean=powers.reduce((a,b)=>a+b)/powers.length;
  const variance=powers.reduce((a,b)=>a+(b-mean)**2,0)/powers.length;
  expect(Math.sqrt(variance)).toBeLessThan(.012);
});

it('keeps direction and strike time while varying confirmation and effort assistance',()=>{
  const trace=generateSyntheticSwingTrace('right_drive',0,{stepMs:8});
  const [relaxed,balanced,competitive]=(['relaxed','balanced','competitive'] as const).map(mode=>{
    const detector=new SwingDetector();
    detector.setResponseMode(mode);
    const shots=detector.replayTrace(trace);
    expect(shots).toHaveLength(1);
    expect(shots[0]!.aimX!).toBeGreaterThan(.7);
    return shots[0]!;
  });
  expect(relaxed!.power).toBeGreaterThan(balanced!.power);
  expect(balanced!.strikeTime).toBe(competitive!.strikeTime);
  expect(competitive!.emitTime!).toBeLessThanOrEqual(balanced!.emitTime!);
  expect(balanced!.emitTime!).toBeLessThanOrEqual(relaxed!.emitTime!);
});

it('reduces effects under sustained load and waits for a break to resize',()=>{
  vi.stubGlobal('document',{hidden:false});
  const scene=Object.assign(Object.create(CourtScene.prototype),{
    sampleSeconds:0,sampleFrames:0,smoothWindows:0,slowFrames:0,
    effectLevel:0,renderScale:1,resizeRenderer:vi.fn()
  });
  for(let i=0;i<35;i++)scene.trackFrameTime(1/30,true,true);
  expect(scene.effectLevel).toBe(3);
  expect(scene.resizeRenderer).not.toHaveBeenCalled();
  scene.trackFrameTime(1/60,true,false);
  expect(scene.renderScale).toBeCloseTo(.9);
  expect(scene.resizeRenderer).toHaveBeenCalledOnce();
  for(let i=0;i<420;i++)scene.trackFrameTime(1/60,true,false);
  expect(scene.effectLevel).toBe(0);
  expect(scene.renderScale).toBeCloseTo(1);
});

it('preserves queued event spacing, normalizes epoch times and discards stale input',()=>{
  const origin=1700000000000;
  expect([925,941,957].map(t=>motionTime(t,1000,origin))).toEqual([925,941,957]);
  expect(motionTime(origin+950,1000,origin)).toBe(950);
  expect(motionTime(500,1000,origin)).toBeNull();
  expect(motionTime(0,1000,origin)).toBe(1000);
});

it('preserves follow-through protection across a sensor interruption',()=>{
  const detector=new SwingDetector();
  const trace=generateSyntheticSwingTrace('right_drive',0,{stepMs:16});
  const strike=trace.find(sample=>detector.processSample(sample));
  expect(strike).toBeDefined();
  const recovery=detector.getDiagnostics().phase;
  expect(detector.processSample({...strike!,t:strike!.t+175})).toBeNull();
  expect(detector.getDiagnostics().phase).toBe(recovery);
});

it('adapts to missed refreshes on fast panels without penalizing steady 60 Hz',()=>{
  vi.stubGlobal('document',{hidden:false});
  for(const highRate of [true,false]){
    const scene=Object.assign(Object.create(CourtScene.prototype),{
      quality:'Auto',sampleSeconds:0,sampleFrames:0,smoothWindows:0,slowFrames:0,
      fastFrames:0,lateFrames:0,effectLevel:0,renderScale:1,resizeRenderer:vi.fn()
    });
    for(let i=0;i<145;i++)scene.trackFrameTime(highRate?(i%10===0?2:1)/144:1/60,true,true);
    expect(scene.resizeRenderer).not.toHaveBeenCalled();
    scene.trackFrameTime(1/60,true,false);
    expect(scene.renderScale).toBeCloseTo(highRate?.85:1);
  }
});

it('warns only for sustained, stationary grip drift and resets on motion or gaps',()=>{
  const grip=new GripMonitor(),neutral={x:0,y:9.8,z:0},tilted={x:9.8,y:0,z:0};
  for(let t=0;t<=3000;t+=50)expect(grip.update(t,neutral,tilted,false)).toBe(false);
  for(let t=3050;t<=5200;t+=50)expect(grip.update(t,neutral,tilted,true)).toBe(false);
  expect(grip.update(5300,neutral,tilted,true)).toBe(true);
  expect(grip.update(5350,neutral,neutral,true)).toBe(false);
  expect(grip.update(5400,neutral,tilted,true)).toBe(false);
  expect(grip.update(8400,neutral,tilted,true)).toBe(false);
});

it('keeps a fast display target during a sustained drop and defers resizing until a break',()=>{
  vi.stubGlobal('document',{hidden:false});
  const scene=Object.assign(Object.create(CourtScene.prototype),{
    quality:'Auto',sampleSeconds:0,sampleFrames:0,smoothWindows:0,slowFrames:0,
    fastFrames:0,lateFrames:0,effectLevel:0,renderScale:1,resizeRenderer:vi.fn()
  });
  for(let i=0;i<148;i++)scene.trackFrameTime(1/144,true,true);
  for(let i=0;i<75;i++)scene.trackFrameTime(1/72,true,true);
  expect(scene.effectLevel).toBe(2);
  expect(scene.resizeRenderer).not.toHaveBeenCalled();
  scene.trackFrameTime(1/72,true,false);
  expect(scene.renderScale).toBeCloseTo(.85);
});
