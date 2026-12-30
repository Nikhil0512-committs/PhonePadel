import { describe, expect, it } from 'vitest';
import { computeCpuReturn } from '../src/shared/ai.js';
import { GAME_CONFIG } from '../src/shared/config.js';
import { createBallState, predictFirstLanding } from '../src/shared/physics.js';
import {
  classifyShotType,
  evaluateTiming,
  getEffectiveTimingWindowMs,
  planShot,
} from '../src/shared/shotPlanner.js';
import type { SwingEvent } from '../src/shared/types.js';

function makeSwing(overrides: Partial<SwingEvent> = {}): SwingEvent {
  return {
    seq: 1,
    time: 0,
    power: 0.6,
    side: 'forehand',
    faceAngle: 0,
    lift: 0.1,
    ...overrides,
  };
}

describe('shot planner & AI', () => {
  it('widens ±180 ms timing window safely for network delay', () => {
    expect(getEffectiveTimingWindowMs(0)).toBe(180);
    expect(getEffectiveTimingWindowMs(80)).toBe(220);
    expect(getEffectiveTimingWindowMs(500)).toBe(180 + GAME_CONFIG.hitting.maxRttCompensationMs);

    expect(evaluateTiming(0, 0).label).toBe('PERFECT');
    expect(evaluateTiming(-120, 0).label).toBe('EARLY');
    expect(evaluateTiming(120, 0).label).toBe('LATE');
    expect(evaluateTiming(220, 0).valid).toBe(false);
    expect(evaluateTiming(210, 80).valid).toBe(true); // rescued by RTT compensation
  });

  it('classifies all 10 shots (dink, drop, drive, topspin, slice, volley, lob, bandeja, smash, serve)', () => {
    expect(classifyShotType(makeSwing({ power: 0.3, lift: 0.1 }), 0.7, 2.5)).toBe('dink');
    expect(classifyShotType(makeSwing({ power: 0.34, lift: 0.15 }), 0.85, 5.5)).toBe('drop');
    expect(classifyShotType(makeSwing({ power: 0.65, lift: 0.05 }), 0.9, 5.0)).toBe('drive');
    expect(classifyShotType(makeSwing({ power: 0.7, lift: 0.3 }), 0.9, 5.0)).toBe('topspin');
    expect(classifyShotType(makeSwing({ power: 0.55, lift: -0.22 }), 0.9, 5.0)).toBe('slice');
    expect(classifyShotType(makeSwing({ power: 0.6, lift: 0.05 }), 1.0, 2.8, false, true)).toBe('volley');
    expect(classifyShotType(makeSwing({ power: 0.6, lift: 0.6 }), 0.9, 4.0)).toBe('lob');
    expect(classifyShotType(makeSwing({ power: 0.6, lift: -0.32 }), 1.45, 3.0)).toBe('bandeja');
    expect(classifyShotType(makeSwing({ power: 0.85, lift: -0.5 }), 1.6, 3.0)).toBe('smash');
    expect(classifyShotType(makeSwing({ power: 0.5, lift: 0.1 }), 0.9, 7.0, true)).toBe('serve');
    // Explicit shotHint overrides auto classification (even on lower ball heights)
    expect(classifyShotType(makeSwing({ power: 0.65, lift: 0.05, shotHint: 'slice' }), 0.9, 5.0)).toBe('slice');
    expect(classifyShotType(makeSwing({ power: 0.55, lift: 0.05, shotHint: 'topspin' }), 0.9, 5.0)).toBe('topspin');
    expect(classifyShotType(makeSwing({ power: 0.85, lift: -0.4, shotHint: 'smash' }), 0.8, 4.5)).toBe('smash');
    expect(classifyShotType(makeSwing({ power: 0.6, lift: -0.2, shotHint: 'bandeja' }), 0.8, 4.0)).toBe('bandeja');
  });

  it('gives topspin positive spin, slice/bandeja negative underspin, and drop lands in kitchen', () => {
    const ballPos = { x: 0.8, y: 0.9, z: 5.8 };
    const top = planShot({ hitter: 1, ballPos, swing: makeSwing({ power: 0.7, shotHint: 'topspin' }), timingOffsetMs: 0 });
    const slice = planShot({ hitter: 1, ballPos, swing: makeSwing({ power: 0.6, shotHint: 'slice' }), timingOffsetMs: 0 });
    const bandeja = planShot({ hitter: 1, ballPos: { x: 0.8, y: 1.5, z: 3.5 }, swing: makeSwing({ power: 0.6, shotHint: 'bandeja' }), timingOffsetMs: 0 });
    const drop = planShot({ hitter: 1, ballPos, swing: makeSwing({ power: 0.34, shotHint: 'drop' }), timingOffsetMs: 0 });

    expect(top.topspin).toBeGreaterThan(3);
    expect(slice.topspin).toBeLessThan(-1.5);
    expect(bandeja.topspin).toBeLessThan(-2);
    expect(Math.abs(drop.target.z)).toBeLessThanOrEqual(GAME_CONFIG.court.kitchenDepth);
  });

  it('maps slow swings shorter and fast swings deeper, keeping both in bounds', () => {
    const ballPos = { x: 0.5, y: 0.9, z: 6.1 };
    const slow = planShot({
      hitter: 1,
      ballPos,
      swing: makeSwing({ power: 0.18, lift: 0.05 }),
      timingOffsetMs: 0,
    });
    const med = planShot({
      hitter: 1,
      ballPos,
      swing: makeSwing({ power: 0.55, lift: 0.05 }),
      timingOffsetMs: 0,
    });
    const fast = planShot({
      hitter: 1,
      ballPos,
      swing: makeSwing({ power: 0.9, lift: 0.05 }),
      timingOffsetMs: 0,
    });

    expect(Math.abs(slow.target.z)).toBeLessThan(Math.abs(med.target.z));
    expect(Math.abs(med.target.z)).toBeLessThan(Math.abs(fast.target.z));
    expect(Math.abs(slow.target.z)).toBeLessThanOrEqual(GAME_CONFIG.court.halfLength);
    expect(Math.abs(fast.target.z)).toBeLessThanOrEqual(GAME_CONFIG.court.halfLength);
    expect(Math.abs(slow.velocity.z)).toBeLessThan(Math.abs(fast.velocity.z));
  });

  it('keeps horizontal aim deterministic regardless of early/late timing (no timing-induced reversal)', () => {
    const ballPos = { x: 1.8, y: 0.9, z: 5.5 };
    const early = planShot({
      hitter: 1,
      ballPos,
      swing: makeSwing({ power: 0.55, aimX: 0, faceAngle: 0 }),
      timingOffsetMs: -120,
    });
    const late = planShot({
      hitter: 1,
      ballPos,
      swing: makeSwing({ power: 0.55, aimX: 0, faceAngle: 0 }),
      timingOffsetMs: 120,
    });
    expect(early.target.x).toBeCloseTo(0, 4);
    expect(late.target.x).toBeCloseTo(0, 4);

    // Exact spec bug reproduction: early timing + left ballPos must NEVER flip negative aimX to positive!
    const specCase = planShot({
      hitter: 1,
      ballPos: { x: -1, y: 0.8, z: 4 },
      swing: makeSwing({ power: 0.65, faceAngle: -0.15, aimX: -0.15, lift: -0.3 }),
      timingOffsetMs: -175,
    });
    expect(specCase.target.x).toBeLessThan(0);
    expect(specCase.intendedTargetX).toBeLessThan(0);
  });

  it('replaces aim with aimOverrideX, mirrors P1/P2 world coordinates, and decouples spin from aim/side', () => {
    const p1Right = planShot({
      hitter: 1,
      ballPos: { x: 0, y: 0.95, z: 5.5 },
      swing: makeSwing({ aimX: -0.8, faceAngle: -0.8, side: 'backhand', spinIntent: 0 }),
      aimOverrideX: 0.7, // REPLACES -0.8, never sums!
      timingOffsetMs: 0,
    });
    expect(p1Right.target.x).toBeGreaterThan(1.4);
    expect(p1Right.sidespin).toBeCloseTo(0, 5); // straight spinIntent = zero sidespin!

    // P2 faces +Z, so P2's right (aimX = +0.7) maps to world -X!
    const p2Right = planShot({
      hitter: 2,
      ballPos: { x: 0, y: 0.95, z: -5.5 },
      swing: makeSwing({ aimX: 0.7, faceAngle: 0.7, spinIntent: 0.5, shotHint: 'slice' }),
      timingOffsetMs: 0,
    });
    expect(p2Right.target.x).toBeCloseTo(-p1Right.target.x, 3);
    expect(p2Right.sidespin).toBeLessThan(0); // P2's right curve = world -X!

    // Aggressive topspin is NOT swallowed by lob; downward slice near net is NOT swallowed by volley or dink!
    expect(classifyShotType(makeSwing({ power: 0.78, lift: 0.5 }), 0.95, 5.0)).toBe('topspin');
    expect(classifyShotType(makeSwing({ power: 0.52, lift: 0.68 }), 0.95, 5.0)).toBe('lob');
    expect(classifyShotType(makeSwing({ power: 0.58, lift: -0.24 }), 1.0, 2.5, false, true)).toBe('slice');
    expect(classifyShotType(makeSwing({ power: 0.3, lift: -0.24 }), 0.75, 2.5)).toBe('slice');
  });

  it('converges ballistic landing within 0.15 m and unifies wall rally shot planning', async () => {
    const { planWallShot } = await import('../src/shared/shotPlanner.js');
    const ballPos = { x: 0.3, y: 0.95, z: 5.5 };
    const shot = planShot({
      hitter: 1,
      ballPos,
      swing: makeSwing({ power: 0.62, aimX: -0.45, faceAngle: -0.45, lift: 0.08 }),
      timingOffsetMs: 0,
    });
    expect(shot.converged).toBe(true);
    expect(shot.landingErrorM).toBeLessThanOrEqual(0.15);
    expect(shot.hitNet).toBe(false);

    const wallSlice = planWallShot({
      ballPos: { x: 0, y: 0.95, z: 5.4 },
      swing: makeSwing({ power: 0.58, aimX: -0.6, faceAngle: -0.6, lift: -0.24, spinIntent: 0, shotHint: 'auto' }),
      timingOffsetMs: 0,
    });
    expect(wallSlice.shotType).toBe('slice');
    expect(wallSlice.target.x).toBeLessThan(-1.0);
    expect(wallSlice.topspin).toBeLessThan(0); // motion-detected slice keeps backspin in Wall Rally!
    expect(wallSlice.sidespin).toBeCloseTo(0, 5);
    expect(wallSlice.converged).toBe(true);
  });

  it('keeps serves inside diagonal legal service box for left/right aim', () => {
    const rightSrv = planShot({
      hitter: 1,
      ballPos: { x: 1.5, y: 0.92, z: 6.7 },
      swing: makeSwing({ power: 0.55, aimX: 0.9, faceAngle: 0.9 }),
      timingOffsetMs: 0,
      isServe: true,
      serveSide: 'right',
    });
    const leftSrv = planShot({
      hitter: 1,
      ballPos: { x: 1.5, y: 0.92, z: 6.7 },
      swing: makeSwing({ power: 0.55, aimX: -0.9, faceAngle: -0.9 }),
      timingOffsetMs: 0,
      isServe: true,
      serveSide: 'right',
    });
    // From P1 right service side, diagonal target is P2's right box (world -X: [-halfWidth, 0])
    expect(rightSrv.target.x).toBeLessThan(0);
    expect(leftSrv.target.x).toBeLessThan(0);
    expect(leftSrv.target.x).toBeLessThan(rightSrv.target.x);
  });

  it('keeps dink shots short inside the opponent kitchen', () => {
    const shot = planShot({
      hitter: 1,
      ballPos: { x: 0.5, y: 0.8, z: 2.8 },
      swing: makeSwing({ power: 0.3, lift: 0.12 }),
      timingOffsetMs: 0,
    });
    expect(shot.shotType).toBe('dink');
    expect(Math.abs(shot.target.z)).toBeLessThanOrEqual(GAME_CONFIG.court.kitchenDepth);
  });

  it('varies CPU difficulty parameters and produces valid returns', () => {
    expect(GAME_CONFIG.ai.easy.moveSpeedMps).toBeLessThan(GAME_CONFIG.ai.hard.moveSpeedMps);
    expect(GAME_CONFIG.ai.easy.mistakeChance).toBeGreaterThan(GAME_CONFIG.ai.hard.mistakeChance);

    const ball = createBallState({ x: 0.4, y: 1.5, z: -3.0 });
    ball.active = true;
    const dec = computeCpuReturn('hard', ball, { x: 0, y: 0, z: -4.0 }, { x: 1.8, y: 0, z: 5.0 }, () => 0.1);
    expect(dec.swing.power).toBeGreaterThan(0);
    expect(dec.swing.power).toBeLessThanOrEqual(1);
  });

  it('applies character stats (Marcus faster power, Ryan heavier spin) and Super Shot boost', () => {
    const ballPos = { x: 0.5, y: 0.95, z: 5.8 };
    const marcus = GAME_CONFIG.characters.find((c) => c.id === 'marcus')!;
    const maya = GAME_CONFIG.characters.find((c) => c.id === 'maya')!;
    const ryan = GAME_CONFIG.characters.find((c) => c.id === 'ryan')!;
    const jake = GAME_CONFIG.characters.find((c) => c.id === 'jake')!;

    const mShot = planShot({ hitter: 1, ballPos, swing: makeSwing({ power: 0.7 }), timingOffsetMs: 0, characterStats: marcus });
    const yShot = planShot({ hitter: 1, ballPos, swing: makeSwing({ power: 0.7 }), timingOffsetMs: 0, characterStats: maya });
    expect(Math.hypot(mShot.velocity.x, mShot.velocity.y, mShot.velocity.z)).toBeGreaterThan(
      Math.hypot(yShot.velocity.x, yShot.velocity.y, yShot.velocity.z),
    );

    const rSpin = planShot({ hitter: 1, ballPos, swing: makeSwing({ power: 0.7, shotHint: 'topspin' }), timingOffsetMs: 0, characterStats: ryan });
    const jSpin = planShot({ hitter: 1, ballPos, swing: makeSwing({ power: 0.7, shotHint: 'topspin' }), timingOffsetMs: 0, characterStats: jake });
    expect(rSpin.topspin).toBeGreaterThan(jSpin.topspin);

    const superSmash = planShot({
      hitter: 1,
      ballPos,
      swing: makeSwing({ power: 0.95 }),
      timingOffsetMs: 0,
      characterStats: marcus,
      superShot: true,
    });
    expect(superSmash.shotType).toBe('smash');
    expect(Math.hypot(superSmash.velocity.x, superSmash.velocity.y, superSmash.velocity.z)).toBeGreaterThan(
      Math.hypot(mShot.velocity.x, mShot.velocity.y, mShot.velocity.z),
    );
  });

  it('automatically lifts low mid-court, kitchen, and volley shots cleanly over the net', () => {
    const marcus = GAME_CONFIG.characters.find((c) => c.id === 'marcus')!;
    const lowCases = [
      { pos: { x: 0.5, y: 0.5, z: -3.5 }, hint: 'drive' as const, isVolley: false },
      { pos: { x: 0.5, y: 0.55, z: -2.5 }, hint: 'slice' as const, isVolley: false },
      { pos: { x: -0.4, y: 0.9, z: -2.6 }, hint: 'volley' as const, isVolley: true },
      { pos: { x: 0.2, y: 0.55, z: -2.5 }, hint: 'dink' as const, isVolley: false },
    ];
    for (const c of lowCases) {
      const planned = planShot({
        hitter: 2,
        ballPos: c.pos,
        swing: makeSwing({ power: 0.72, shotHint: c.hint }),
        timingOffsetMs: 0,
        isVolley: c.isVolley,
        characterStats: marcus,
      });
      const sim = createBallState(c.pos);
      sim.active = true;
      sim.vel = planned.velocity;
      sim.topspin = planned.topspin;
      sim.sidespin = planned.sidespin;
      expect(predictFirstLanding(sim).hitNet).toBe(false);
    }
  });

  it('sends right slices clearly to the right side and left slices clearly to the left side even with early/late timing', () => {
    const ballPos = { x: 0.4, y: 0.95, z: 5.5 };
    const rightSlice = planShot({
      hitter: 1,
      ballPos,
      swing: makeSwing({ power: 0.62, faceAngle: 0.68, lift: -0.22, shotHint: 'slice' }),
      timingOffsetMs: -115, // early timing must NOT yank a right slice left!
    });
    const leftSlice = planShot({
      hitter: 1,
      ballPos,
      swing: makeSwing({ power: 0.62, faceAngle: -0.68, lift: -0.22, shotHint: 'slice' }),
      timingOffsetMs: 115, // late timing must NOT yank a left slice right!
    });
    expect(rightSlice.target.x).toBeGreaterThan(1.4);
    expect(leftSlice.target.x).toBeLessThan(-1.4);
  });

  it('allows genuine CPU unforced errors to land OUT when disableAimAssist is set', () => {
    const errShot = planShot({
      hitter: 2,
      ballPos: { x: 0, y: 0.9, z: -5.2 },
      swing: makeSwing({ power: 0.72, faceAngle: 0.75 }),
      timingOffsetMs: 150,
      aimOverrideX: 1.28,
      isCpu: true,
      disableAimAssist: true,
    });
    expect(Math.abs(errShot.target.x)).toBeGreaterThan(GAME_CONFIG.court.halfWidth);
  });
});

