import {expect,it} from 'vitest';
import {PaddlePreview,readPose,WristTracker} from '../src/shared/paddlePose';
import {SensorProcessor} from '../src/shared/sensorFusion';
import {SwingDetector,generateSyntheticSwingTrace} from '../src/shared/swingDetector';
import {RelayComparison} from '../src/shared/peerLink';
import {courtGrain,quality,shadowFalloff} from '../src/screen/finish';

it('sends bounded wrist hints and rejects repeats, stale packets and invalid angles',()=>{
  const wrist=new WristTracker(),processor=new SensorProcessor();
  const samples=generateSyntheticSwingTrace('right_drive',0,{includeOrientation:true,stepMs:8});
  let last=0,at=-Infinity,peak=0;
  for(const s of samples){
    const packet=wrist.sample(processor.process(s));
    if(!packet) continue;
    expect(s.t-at).toBeGreaterThanOrEqual(30);
    at=s.t;
    const pose=readPose(packet,last)!;
    expect(pose.seq).toBeGreaterThan(last);
    last=pose.seq;
    peak=Math.max(peak,pose.push);
    expect(readPose(packet,last)).toBeUndefined();
  }
  expect(peak).toBeGreaterThan(.1);
  for(const s of ['w:1,0,0,1','w:99,101,0,0','w:99,NaN,0,0','w:99,0,1,-200','w:100,0,1,2,3'])
    expect(readPose(s,last)).toBeUndefined();
});

it('returns to neutral on lost motion and gives impact exclusive control',()=>{
  const p=new PaddlePreview();
  const pose={tilt:.45,push:.91,sweep:-.8};
  p.receive(pose,0);
  p.advance(.016,16,false);
  expect(p.sweep).toBeLessThan(-.3);
  for(let i=1;i<=26;i++)p.advance(.016,16*i,false);
  expect(p.push).toBeLessThan(.01);
  p.receive(pose,500);
  p.advance(.016,516,true);
  p.advance(.016,532,false);
  expect(p.push).toBe(0);
});

it('needs a sustained end-to-end win and drops stale or untrusted relay samples',()=>{
  const route=new RelayComparison();
  expect(route.probe(400,35)).toBeUndefined();
  for(let i=1;i<=3;i++){
    const t=i*2000, stamp=route.probe(t,130)!;
    route.reply(stamp-1,t+1,130);
    expect(route.faster(t+2,130)).toBe(false);
    route.reply(stamp,t+68,130);
    expect(route.faster(t+80,130)).toBe(i===3);
  }
  expect(route.faster(6200,50)).toBe(false);
  expect(route.faster(9400,130)).toBe(false);
});

it('reuses a mipmapped court finish and feathers the ball shadow',()=>{
  expect(courtGrain()).toBe(courtGrain());
  expect(courtGrain().generateMipmaps).toBe(true);
  const pixels=shadowFalloff().image.data as Uint8Array;
  expect(pixels[3]).toBe(0);
  expect(pixels[(32*64+32)*4+3]).toBe(255);
  expect(quality('invalid')).toBe('Auto');
});

it('recognizes a sustained small push only during active play on a quiet device',()=>{
  for(const stepMs of [8,16,25]){
    const tr=generateSyntheticSwingTrace('stationary',0,{platform:'android',stepMs,includeOrientation:true}).map(s=>{
      const w=1.45*Math.exp(-(((s.t-190)/72)**2));
      return {...s,az:s.az-w,gz:s.gz-w,ay:s.ay+w*.15,gy:s.gy+w*.15};
    });
    const detector=new SwingDetector();
    expect(new SwingDetector().replayTrace(tr)).toHaveLength(0);
    detector.setSoftTouchEnabled(true);
    const shots=detector.replayTrace(tr);
    expect(shots).toHaveLength(1);
    expect(shots[0]!.power).toBeLessThan(.2);
  }
});

it('damps small wrist noise but follows a committed move within a frame',()=>{
  const proportion=(amount:number)=>{
    const preview=new PaddlePreview();
    preview.receive({tilt:amount,push:0,sweep:0},0);
    preview.advance(1/144,7,false);
    return preview.tilt/amount;
  };
  expect(proportion(.02)).toBeLessThan(.2);
  expect(proportion(.75)).toBeGreaterThan(.4);
});
