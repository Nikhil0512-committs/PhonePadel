import { expect, it } from 'vitest';
import { touchStroke } from '../src/controller/touchStroke';
import { classifyShotType } from '../src/shared/shotPlanner';
import type { SwingEvent } from '../src/shared/types';

it.each([
  ['drive',0,50,6,.8,false],
  ['dink',24,200,2.8,.6,false],
  ['drop',24,200,6,.7,false],
  ['volley',0,50,3,1,true],
  ['slice',-50,100,5,.9,false],
  ['topspin',54,70,5,.9,false],
  ['lob',128,230,6,.85,false],
  ['bandeja',-50,100,4,1.6,true],
  ['smash',-90,84,4,1.6,true],
] as const)('recognizes %s from a gesture without a preset',(name,rise,ms,depth,height,volley)=>{
  const swing:SwingEvent={seq:1,time:1,...touchStroke(0,rise,ms),shotHint:'auto',source:'touch'};
  expect(classifyShotType(swing,height,depth,false,volley)).toBe(name);
});

it('keeps aim independent of power, clamps edges and ignores tap jitter',()=>{
  expect(touchStroke(.08,5,70)).toEqual(touchStroke());
  expect(touchStroke(-1.3,45,100).aimX).toBe(-1);
  expect(touchStroke(1.2,-22,80).aimX).toBe(1);
  expect(touchStroke(1,45,100).power).toBe(touchStroke(0,45,100).power);
});