import { powerDrive } from '../src/shared/shotPresets.js';
import { isInBounds, processGroundBounce, createRulesState, recordServe, recordLegalHit } from '../src/shared/rules.js';

describe.each([1,2] as const)('power carry from player %i', hitter=>{
  function shoot(power:number, timingOffsetMs=0, shotHint:SwingEvent['shotHint']='drive', isServe=false) {
    const ballPos={x:0,y:1,z:(hitter===1?1:-1)*(isServe?7:5)};
    const shot=planShot({hitter,ballPos,timingOffsetMs,isServe,
      swing:makeSwing({...powerDrive,shotHint,power,aimX:.35})});
    const sim=createBallState(ballPos);
    Object.assign(sim,{active:true,vel:shot.velocity,topspin:shot.topspin,sidespin:shot.sidespin});
    const land=predictFirstLanding(sim);
    expect(land.found).toBe(true);
    expect(land.hitNet).toBe(false);
    expect(Math.sign(land.pos.x)).toBe((hitter===1?1:-1)*(isServe?-1:1));
    return land.pos;
  }
  it('keeps a controlled drive in and lets flat shots fly long',()=>{
    const normal=shoot(.90), hard=shoot(powerDrive.power), late=shoot(powerDrive.power,145), max=shoot(1);
    expect(Math.abs(normal.z)).toBeLessThan(Math.abs(hard.z));
    expect(isInBounds(hard.x,hard.z)).toBe(true);
    expect(isInBounds(late.x,late.z)).toBe(false);
    expect(isInBounds(max.x,max.z)).toBe(false);
    const state=createRulesState(hitter===1?2:1,5);
    recordServe(state);
    recordLegalHit(state,hitter);
    const result=processGroundBounce(state,max);
    expect(result?.faultBy).toBe(hitter);
    expect(result?.reason).toContain('cm long');
  });
  it('allows topspin to bring a full swing down',()=>{
    const top=shoot(1,0,'topspin');
    expect(isInBounds(top.x,top.z)).toBe(true);
  });
  it('allows overhit serves to land beyond the baseline',()=>{
    const state=createRulesState(hitter,5);
    recordServe(state);
    expect(processGroundBounce(state,shoot(1,0,'auto',true))?.reason).toContain('long');
  });
});

