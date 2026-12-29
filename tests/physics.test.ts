import { describe, expect, it } from 'vitest';
import { GAME_CONFIG } from '../src/shared/config.js';
import {
  BallFrameSampler,
  cloneBallState,
  createBallState,
  getNetHeightAt,
  predictFirstLanding,
  sampleTrajectoryArc,
  solveBallisticVelocity,
  stepBallPhysics,
} from '../src/shared/physics.js';

describe('ball physics', () => {
  it('models regulation net height sag (0.86 m center, 0.91 m sidelines)', () => {
    expect(getNetHeightAt(0)).toBeCloseTo(0.86, 4);
    expect(getNetHeightAt(GAME_CONFIG.court.halfWidth)).toBeCloseTo(0.91, 4);
    expect(getNetHeightAt(-GAME_CONFIG.court.halfWidth)).toBeCloseTo(0.91, 4);
    expect(getNetHeightAt(1.5)).toBeGreaterThan(0.86);
    expect(getNetHeightAt(1.5)).toBeLessThan(0.91);
  });

  it('applies gravity, air drag, and damped ground bounce at 120 Hz', () => {
    const ball = createBallState({ x: 0, y: 2.0, z: 3.0 });
    ball.active = true;
    ball.vel = { x: 0, y: 0, z: -10 };

    let bounced = false;
    let bounceSpeed = 0;
    for (let i = 0; i < 200; i++) {
      const { events } = stepBallPhysics(ball, GAME_CONFIG.ball.fixedDt);
      const b = events.find((e) => e.type === 'ground_bounce');
      if (b && b.type === 'ground_bounce') {
        bounced = true;
        bounceSpeed = b.speed;
        expect(ball.vel.y).toBeCloseTo(bounceSpeed * GAME_CONFIG.ball.restitutionGround, 3);
        break;
      }
    }
    expect(bounced).toBe(true);
    // Air drag should slow horizontal travel from 10 m/s
    expect(Math.abs(ball.vel.z)).toBeLessThan(10);
  });

  it('stops low balls hitting the net and clears high balls', () => {
    const lowBall = createBallState({ x: 0, y: 0.5, z: 0.3 });
    lowBall.active = true;
    lowBall.vel = { x: 0, y: 0, z: -8 };

    let netStopped = false;
    for (let i = 0; i < 30; i++) {
      const { events } = stepBallPhysics(lowBall, GAME_CONFIG.ball.fixedDt);
      const n = events.find((e) => e.type === 'net_hit');
      if (n && n.type === 'net_hit' && !n.crossed) {
        netStopped = true;
        break;
      }
    }
    expect(netStopped).toBe(true);
    expect(lowBall.pos.z).toBeGreaterThan(0);

    const highBall = createBallState({ x: 0, y: 1.5, z: 0.3 });
    highBall.active = true;
    highBall.vel = { x: 0, y: 0.5, z: -8 };
    for (let i = 0; i < 20; i++) {
      stepBallPhysics(highBall, GAME_CONFIG.ball.fixedDt);
    }
    expect(highBall.pos.z).toBeLessThan(0);
  });

  it('rebounds cleanly off the practice wall in wall rally mode', () => {
    const wallZ = GAME_CONFIG.wallRally.wallZ;
    const ball = createBallState({ x: 0, y: 1.5, z: wallZ + 0.5 });
    ball.active = true;
    ball.vel = { x: 0, y: 0.4, z: -10 };

    let hitWall = false;
    for (let i = 0; i < 30; i++) {
      const { events } = stepBallPhysics(ball, GAME_CONFIG.ball.fixedDt, {
        wallMode: true,
        wallZ,
      });
      if (events.some((e) => e.type === 'wall_hit')) {
        hitWall = true;
        break;
      }
    }
    expect(hitWall).toBe(true);
    expect(ball.vel.z).toBeGreaterThan(0);
  });

  it('solves ballistic velocity accurately and predicts matching first landing', () => {
    const start = { x: 1.5, y: 0.92, z: 6.2 };
    const target = { x: -1.4, y: GAME_CONFIG.ball.radius, z: -4.2 };
    const vel = solveBallisticVelocity(start, target, 1.0, 1.5, 0);

    const ball = createBallState(start);
    ball.active = true;
    ball.vel = vel;
    ball.topspin = 1.5;

    const pred = predictFirstLanding(ball);
    expect(pred.found).toBe(true);
    expect(pred.hitNet).toBe(false);
    expect(Math.abs(pred.pos.x - target.x)).toBeLessThan(0.55);
    expect(Math.abs(pred.pos.z - target.z)).toBeLessThan(0.65);
  });

  it('makes topspin bounce higher and faster than slice (backspin stays low and checks)', () => {
    const runBounce = (topspin: number) => {
      const b = createBallState({ x: 0, y: 0.4, z: 1.0 });
      b.active = true;
      b.vel = { x: 0, y: -3.2, z: -9.0 };
      b.topspin = topspin;
      for (let i = 0; i < 60; i++) {
        const { events } = stepBallPhysics(b, GAME_CONFIG.ball.fixedDt);
        if (events.some((e) => e.type === 'ground_bounce')) {
          return { vy: b.vel.y, speedZ: Math.abs(b.vel.z) };
        }
      }
      return { vy: 0, speedZ: 0 };
    };

    const top = runBounce(5.5);
    const slice = runBounce(-4.0);
    expect(top.vy).toBeGreaterThan(slice.vy);
    expect(top.speedZ).toBeGreaterThan(slice.speedZ);
  });

  it('samples smooth 3D trajectory arcs including ground bounce', () => {
    const b = createBallState({ x: 0, y: 1.0, z: 5.5 });
    b.active = true;
    b.vel = solveBallisticVelocity(b.pos, { x: 0, y: 0.037, z: -4.5 }, 1.0, 4.0, 0);
    b.topspin = 4.0;
    const pts = sampleTrajectoryArc(b, 2.0, 4);
    expect(pts.length).toBeGreaterThan(10);
    expect(pts.some((p) => p.z < 0)).toBe(true);
    expect(pts.some((p) => p.y <= 0.05)).toBe(true);
  });

  it('rebounds cleanly off enclosed Padel back and side glass walls', () => {
    const back = createBallState({ x: 0, y: 1.2, z: -(GAME_CONFIG.padelWalls.backWallZ - 0.3) });
    back.active = true;
    back.vel = { x: 0, y: 0.4, z: -12 };
    let hitBack = false;
    for (let i = 0; i < 20; i++) {
      const { events } = stepBallPhysics(back, GAME_CONFIG.ball.fixedDt, { glassWalls: true });
      if (events.some((e) => e.type === 'glass_hit' && e.wall === 'back')) {
        hitBack = true;
        break;
      }
    }
    expect(hitBack).toBe(true);
    expect(back.vel.z).toBeGreaterThan(0);

    const side = createBallState({ x: GAME_CONFIG.padelWalls.sideWallX - 0.25, y: 1.2, z: -3.0 });
    side.active = true;
    side.vel = { x: 11, y: 0.3, z: -2 };
    let hitSide = false;
    for (let i = 0; i < 20; i++) {
      const { events } = stepBallPhysics(side, GAME_CONFIG.ball.fixedDt, { glassWalls: true });
      if (events.some((e) => e.type === 'glass_hit' && e.wall === 'side')) {
        hitSide = true;
        break;
      }
    }
    expect(hitSide).toBe(true);
    expect(side.vel.x).toBeLessThan(0);
  });

  it('keeps world-space sidespin consistent in flight and on bounce for mirrored P1/P2 travel directions', () => {
    const runSidespin = (velZ: number, sidespin: number) => {
      const b = createBallState({ x: 0, y: 0.9, z: velZ < 0 ? 4 : -4 });
      b.active = true;
      b.vel = { x: 0, y: -2.0, z: velZ };
      b.sidespin = sidespin;
      for (let i = 0; i < 80; i++) {
        const { events } = stepBallPhysics(b, GAME_CONFIG.ball.fixedDt);
        if (events.some((e) => e.type === 'ground_bounce')) {
          return { xAtBounce: b.pos.x, vxAfterBounce: b.vel.x };
        }
      }
      return { xAtBounce: 0, vxAfterBounce: 0 };
    };

    const p1Pos = runSidespin(-10, 3.0);
    const p2Pos = runSidespin(10, 3.0);
    // Positive world sidespin curves toward +X AND kicks toward +X on bounce for BOTH travel directions!
    expect(p1Pos.xAtBounce).toBeGreaterThan(0.05);
    expect(p1Pos.vxAfterBounce).toBeGreaterThan(0.1);
    expect(p2Pos.xAtBounce).toBeGreaterThan(0.05);
    expect(p2Pos.vxAfterBounce).toBeGreaterThan(0.1);

    const p2Neg = runSidespin(10, -3.0);
    expect(p2Neg.xAtBounce).toBeCloseTo(-p1Pos.xAtBounce, 3);
    expect(p2Neg.vxAfterBounce).toBeCloseTo(-p1Pos.vxAfterBounce, 3);
  });

  it('solves ground and wall targets with convergence diagnostics (< 0.15 m error) and guards NaN', async () => {
    const { solveBallisticSolution, solveWallSolution } = await import('../src/shared/physics.js');
    const gSol = solveBallisticSolution(
      { x: 0.4, y: 0.95, z: 5.5 },
      { x: -1.5, y: GAME_CONFIG.ball.radius, z: -4.2 },
      0.95,
      2.0,
      0.8,
    );
    expect(gSol.converged).toBe(true);
    expect(gSol.hitNet).toBe(false);
    expect(gSol.landingErrorM).toBeLessThanOrEqual(0.15);

    const wSol = solveWallSolution(
      { x: 0.2, y: 0.95, z: 5.4 },
      { x: -1.1, y: 1.55, z: GAME_CONFIG.wallRally.wallZ + GAME_CONFIG.ball.radius },
      0.72,
      -2.0,
      0.4,
    );
    expect(wSol.converged).toBe(true);
    expect(wSol.landingErrorM).toBeLessThanOrEqual(0.16);

    const bad = createBallState({ x: NaN, y: 1, z: 0 });
    bad.active = true;
    stepBallPhysics(bad, GAME_CONFIG.ball.fixedDt);
    expect(bad.active).toBe(false);
    expect(Number.isFinite(bad.vel.x)).toBe(true);
  });
});

