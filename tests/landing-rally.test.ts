import {expect,it} from 'vitest';
import {Vector3} from 'three';
import {createRally,landing,sampleRally} from '../src/landing/rally.js';

it('keeps the ball continuous at serves, bounces, volleys and returns',()=>{
  for(const winning of [true,false]){
    const point=(t:number)=>sampleRally(new Vector3(),t,3,winning);
    for(const t of [0,landing,1,1+landing,2,3,3+landing,4]){
      expect(point(t-.00001).distanceTo(point(t+.00001))).toBeLessThan(.001);
    }
    for(const t of [.5,1.5,2.5,3.5])expect(point(t).y).toBeGreaterThan(1.36);
    expect(point(2+landing).y).toBeGreaterThan(2);
    expect(point(3+landing).y).toBeCloseTo(.25);
    expect(point(4).z).toBeCloseTo(winning?-2.52:1.2);
  }
});

it.each([30,60,144])('holds the final pose, replays and allows reversing at %i Hz',fps=>{
  const rally=createRally();
  const run=(seconds:number,p:number)=>{
    for(let i=0;i<seconds*fps;i++)rally.update(1/fps,p,false);
  };
  run(3,0);
  rally.fire();run(5,0);
  expect(rally.smash).toBe(Infinity);
  run(7,11);
  expect(rally.ended).toBe(true);
  const pose=rally.time;
  run(1,12);
  expect(rally.time).toBe(pose);
  rally.replay();run(.5,12);
  expect(rally.ended).toBe(false);
  run(6,12);
  expect(rally.time).toBe(pose);
  run(1,10.5);expect(rally.ended).toBe(false);
  run(1,8);expect(rally.winning).toBe(false);
  run(7,11);expect(rally.ended).toBe(true);
  rally.update(0,11,true);expect(rally.winning).toBe(false);
});