import {computeCpuServe} from '../src/shared/ai.js';
it.each([1,2] as const)('lets CPU %i mishit a serve into the kitchen through normal physics',hitter=>{
  const rules=createRulesState(hitter,5);
  const cpu=computeCpuServe('easy',rules,()=>0);
  const pos={x:hitter===1?1.4:-1.4,y:.84,z:hitter===1?7.25:-7.25};
  const shot=planShot({hitter,ballPos:pos,isServe:true,isCpu:true,disableAimAssist:cpu.forceError,...cpu});
  const ball=createBallState(pos);
  Object.assign(ball,{active:true,vel:shot.velocity,topspin:shot.topspin,sidespin:shot.sidespin});
  const landing=predictFirstLanding(ball);
  expect(landing.hitNet).toBe(false);
  expect(Math.abs(landing.pos.z)).toBeLessThan(GAME_CONFIG.court.kitchenDepth);
  recordServe(rules);
  expect(processGroundBounce(rules,landing.pos)?.faultBy).toBe(hitter);
});
it('reduces spin transfer on a mistimed brush without reversing aim',()=>{
  const stroke=(timingOffsetMs:number)=>planShot({timingOffsetMs,hitter:1,ballPos:{x:0,y:1,z:5},
    swing:makeSwing({shotHint:'topspin',lift:.38,power:.84,aimX:-.65,spinIntent:.65})});
  const clean=stroke(0),late=stroke(142);
  expect(late.topspin).toBeLessThan(clean.topspin);
  expect(Math.abs(late.sidespin)).toBeLessThan(Math.abs(clean.sidespin));
  expect(late.target.x).toBeLessThan(0);
  expect(late.target.x).toBeGreaterThan(clean.target.x);
});