describe('rendering between physics ticks',()=>{
  it('leaves the incoming flight immediately on a return at 144 Hz',()=>{
    const view=new BallFrameSampler();
    const ball=createBallState({x:.3,y:1.2,z:-4});
    ball.active=true;
    ball.vel.z=-17;
    view.sample(ball,.004,false,false);
    ball.vel.z=14;
    const step=GAME_CONFIG.ball.fixedDt,dt=1/144;
    let remainder=.0005;
    let last=view.sample(ball,remainder,false,false).z;
    for(let i=0;i<18;i++){
      remainder+=dt;
      while(remainder>=step){
        stepBallPhysics(ball,step);
        remainder-=step;
      }
      const before=cloneBallState(ball);
      const z=view.sample(ball,remainder,false,false).z;
      expect((z-last)/(dt*ball.vel.z)).toBeCloseTo(1,1);
      expect(ball).toEqual(before);
      last=z;
    }
  });

  it('uses the same bounce and wall rules, capped at a single tick, without mutating play',()=>{
    const view=new BallFrameSampler();
    for(const mode of ['floor','glass','wall']){
      const wallMode=mode==='wall',glassWalls=mode==='glass';
      const ball=createBallState({x:glassWalls ? GAME_CONFIG.padelWalls.sideWallX-.05 : 0,
        y:mode==='floor' ? .04 : 1,z:wallMode?GAME_CONFIG.wallRally.wallZ+.05:2});
      Object.assign(ball,{active:true,vel:{x:9,y:-8,z:-12},topspin:4,sidespin:2});
      const expected=cloneBallState(ball);
      const {events}=stepBallPhysics(expected,GAME_CONFIG.ball.fixedDt,{wallMode,glassWalls});
      expect(events.length).toBeGreaterThan(0);
      const pos=view.sample(ball,.05,wallMode,glassWalls);
      expect(pos).toEqual(expected.pos);
      expect(pos).not.toBe(ball.pos);
    }
  });
});
