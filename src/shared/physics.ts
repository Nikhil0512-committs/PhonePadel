import { GAME_CONFIG } from './config.js';
import type { BallisticSolution, Vec3 } from './types.js';

export interface BallState {
  pos: Vec3;
  vel: Vec3;
  /**
   * World-space spin scalars:
   * - topspin > 0 dips downward in flight and kicks forward along travel Z on bounce;
   *   topspin < 0 (backspin/slice) floats upward in flight and checks/slows forward on bounce.
   * - sidespin > 0 ALWAYS accelerates toward world +X in flight AND kicks toward world +X on bounce,
   *   regardless of travel direction (+Z or -Z), ensuring mirrored P1/P2 symmetry.
   */
  topspin: number;
  sidespin: number;
  active: boolean;
}

function isFiniteVec3(v: Vec3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

function sanitizeBall(ball: BallState): boolean {
  if (!isFiniteVec3(ball.pos) || !isFiniteVec3(ball.vel)) {
    ball.vel.x = 0;
    ball.vel.y = 0;
    ball.vel.z = 0;
    ball.topspin = 0;
    ball.sidespin = 0;
    ball.active = false;
    return false;
  }
  if (!Number.isFinite(ball.topspin)) ball.topspin = 0;
  if (!Number.isFinite(ball.sidespin)) ball.sidespin = 0;
  return true;
}

export type PhysicsEvent =
  | { type: 'ground_bounce'; pos: Vec3; speed: number }
  | { type: 'net_hit'; pos: Vec3; crossed: boolean }
  | { type: 'wall_hit'; pos: Vec3; speed: number }
  | { type: 'glass_hit'; pos: Vec3; speed: number; wall: 'back' | 'side' };

export interface StepResult {
  events: PhysicsEvent[];
}

export function createBallState(pos?: Partial<Vec3>): BallState {
  return {
    pos: {
      x: pos?.x ?? 0,
      y: pos?.y ?? GAME_CONFIG.ball.radius,
      z: pos?.z ?? 0,
    },
    vel: { x: 0, y: 0, z: 0 },
    topspin: 0,
    sidespin: 0,
    active: false,
  };
}

export function cloneBallState(ball: BallState): BallState {
  return {
    pos: { ...ball.pos },
    vel: { ...ball.vel },
    topspin: ball.topspin,
    sidespin: ball.sidespin,
    active: ball.active,
  };
}

/**
 * Net height at lateral coordinate x (m).
 * Parabolic sag: 0.86 m at center (x = 0) up to 0.91 m at sidelines (|x| = 3.05 m).
 */
export function getNetHeightAt(x: number): number {
  const { netHeightCenter, netHeightSideline, halfWidth } = GAME_CONFIG.court;
  const t = Math.min(1, Math.abs(x) / halfWidth);
  return netHeightCenter + (netHeightSideline - netHeightCenter) * t * t;
}

export interface StepOptions {
  /** When true, rebounds off the practice wall at GAME_CONFIG.wallRally.wallZ instead of using the net. */
  wallMode?: boolean;
  wallZ?: number;
  /** When true, enables enclosed translucent Padel glass back & side walls. */
  glassWalls?: boolean;
}

// Sample the unfinished part of this tick with the same drag, spin and
// collision rules. The scratch state is never authoritative or sent online.
export class BallFrameSampler {
  private readonly scratch=createBallState();
  private readonly events:PhysicsEvent[]=[];
  private readonly options:StepOptions={};
  sample(ball:BallState,remainder:number,wallMode:boolean,glassWalls:boolean) {
    const copy=this.scratch;
    Object.assign(copy.pos,ball.pos);
    Object.assign(copy.vel,ball.vel);
    copy.topspin=ball.topspin;
    copy.sidespin=ball.sidespin;
    copy.active=ball.active;
    this.options.wallMode=wallMode;
    this.options.glassWalls=glassWalls && !wallMode;
    if(remainder>0) advanceBall(copy,Math.min(remainder,GAME_CONFIG.ball.fixedDt),this.options,this.events);
    return copy.pos;
  }
}

/**
 * Advances the ball by a single fixed timestep dt (default 1/120 s).
 * Includes gravity, air drag, light spin (Magnus), ground bounce damping, net sag/cord clip, and optional practice wall.
 */
export function stepBallPhysics(
  ball: BallState,
  dt: number = GAME_CONFIG.ball.fixedDt,
  options: StepOptions = {},
): StepResult {
  const events: PhysicsEvent[] = [];
  advanceBall(ball,dt,options,events);
  return { events };
}

// Prediction can run hundreds of substeps for one strike. Reuse one local
// event list for the whole calculation. Live callers retain independent results.
function advanceBall(ball:BallState, dt:number, options:StepOptions, events:PhysicsEvent[]):void {
  if (events.length) events.length=0;
  if (!ball.active) return;
  if (!Number.isFinite(dt) || dt <= 0 || !sanitizeBall(ball)) return;

  const cfg = GAME_CONFIG.ball;
  const court = GAME_CONFIG.court;
  const prevX = ball.pos.x;
  const prevY = ball.pos.y;
  const prevZ = ball.pos.z;

  // Air drag + world-consistent Magnus spin acceleration
  const speed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
  const dragAccelFactor = -cfg.airDrag * speed;

  // Positive topspin always dips downward (-Y); backspin floats upward (+Y).
  // World-space sidespin > 0 ALWAYS accelerates toward world +X in flight AND kicks toward +X on bounce.
  const horizSpeed = Math.hypot(ball.vel.x, ball.vel.z);
  const magnusY = -ball.topspin * cfg.magnusFactor * horizSpeed;
  const magnusX = ball.sidespin * cfg.magnusFactor * Math.abs(ball.vel.z);

  const ax = ball.vel.x * dragAccelFactor + magnusX;
  const ay = -cfg.gravity + ball.vel.y * dragAccelFactor + magnusY;
  const az = ball.vel.z * dragAccelFactor;

  ball.vel.x += ax * dt;
  ball.vel.y += ay * dt;
  ball.vel.z += az * dt;

  ball.pos.x += ball.vel.x * dt;
  ball.pos.y += ball.vel.y * dt;
  ball.pos.z += ball.vel.z * dt;

  if (!sanitizeBall(ball)) return;

  // Decay spin smoothly in flight
  const spinKeep = Math.max(0, 1 - cfg.spinDecayPerSec * dt);
  ball.topspin *= spinKeep;
  ball.sidespin *= spinKeep;

  // Practice wall collision (Stage 3 wall rally mode)
  if (options.wallMode) {
    const wallZ = options.wallZ ?? GAME_CONFIG.wallRally.wallZ;
    const faceZ = wallZ + cfg.radius;
    if (prevZ >= faceZ && ball.pos.z < faceZ && ball.vel.z < 0) {
      const denom = prevZ - ball.pos.z;
      const frac = denom > 1e-6 ? Math.min(1, Math.max(0, (prevZ - faceZ) / denom)) : 0;
      const hitX = prevX + (ball.pos.x - prevX) * frac;
      const hitY = prevY + (ball.pos.y - prevY) * frac;
      if (Math.abs(hitX) <= court.halfWidth + 0.9 && hitY >= 0 && hitY <= cfg.wallHeight) {
        ball.pos.x = hitX;
        ball.pos.y = hitY;
        ball.pos.z = faceZ;
        const impactSpeed = Math.abs(ball.vel.z);
        ball.vel.z = impactSpeed * cfg.wallRestitution;
        ball.vel.x *= 0.9;
        ball.vel.y = Math.max(ball.vel.y * 0.92, 0.9);
        ball.topspin *= -0.4;
        events.push({ type: 'wall_hit', pos: { ...ball.pos }, speed: impactSpeed });
      }
    }
  } else {
    // Net plane crossing at z = 0
    const crossedNet = (prevZ > 0 && ball.pos.z <= 0) || (prevZ < 0 && ball.pos.z >= 0);
    if (crossedNet) {
      const dz = ball.pos.z - prevZ;
      const frac = Math.abs(dz) > 1e-6 ? Math.min(1, Math.max(0, -prevZ / dz)) : 0;
      const hitX = prevX + (ball.pos.x - prevX) * frac;
      const hitY = prevY + (ball.pos.y - prevY) * frac;
      const netSpanHalf = court.halfWidth + 0.45; // net posts extend slightly beyond sidelines

      if (Math.abs(hitX) <= netSpanHalf) {
        const netH = getNetHeightAt(hitX);
        const ballBottom = hitY - cfg.radius;
        if (ballBottom < netH) {
          // Top cord clip: if ball center is right near the top tape, let it pop over occasionally
          const isCordClip = hitY >= netH - 0.025 && Math.abs(ball.vel.z) > 3.5;
          if (isCordClip) {
            ball.pos.y = netH + cfg.radius + 0.01;
            ball.vel.z *= cfg.netCordClipSpeedLoss;
            ball.vel.x *= 0.85;
            ball.vel.y = Math.max(1.4, ball.vel.y * 0.4 + 1.2);
            events.push({
              type: 'net_hit',
              pos: { x: hitX, y: netH, z: 0 },
              crossed: true,
            });
          } else {
            // Stopped by net and drops back on hitter's side
            const fromPositiveZ = prevZ > 0;
            ball.pos.x = hitX;
            ball.pos.y = Math.max(cfg.radius, hitY);
            ball.pos.z = fromPositiveZ ? cfg.radius + 0.02 : -(cfg.radius + 0.02);
            ball.vel.z = -ball.vel.z * cfg.restitutionNet;
            ball.vel.x *= 0.45;
            ball.vel.y = Math.min(0.6, ball.vel.y * 0.35);
            ball.topspin *= 0.25;
            events.push({
              type: 'net_hit',
              pos: { x: hitX, y: Math.max(cfg.radius, hitY), z: 0 },
              crossed: false,
            });
          }
        }
      }
    }
  }

  // Ground bounce at y = radius with sub-step crossing interpolation
  if (ball.pos.y <= cfg.radius && ball.vel.y < 0) {
    const dy = prevY - ball.pos.y;
    const frac = prevY > cfg.radius && dy > 1e-6 ? Math.min(1, Math.max(0, (prevY - cfg.radius) / dy)) : 0;
    const hitX = prevX + (ball.pos.x - prevX) * frac;
    const hitZ = prevZ + (ball.pos.z - prevZ) * frac;
    const impactSpeed = Math.abs(ball.vel.y);
    ball.pos.x = hitX;
    ball.pos.y = cfg.radius;
    ball.pos.z = hitZ;

    if (impactSpeed < cfg.stoppedSpeedThreshold) {
      ball.vel.y = 0;
      ball.vel.x *= 0.86;
      ball.vel.z *= 0.86;
      ball.topspin *= 0.7;
      ball.sidespin *= 0.7;
    } else {
      // Topspin kicks forward & bounces higher; backspin (slice/bandeja) stays low & checks!
      const spinRestitutionDelta = Math.max(-0.18, Math.min(0.08, ball.topspin * 0.028));
      const effectiveRestitution = Math.max(0.45, Math.min(0.84, cfg.restitutionGround + spinRestitutionDelta));
      ball.vel.y = impactSpeed * effectiveRestitution;
      const forwardSign = ball.vel.z === 0 ? 0 : ball.vel.z < 0 ? -1 : 1;
      const frictionMod = ball.topspin < -1 ? 0.82 : ball.topspin > 2 ? 0.94 : cfg.groundFriction;
      ball.vel.z = ball.vel.z * frictionMod + forwardSign * ball.topspin * cfg.spinBounceTransfer * 1.4;
      // World-space sidespin > 0 kicks toward +X, matching Magnus flight acceleration sign.
      ball.vel.x = ball.vel.x * cfg.groundFriction + ball.sidespin * 0.08;
      ball.topspin *= 0.5;
      ball.sidespin *= 0.5;

      // Advance the remaining fraction of the sub-step along the post-bounce velocity.
      const remDt = (1 - frac) * dt;
      if (remDt > 0) {
        ball.pos.x += ball.vel.x * remDt;
        ball.pos.y = Math.max(cfg.radius, ball.pos.y + ball.vel.y * remDt);
        ball.pos.z += ball.vel.z * remDt;
      }

      events.push({
        type: 'ground_bounce',
        pos: { x: hitX, y: 0, z: hitZ },
        speed: impactSpeed,
      });
    }
  }

  // Enclosed Padel Glass Walls rebound (back & side glass panes!)
  if (options.glassWalls && !options.wallMode) {
    const gw = GAME_CONFIG.padelWalls;
    const backLimit = gw.backWallZ - cfg.radius;
    const sideLimit = gw.sideWallX - cfg.radius;

    // Back glass walls (+Z and -Z)
    if (Math.abs(ball.pos.z) > backLimit && ball.pos.y <= gw.backWallHeight) {
      const signZ = ball.pos.z > 0 ? 1 : -1;
      if (ball.vel.z * signZ > 0) {
        const impactSpeed = Math.abs(ball.vel.z);
        ball.pos.z = signZ * backLimit;
        ball.vel.z = -ball.vel.z * gw.restitution;
        ball.vel.x *= 0.92;
        ball.vel.y = Math.max(ball.vel.y * 0.9, 0.55) - ball.topspin * gw.spinKick;
        ball.topspin *= -0.35;
        events.push({ type: 'glass_hit', pos: { ...ball.pos }, speed: impactSpeed, wall: 'back' });
      }
    }

    // Side glass walls (+X and -X)
    if (Math.abs(ball.pos.x) > sideLimit && ball.pos.y <= gw.sideWallHeight) {
      const signX = ball.pos.x > 0 ? 1 : -1;
      if (ball.vel.x * signX > 0) {
        const impactSpeed = Math.abs(ball.vel.x);
        ball.pos.x = signX * sideLimit;
        ball.vel.x = -ball.vel.x * gw.restitution;
        ball.vel.z *= 0.94;
        ball.vel.y = Math.max(ball.vel.y * 0.92, 0.35);
        ball.sidespin *= -0.4;
        events.push({ type: 'glass_hit', pos: { ...ball.pos }, speed: impactSpeed, wall: 'side' });
      }
    }
  }
}

export interface PredictedLanding {
  pos: Vec3;
  timeSec: number;
  hitNet: boolean;
  hitWall: boolean;
  /** True if the ball reached targetZ plane before landing. */
  found: boolean;
}

/**
 * Predicts where the ball will first bounce on the ground (or hit net/wall).
 * Used for the court landing marker and AI positioning.
 */
export function predictFirstLanding(
  ball: BallState,
  options: StepOptions = {},
): PredictedLanding {
  const sim = cloneBallState(ball);
  const dt = GAME_CONFIG.ball.fixedDt;
  const events:PhysicsEvent[]=[];
  const maxSteps = Math.ceil(GAME_CONFIG.ball.maxSimulationTimePred / dt);
  let hitNet = false;
  let hitWall = false;

  for (let i = 1; i <= maxSteps; i++) {
    advanceBall(sim, dt, options, events);
    for (const ev of events) {
      if (ev.type === 'net_hit') {
        hitNet = true;
        if (!ev.crossed) {
          return {
            pos: { x: ev.pos.x, y: 0, z: ev.pos.z },
            timeSec: i * dt,
            hitNet: true,
            hitWall,
            found: true,
          };
        }
      } else if (ev.type === 'wall_hit') {
        hitWall = true;
      } else if (ev.type === 'ground_bounce') {
        return {
          pos: { ...ev.pos },
          timeSec: i * dt,
          hitNet,
          hitWall,
          found: true,
        };
      }
    }
    if (sim.pos.y <= GAME_CONFIG.ball.stoppedHeightThreshold && Math.abs(sim.vel.y) < 0.01) {
      return {
        pos: { x: sim.pos.x, y: 0, z: sim.pos.z },
        timeSec: i * dt,
        hitNet,
        hitWall,
        found: true,
      };
    }
  }

  return {
    pos: { x: sim.pos.x, y: 0, z: sim.pos.z },
    timeSec: GAME_CONFIG.ball.maxSimulationTimePred,
    hitNet,
    hitWall,
    found: false,
  };
}

/**
 * Samples a smooth 3D trajectory polyline (including one bounce so spin kick/skid is visible).
 */
export function sampleTrajectoryArc(
  ball: BallState,
  maxTimeSec = 1.9,
  stepEvery = 4,
): Vec3[] {
  const sim = cloneBallState(ball);
  sim.active = true;
  const dt = GAME_CONFIG.ball.fixedDt;
  const events:PhysicsEvent[]=[];
  const options:StepOptions={};
  const maxSteps = Math.ceil(maxTimeSec / dt);
  const pts: Vec3[] = [{ ...sim.pos }];
  let bounces = 0;

  for (let i = 1; i <= maxSteps; i++) {
    advanceBall(sim, dt, options, events);
    if (i % stepEvery === 0) {
      pts.push({ ...sim.pos });
    }
    for (const ev of events) {
      if (ev.type === 'net_hit' && !ev.crossed) {
        pts.push({ ...sim.pos });
        return pts;
      }
      if (ev.type === 'ground_bounce') {
        pts.push({ ...ev.pos });
        bounces += 1;
        if (bounces >= 2) return pts;
      }
    }
    if (bounces >= 1 && Math.abs(sim.pos.z) > GAME_CONFIG.court.halfLength + 2.4) {
      return pts;
    }
  }
  return pts;
}

/**
 * Predicts the ball's state when it next crosses a given Z plane moving toward that side.
 * Returns null if the ball never reaches that Z plane (e.g. hits net or bounces past max time).
 */
export function predictCrossingAtZ(
  ball: BallState,
  targetZ: number,
  options: StepOptions = {},
): { pos: Vec3; vel: Vec3; timeSec: number; bouncesBefore: number } | null {
  const sim = cloneBallState(ball);
  const dt = GAME_CONFIG.ball.fixedDt;
  const events:PhysicsEvent[]=[];
  const maxSteps = Math.ceil(GAME_CONFIG.ball.maxSimulationTimePred / dt);
  let bouncesBefore = 0;

  for (let i = 1; i <= maxSteps; i++) {
    const prevZ = sim.pos.z;
    const prevX = sim.pos.x, prevY = sim.pos.y;
    advanceBall(sim, dt, options, events);
    for (const ev of events) {
      if (ev.type === 'net_hit' && !ev.crossed) return null;
      if (ev.type === 'ground_bounce') bouncesBefore += 1;
    }

    const crossed =
      (prevZ > targetZ && sim.pos.z <= targetZ) || (prevZ < targetZ && sim.pos.z >= targetZ);
    if (crossed) {
      const denom = sim.pos.z - prevZ;
      const frac = Math.abs(denom) > 1e-6 ? Math.min(1, Math.max(0, (targetZ - prevZ) / denom)) : 0;
      return {
        pos: {
          x: prevX + (sim.pos.x - prevX) * frac,
          y: prevY + (sim.pos.y - prevY) * frac,
          z: targetZ,
        },
        vel: { ...sim.vel },
        timeSec: (i - 1 + frac) * dt,
        bouncesBefore,
      };
    }

    if (bouncesBefore >= 2 && sim.pos.y <= GAME_CONFIG.ball.stoppedHeightThreshold) {
      return null;
    }
  }
  return null;
}

/**
 * Solves an initial velocity vector from `start` to bounce at `target` in roughly `flightTimeSec`,
 * compensating for gravity, air drag, and Magnus spin, and returns explicit convergence diagnostics.
 * Validation runs against the caller's actual `stepOptions` so `hitNet` reflects live court collisions.
 */
export function solveBallisticSolution(
  start: Vec3,
  target: Vec3,
  flightTimeSec: number,
  topspin = 0,
  sidespin = 0,
  stepOptions: StepOptions = {},
): BallisticSolution {
  const sCfg = GAME_CONFIG.solver;
  const dt = GAME_CONFIG.ball.fixedDt;
  const g = GAME_CONFIG.ball.gravity;
  const safeT = Math.max(sCfg.minFlightTimeSec, Math.min(sCfg.maxFlightTimeSec, flightTimeSec));
  const dist = Math.hypot(target.x - start.x, target.z - start.z);
  const approxDragBoost = 1 + GAME_CONFIG.ball.airDrag * dist * 0.55;

  let vx = ((target.x - start.x) / safeT) * approxDragBoost;
  let vz = ((target.z - start.z) / safeT) * approxDragBoost;
  let vy =
    (target.y -
      start.y +
      0.5 * (g + topspin * GAME_CONFIG.ball.magnusFactor * (dist / safeT)) * safeT * safeT) /
    safeT;

  let bestVx = vx;
  let bestVy = vy;
  let bestVz = vz;
  let bestErr = Infinity;

  // Iterative shooting refinement (without net obstacle) so drag & Magnus spin converge cleanly on `target`.
  const events:PhysicsEvent[]=[];
  const maxSteps = Math.ceil((safeT + 1.4) / dt);
  const trialOptions = { wallMode: true, wallZ: -999 };
  for (let iter = 0; iter < sCfg.maxIterations; iter++) {
    const sim = createBallState(start);
    sim.active = true;
    sim.vel = { x: vx, y: vy, z: vz };
    sim.topspin = topspin;
    sim.sidespin = sidespin;

    let landedX = sim.pos.x;
    let landedZ = sim.pos.z;
    let landT = safeT;
    let found = false;
    for (let s = 1; s <= maxSteps; s++) {
      advanceBall(sim, dt, trialOptions, events);
      const b = events.find((e) => e.type === 'ground_bounce');
      if (b) {
        landedX = b.pos.x;
        landedZ = b.pos.z;
        landT = s * dt;
        found = true;
        break;
      }
    }
    if (!found) {
      // Lift vy slightly if ball failed to land within horizon
      vy += 0.3;
      continue;
    }

    const errX = target.x - landedX;
    const errZ = target.z - landedZ;
    const err = Math.hypot(errX, errZ);
    if (err < bestErr) {
      bestErr = err;
      bestVx = vx;
      bestVy = vy;
      bestVz = vz;
    }
    if (err <= sCfg.toleranceM) break;

    const effT = Math.max(0.22, landT);
    const gain = iter < 4 ? 0.78 : 0.62;
    vx += (errX / effT) * gain;
    vz += (errZ / effT) * gain;
  }

  // Final validation pass using actual mode-specific collision options (net / glass walls).
  const check = createBallState(start);
  check.active = true;
  check.vel = { x: bestVx, y: bestVy, z: bestVz };
  check.topspin = topspin;
  check.sidespin = sidespin;
  let predictedLanding: Vec3 = { x: target.x, y: 0, z: target.z };
  let hitNet = false;
  let landed = false;
  for (let s = 1; s <= maxSteps; s++) {
    advanceBall(check, dt, stepOptions, events);
    for (const ev of events) {
      if (ev.type === 'net_hit' && !ev.crossed) {
        hitNet = true;
        predictedLanding = { x: ev.pos.x, y: 0, z: ev.pos.z };
        landed = true;
        break;
      }
      if (ev.type === 'ground_bounce') {
        predictedLanding = { ...ev.pos };
        landed = true;
        break;
      }
    }
    if (landed) break;
  }

  const landingErrorM = Math.hypot(target.x - predictedLanding.x, target.z - predictedLanding.z);
  const converged = landed && !hitNet && landingErrorM <= 0.15;

  return {
    velocity: { x: bestVx, y: bestVy, z: bestVz },
    predictedLanding,
    landingErrorM: Math.round(landingErrorM * 1000) / 1000,
    converged,
    hitNet,
  };
}

/**
 * Solves an initial velocity vector from `start` to hit `(wallTarget.x, wallTarget.y)` on the practice wall plane
 * at `wallZ + radius`, accounting for gravity, air drag, and Magnus spin.
 */
export function solveWallSolution(
  start: Vec3,
  wallTarget: Vec3,
  flightTimeSec: number,
  topspin = 0,
  sidespin = 0,
  wallZ: number = GAME_CONFIG.wallRally.wallZ,
): BallisticSolution {
  const sCfg = GAME_CONFIG.solver;
  const dt = GAME_CONFIG.ball.fixedDt;
  const g = GAME_CONFIG.ball.gravity;
  const faceZ = wallZ + GAME_CONFIG.ball.radius;
  const safeT = Math.max(0.22, Math.min(1.8, flightTimeSec));
  const dist = Math.hypot(wallTarget.x - start.x, faceZ - start.z);
  const dragBoost = 1 + GAME_CONFIG.ball.airDrag * dist * 0.55;

  let vx = ((wallTarget.x - start.x) / safeT) * dragBoost;
  let vz = ((faceZ - start.z) / safeT) * dragBoost;
  let vy =
    (wallTarget.y -
      start.y +
      0.5 * (g + topspin * GAME_CONFIG.ball.magnusFactor * (dist / safeT)) * safeT * safeT) /
    safeT;

  let bestVx = vx;
  let bestVy = vy;
  let bestVz = vz;
  let bestErr = Infinity;
  let bestHit: Vec3 = { x: wallTarget.x, y: wallTarget.y, z: faceZ };
  let foundWall = false;

  const events:PhysicsEvent[]=[];
  const maxSteps = Math.ceil((safeT + 0.9) / dt);
  const trialOptions = { wallMode: true, wallZ };
  for (let iter = 0; iter < sCfg.maxIterations; iter++) {
    const sim = createBallState(start);
    sim.active = true;
    sim.vel = { x: vx, y: vy, z: vz };
    sim.topspin = topspin;
    sim.sidespin = sidespin;

    let hitPos: Vec3 | null = null;
    let hitT = safeT;
    let bouncedFirst = false;
    for (let s = 1; s <= maxSteps; s++) {
      advanceBall(sim, dt, trialOptions, events);
      const w = events.find((e) => e.type === 'wall_hit');
      if (w) {
        hitPos = { ...w.pos };
        hitT = s * dt;
        break;
      }
      if (events.some((e) => e.type === 'ground_bounce')) {
        bouncedFirst = true;
      }
      if (bouncedFirst && sim.pos.z <= faceZ) {
        hitPos = { ...sim.pos };
        hitT = s * dt;
        break;
      }
    }

    if (!hitPos) {
      // Push faster toward wall
      vz -= 1.2;
      vy += 0.35;
      continue;
    }

    foundWall = !bouncedFirst && Math.abs(hitPos.z - faceZ) < 0.08;
    const errX = wallTarget.x - hitPos.x;
    const errY = wallTarget.y - hitPos.y;
    const err = Math.hypot(errX, errY);
    if (err < bestErr) {
      bestErr = err;
      bestVx = vx;
      bestVy = vy;
      bestVz = vz;
      bestHit = hitPos;
    }
    if (err <= sCfg.toleranceM && foundWall) break;

    const effT = Math.max(0.2, hitT);
    const gain = iter < 4 ? 0.78 : 0.62;
    vx += (errX / effT) * gain;
    vy += (errY / effT) * gain;
    if (bouncedFirst) vy += 0.45;
  }

  return {
    velocity: { x: bestVx, y: bestVy, z: bestVz },
    predictedLanding: bestHit,
    landingErrorM: Math.round((Number.isFinite(bestErr) ? bestErr : 9.99) * 1000) / 1000,
    converged: foundWall && bestErr <= 0.16,
    hitNet: false,
  };
}

/** Backward-compatible wrapper returning only the solved launch velocity vector. */
export function solveBallisticVelocity(
  start: Vec3,
  target: Vec3,
  flightTimeSec: number,
  topspin = 0,
  sidespin = 0,
): Vec3 {
  return solveBallisticSolution(start, target, flightTimeSec, topspin, sidespin).velocity;
}
