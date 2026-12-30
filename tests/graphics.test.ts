import { correctionDecay } from '../src/screen/playback';
import * as THREE from 'three';
import { CourtScene } from '../src/screen/courtScene';
import { expect, it } from 'vitest';
import { graphicsOptions, quality, renderRatio } from '../src/screen/finish';

it('renders QHD on common desktop displays regardless of display scaling',()=>{
  for (const [w,h,dpr] of [[2560,1440,1],[1920,1080,1],[1280,720,2],[3840,2160,1]] as const) {
    const ratio=renderRatio('2K',w,h,dpr);
    expect([Math.floor(w*ratio),Math.floor(h*ratio)]).toEqual([2560,1440]);
  }
});

it('respects saved modes and limits GPU work on wide and small screens',()=>{
  for(const mode of graphicsOptions) expect(quality(mode)).toBe(mode);
  expect(quality('unknown')).toBe('Auto');
  expect(renderRatio('2K',390,844,3)).toBe(2);
  expect(renderRatio('2K',5120,1440,1)**2*5120*1440).toBeCloseTo(2560*1440);
  expect(renderRatio('Performance',2560,1440,1)).toBeLessThan(.66);
  expect(renderRatio('Low',1280,720,1)).toBe(1);
});

it('aligns the blade to contact in shoulder space without moving the ball or detaching the paddle',()=>{
  const parent=new THREE.Group(),armPivot=new THREE.Group(),paddleGroup=new THREE.Group();
  parent.rotation.y=Math.PI;
  parent.position.set(1,1.4,4);
  parent.add(armPivot);
  armPivot.add(paddleGroup);
  paddleGroup.position.set(0,-.65,.2);
  const contact={x:1.28,y:1.18,z:3.66};
  const scene=Object.assign(Object.create(CourtScene.prototype),{
    blade:new THREE.Vector3(),goal:new THREE.Vector3(),identity:new THREE.Quaternion(),
  });
  const error=()=>paddleGroup.localToWorld(new THREE.Vector3(0,.225,0)).distanceTo(new THREE.Vector3().copy(contact));
  const before=error();
  scene.alignContact({armPivot,paddleGroup,contact,isGlb:true},1/144);
  expect(error()).toBeLessThan(before*.25);
  expect(contact).toEqual({x:1.28,y:1.18,z:3.66});
  expect(paddleGroup.position.toArray()).toEqual([0,-.65,.2]);
});

it('defaults to a native 1080p budget while keeping QHD selectable',()=>{
  expect(renderRatio('Auto',1920,1080,1)).toBe(1);
  expect(renderRatio('Auto',2560,1440,1)).toBe(.75);
  expect(renderRatio('2K',1920,1080,1)).toBeGreaterThan(1);
});

it('does not let a delayed correction cancel a slow return',()=>{
  for(const hz of [30,60,120,144]){
    const error=.42,speed=2.5;
    const remaining=error*correctionDecay(1/hz,error,speed,.015);
    expect(remaining).toBeLessThan(error);
    expect(speed/hz-(error-remaining)).toBeGreaterThan(.65*speed/hz);
  }
});