import { SwingDetector, createDefaultCalibration } from '../src/shared/swingDetector';

describe.each([1,2] as const)('wide returns from player %i',hitter=>{
  const sign=hitter===1?1:-1;
  function check(swing:SwingEvent,direction:number,timingOffsetMs:number,startX:number) {
    const ballPos={x:startX,y:1,z:sign*5};
    const shot=planShot({hitter,ballPos,swing,timingOffsetMs});
    const ball=createBallState(ballPos);
    Object.assign(ball,{active:true,vel:shot.velocity,topspin:shot.topspin,sidespin:shot.sidespin});
    const landing=predictFirstLanding(ball);
    expect(landing.found).toBe(true);
    expect(landing.hitNet).toBe(false);
    expect(isInBounds(landing.pos.x,landing.pos.z)).toBe(true);
    expect(landing.pos.z*sign).toBeLessThan(0);
    expect(landing.pos.x*sign*direction).toBeGreaterThan(2.75);
  }

  it.each([-1,1])('keeps full aim %i near the line with early and late contact',direction=>{
    for(const shotHint of ['drive','slice','topspin','smash','lob','drop','volley','dink','bandeja'] as const)
      for(const startX of [-2,2]) for(const timing of [-145,0,145])
        check(makeSwing({shotHint,aimX:direction,power:.94,spinIntent:direction*.7}),direction,timing,startX);
  });

  it.each([-1,1])('turns diagonal sensor motion %i into a playable wide drive',direction=>{
    const detector=new SwingDetector(createDefaultCalibration());
    let prior=0;
    for(const scale of [1,1.25,1.5,1.75,2]){
      const samples=Array.from({length:34},(_,i)=>{
        const k=scale*Math.exp(-Math.pow((i-10)/2.6,2));
        return {t:i*16,ax:direction*16*k,ay:3*k,az:-18*k,gx:direction*16*k,
          gy:9.2+3*k,gz:3.3-18*k,ra:0,rb:220*k,rg:0,platform:'android' as const};
      });
      const swing=detector.replayTrace(samples)[0]!;
      expect(swing.power).toBeGreaterThan(prior);
      expect(swing.power).toBeLessThan(.94);
      prior=swing.power;
      check(swing,direction,90,0);
    }
  });
});

it('boosts a comeback smash without changing drive trajectory',()=>{
  const strike=(comebackSmash:boolean,smash:boolean)=>planShot({
    hitter:1,ballPos:{x:0,y:smash?1.6:.9,z:3},swing:makeSwing({power:.85,lift:smash?-.5:.05}),
    timingOffsetMs:0,comebackSmash,
    characterStats:GAME_CONFIG.characters.find(c=>c.id==='rex'),
  });
  const regular=strike(false,true),boost=strike(true,true);
  expect(boost.shotType).toBe('smash');
  expect(Math.abs(boost.velocity.z)).toBeGreaterThan(Math.abs(regular.velocity.z));
  expect(strike(true,false).velocity).toEqual(strike(false,false).velocity);
});
