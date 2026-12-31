import { GAME_CONFIG, type CharacterProfile } from './config.js';
import {
  createBallState,
  getNetHeightAt,
  solveBallisticSolution,
  solveWallSolution,
  stepBallPhysics,
  type StepOptions,
} from './physics.js';
import { getPlayerHalfSignZ, getServiceBoxSignX } from './rules.js';
import type {
  BallisticSolution,
  CourtSide,
  PlayerSlot,
  ShotIntent,
  ShotType,
  SwingEvent,
  TimingLabel,
  Vec3,
} from './types.js';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Player-relative lateral aim (+1 = player's right) converted to world X axis.
 * P1 stands on +Z facing -Z (right = +X -> +1).
 * P2 stands on -Z facing +Z (right = -X -> -1).
 */
export function playerAimToWorldSign(player: PlayerSlot): 1 | -1 {
  return player === 1 ? 1 : -1;
}

/** Extracts canonical normalized player-relative aimX in [-1, 1] from a SwingEvent. */
export function getSwingAimX(swing: SwingEvent, aimOverrideX?: number): number {
  const raw = aimOverrideX ?? swing.aimX ?? swing.faceAngle;
  return Number.isFinite(raw) ? clamp(raw, -1, 1) : 0;
}

export function getEffectiveTimingWindowMs(rttMs: number): number {
  const halfRtt = Math.min(GAME_CONFIG.hitting.maxRttCompensationMs, Math.max(0, rttMs) * 0.5);
  return GAME_CONFIG.hitting.baseTimingWindowMs + halfRtt;
}

export function evaluateTiming(
  offsetMs: number,
  rttMs = 0,
): { valid: boolean; label: TimingLabel; normalized: number; quality: number } {
  const windowMs = getEffectiveTimingWindowMs(rttMs);
  if (Math.abs(offsetMs) > windowMs) {
    return {
      valid: false,
      label: 'MISS',
      normalized: clamp(offsetMs / windowMs, -1.5, 1.5),
      quality: 0,
    };
  }
  const normalized = clamp(offsetMs / windowMs, -1, 1);
  const absNorm = Math.abs(normalized);
  if (Math.abs(offsetMs) <= GAME_CONFIG.hitting.perfectWindowMs) {
    return { valid: true, label: 'PERFECT', normalized, quality: 1 - absNorm * 0.15 };
  }
  return {
    valid: true,
    label: offsetMs < 0 ? 'EARLY' : 'LATE',
    normalized,
    quality: clamp(1 - absNorm * 0.55, 0.25, 0.92),
  };
}

/**
 * Deterministic weighted-score shot classifier across all 10 shots.
 * Uses independent features (power, lift, ball height, net distance, volley context)
 * so overlapping gestures never accidentally swallow one another:
 * - Strong forward upward topspin beats lob.
 * - Downward slice near net beats volley and dink.
 * - Explicit swing.shotHint (other than 'auto') is always honored.
 * Never reads or alters horizontal aimX.
 */
export function classifyShotType(
  swing: SwingEvent,
  ballHeight: number,
  playerDistFromNet: number,
  isServe = false,
  isVolley = false,
): ShotType {
  if (isServe) return 'serve';

  if (swing.shotHint && swing.shotHint !== 'auto') {
    return swing.shotHint;
  }

  const h = GAME_CONFIG.hitting;
  const pwr = clamp(swing.power, 0, 1);
  const lift = clamp(swing.lift, -1, 1);

  const scores: Record<Exclude<ShotType, 'serve'>, number> = {
    drive: -10,
    topspin: -10,
    slice: -10,
    lob: -10,
    dink: -10,
    drop: -10,
    volley: -10,
    bandeja: -10,
    smash: -10,
  };

  // Drive: balanced level-to-mild forward stroke (reliable baseline fallback).
  scores.drive =
    0.52 +
    (pwr >= 0.34 ? 0.28 : (pwr - 0.34) * 1.4) +
    clamp(1 - Math.abs(lift) / 0.34, -0.5, 0.42) * 0.55;

  // Smash: elevated contact + high power + strong downward chop.
  if (ballHeight >= h.smashMinBallHeight && pwr >= h.smashMinPower && lift <= h.smashMaxLift) {
    scores.smash = 1.65 + (pwr - h.smashMinPower) * 1.8 + (-lift - Math.abs(h.smashMaxLift)) * 1.1;
  }

  // Bandeja: elevated contact + controlled overhead slice power.
  if (
    ballHeight >= h.bandejaMinBallHeight &&
    pwr >= h.bandejaMinPower &&
    pwr <= h.bandejaMaxPower &&
    lift <= h.bandejaMaxLift
  ) {
    scores.bandeja =
      1.32 +
      (1 - Math.abs(pwr - 0.56) / 0.26) * 0.35 +
      clamp((-lift - 0.2) * 1.2, 0, 0.5);
  }

  // Lob: strong upward intent, distinguished from aggressive forward topspin!
  if (pwr >= h.lobMinPower && lift >= h.lobMinLift) {
    const highPowerPenalty = pwr >= 0.72 && lift < 0.72 ? (pwr - 0.65) * 2.1 : 0;
    const ultraHighBonus = lift >= 0.66 ? 0.55 : 0;
    scores.lob =
      0.85 +
      (lift - h.lobMinLift) * 2.25 +
      (pwr < 0.68 ? 0.35 : 0) +
      ultraHighBonus -
      highPowerPenalty;
  }

  // Topspin: upward brushing combined with forward drive power.
  if (pwr >= h.topspinMinPower && lift >= h.topspinMinLift) {
    const gentleLobPenalty = lift >= 0.68 && pwr < 0.58 ? 0.65 : 0;
    scores.topspin =
      0.92 +
      (pwr - h.topspinMinPower) * 1.35 +
      clamp(1 - Math.abs(lift - 0.42) / 0.42, 0, 1) * 0.48 -
      gentleLobPenalty;
  }

  // Slice: deliberate downward chopping/brushing stroke (must not be swallowed by volley or dink).
  if (lift <= h.sliceMaxLift && scores.smash < 0 && (pwr <= h.sliceMaxPower || ballHeight < h.smashMinBallHeight)) {
    const softBonus = pwr >= 0.22 && pwr <= 0.76 ? 0.25 : 0.05;
    scores.slice = 1.05 + (-lift - Math.abs(h.sliceMaxLift)) * 2.0 + softBonus;
  }

  // Volley: airborne compact punch near the net (only wins for relatively level strokes).
  if (isVolley && playerDistFromNet <= h.volleyMaxDistFromNet && pwr >= h.volleyMinPower && Math.abs(lift) < 0.28) {
    scores.volley =
      1.12 +
      clamp(1 - Math.abs(lift) / 0.24, -0.3, 0.45) * 0.65 +
      (pwr >= 0.42 && pwr <= 0.85 ? 0.22 : 0);
  }

  // Dink: gentle neutral/upward touch near the kitchen.
  if (pwr <= h.dinkMaxPower && playerDistFromNet <= h.dinkMaxDistFromNet && lift > -0.18) {
    scores.dink = 1.15 + (h.dinkMaxPower - pwr) * 1.9 + clamp(lift + 0.05, 0, 0.4) * 0.35;
  }

  // Drop: gentle reset shot from mid/back court.
  if (pwr <= h.dropMaxPower && playerDistFromNet > h.dropMinDistFromNet && lift >= -0.12) {
    scores.drop = 1.12 + (h.dropMaxPower - pwr) * 1.85 + clamp(lift + 0.05, 0, 0.45) * 0.4;
  }

  // Deterministic tie-breaking order
  const priority: Array<Exclude<ShotType, 'serve'>> = [
    'smash',
    'bandeja',
    'topspin',
    'lob',
    'slice',
    'volley',
    'dink',
    'drop',
    'drive',
  ];
  let best: Exclude<ShotType, 'serve'> = 'drive';
  let bestScore = scores.drive;
  for (const kind of priority) {
    if (scores[kind] > bestScore + 1e-6) {
      best = kind;
      bestScore = scores[kind];
    }
  }
  return best;
}

/** Shared intent extraction across Match, Tutorial, Wall Rally, and Sensor Test Lab. */
export function buildShotIntent(params: {
  swing: SwingEvent;
  ballHeight: number;
  playerDistFromNet: number;
  isServe?: boolean;
  isVolley?: boolean;
  aimOverrideX?: number;
  timingQuality?: number;
  superShot?: boolean;
  characterSuperShot?: ShotType;
}): ShotIntent {
  const {
    swing,
    ballHeight,
    playerDistFromNet,
    isServe = false,
    isVolley = false,
    aimOverrideX,
    timingQuality = 1,
    superShot = false,
    characterSuperShot,
  } = params;

  const shotType =
    superShot && characterSuperShot && !isServe
      ? characterSuperShot
      : classifyShotType(swing, ballHeight, playerDistFromNet, isServe, isVolley);

  return {
    aimX: getSwingAimX(swing, aimOverrideX),
    power: clamp(Number.isFinite(swing.power) ? swing.power : 0.4, 0.08, 1),
    lift: clamp(Number.isFinite(swing.lift) ? swing.lift : 0, -1, 1),
    spinIntent: clamp(Number.isFinite(swing.spinIntent ?? 0) ? (swing.spinIntent ?? 0) : 0, -1, 1),
    shotType,
    timingQuality: clamp(timingQuality, 0, 1),
  };
}

function computeShotSpin(params: {
  intent: ShotIntent;
  worldSign: 1 | -1;
  aimConfidence?: number;
  spinMult: number;
  superShot: boolean;
}): { topspin: number; sidespin: number } {
  const { intent, worldSign, aimConfidence, spinMult, superShot } = params;
  const profile = GAME_CONFIG.hitting.shots[intent.shotType];
  const superSpin = superShot ? GAME_CONFIG.superShot.spinMultiplier : 1;

  const liftAdj =
    intent.shotType === 'topspin'
      ? 1 + clamp(intent.lift, 0, 0.6) * 0.25
      : intent.shotType === 'slice' || intent.shotType === 'bandeja'
        ? 1 + clamp(-intent.lift, 0, 0.6) * 0.25
        : 1;

  const topspinBase =
    intent.shotType === 'dink' || intent.shotType === 'drop'
      ? profile.defaultSpinTop
      : profile.defaultSpinTop * (0.65 + intent.power * 0.45) * liftAdj;

  // Off-centre contact transfers less rotation. Keep the spin axis under player control.
  const transfer = 1 - (1-intent.timingQuality) * (0.22+0.24*intent.power);
  const topspin = clamp(
    topspinBase * spinMult * superSpin * transfer,
    GAME_CONFIG.spin.maxBackspin * spinMult * superSpin,
    GAME_CONFIG.spin.maxTopspin * spinMult * superSpin,
  );

  // Decoupled sidespin: driven EXCLUSIVELY by explicit spinIntent (NEVER aimX or forehand/backhand!).
  const confScale = aimConfidence !== undefined && Number.isFinite(aimConfidence) ? clamp(aimConfidence, 0.25, 1) : 1;
  const maxShotSide = GAME_CONFIG.spin.shotSideSpinMax[intent.shotType];
  const maxGlobalSide = GAME_CONFIG.spin.maxSidespin * spinMult * superSpin;
  const playerSidespin = intent.spinIntent * maxShotSide * confScale * spinMult * superSpin * transfer;
  const sidespin = clamp(playerSidespin * worldSign, -maxGlobalSide, maxGlobalSide);

  return { topspin, sidespin };
}

function computeFlightTimeSec(shotType: ShotType, horizDist: number, pwr: number): number {
  const profile = GAME_CONFIG.hitting.shots[shotType];
  const speedBlend = profile.minSpeed + (profile.maxSpeed - profile.minSpeed) * pwr;
  let flightTimeSec = clamp(horizDist / Math.max(3.5, speedBlend), 0.36, 1.9);

  switch (shotType) {
    case 'lob':
      flightTimeSec = clamp(horizDist / 6.3, 1.42, 2.02);
      break;
    case 'drop':
      flightTimeSec = clamp(horizDist / 6.0, 1.05, 1.55);
      break;
    case 'dink':
      flightTimeSec = clamp(horizDist / 4.6, 0.72, 1.15);
      break;
    case 'topspin':
      flightTimeSec = clamp(horizDist / (10.5 + pwr * 4.5), 0.72, 1.12);
      break;
    case 'slice':
      flightTimeSec = clamp(horizDist / (9.2 + pwr * 3.8), 0.72, 1.24);
      break;
    case 'bandeja':
      flightTimeSec = clamp(horizDist / (10.2 + pwr * 3.0), 0.68, 1.02);
      break;
    case 'volley':
      flightTimeSec = clamp(horizDist / (11.5 + pwr * 4.5), 0.42, 0.85);
      break;
    case 'smash':
      flightTimeSec = clamp(horizDist / (15.5 + pwr * 5.0), 0.36, 0.68);
      break;
    case 'serve':
      flightTimeSec = clamp(horizDist / (8.4 + pwr * 2.4), 0.92, 1.38);
      break;
    case 'drive':
    default:
      if (pwr < 0.35) flightTimeSec = Math.max(flightTimeSec, 1.05);
      break;
  }
  return flightTimeSec;
}

export interface PlannedShot {
  shotType: ShotType;
  target: Vec3;
  velocity: Vec3;
  topspin: number;
  sidespin: number;
  timingLabel: TimingLabel;
  /** Diagnostic fields used by DebugView, Test Lab, and automated tests. */
  aimInput: number;
  intendedTargetX: number;
  intendedTargetZ: number;
  aimAssistDeltaX: number;
  predictedLanding: Vec3;
  landingErrorM: number;
  converged: boolean;
  hitNet: boolean;
  netClearanceM: number;
  shotIntent: ShotIntent;
  timingQuality: number;
}

/**
 * Plans shot landing target, shot type, spin, and ballistic launch velocity.
 * Human players get strict direct horizontal aiming (player-relative -> world X) with ZERO timing-induced reversal.
 * CPU opponents pass `isCpu: true` to preserve tactical placement and genuine forced unforced errors.
 */
export function planShot(params: {
  hitter: PlayerSlot;
  ballPos: Vec3;
  swing: SwingEvent;
  timingOffsetMs: number;
  rttMs?: number;
  isServe?: boolean;
  isVolley?: boolean;
  serveSide?: CourtSide;
  aimOverrideX?: number;
  comebackSmash?:boolean;
  characterStats?: Pick<CharacterProfile, 'powerMult' | 'spinMult' | 'touchPrecision' | 'superShot'>;
  superShot?: boolean;
  /** True only for CPU opponents allowing tactical wide/unforced error targeting. */
  isCpu?: boolean;
  /** When true (e.g., CPU forced unforced error), disables line-snapping aim assist so the shot can truly go OUT. */
  disableAimAssist?: boolean;
  /** Live arena glass walls mode passed into trajectory solver validation. */
  glassWalls?: boolean;
}): PlannedShot {
  const {
    hitter,
    ballPos,
    swing,
    timingOffsetMs,
    rttMs = 0,
    isServe = false,
    isVolley = false,
    characterStats,
    superShot = false,
    isCpu = false,
    disableAimAssist = false,
    glassWalls = false,
  } = params;
  const court = GAME_CONFIG.court;
  const h = GAME_CONFIG.hitting;
  const worldSign = playerAimToWorldSign(hitter);
  const powerMult = characterStats?.powerMult ?? 1.0;
  const spinMult = characterStats?.spinMult ?? 1.0;
  const touchMult = characterStats?.touchPrecision ?? 1.0;

  const timing = evaluateTiming(timingOffsetMs, rttMs);
  const playerDistFromNet = Math.abs(ballPos.z);

  // Explicit aim override REPLACES derived motion aim (never adds on top of it!).
  const allowWideError = disableAimAssist;
  const rawAimInput = params.aimOverrideX ?? swing.aimX ?? swing.faceAngle;
  const aimInput = Number.isFinite(rawAimInput)
    ? clamp(rawAimInput, allowWideError ? -1.45 : -1, allowWideError ? 1.45 : 1)
    : 0;

  const shotIntent = buildShotIntent({
    swing,
    ballHeight: ballPos.y,
    playerDistFromNet,
    isServe,
    isVolley,
    aimOverrideX: clamp(aimInput, -1, 1),
    timingQuality: isServe ? 1 : timing.quality,
    superShot,
    characterSuperShot: characterStats?.superShot,
  });
  const shotType = shotIntent.shotType;
  const profile = h.shots[shotType];
  const pwr = shotIntent.power;

  const targetHalfSign = -getPlayerHalfSignZ(hitter);
  const safeHalfWidth = isCpu || disableAimAssist ? court.halfWidth - .34
    : court.halfWidth * GAME_CONFIG.aiming.maxTargetFraction;

  let rawTargetX = 0;
  let targetX = 0;
  let targetAbsZ = 4.2;

  if (isServe) {
    const serveSide = params.serveSide ?? 'right';
    const receiver: PlayerSlot = hitter === 1 ? 2 : 1;
    const boxSignX = getServiceBoxSignX(receiver, serveSide);
    const boxCenterX = boxSignX * (court.halfWidth * 0.5);
    const lateralShift = clamp(aimInput, -1, 1) * (court.halfWidth * (isCpu ? .32 : .44)) * worldSign;
    rawTargetX = boxCenterX + lateralShift;
    targetX = rawTargetX;
    targetAbsZ = court.kitchenDepth + 0.85 + pwr * 3.0;
    if (isCpu && disableAimAssist) {
      // A mishit still has to clear the net and bounce before the rules call it.
      targetAbsZ = court.kitchenDepth - 0.25;
    } else if (!disableAimAssist) {
      targetX =
        boxSignX > 0
          ? clamp(targetX, 0.36, safeHalfWidth)
          : clamp(targetX, -safeHalfWidth, -0.36);
      targetAbsZ = clamp(targetAbsZ, court.kitchenDepth + 0.55, court.halfLength - 0.42);
    }
  } else {
    // Direct normalized player-relative aim mapping:
    // ZERO timing-based horizontal reversal, ZERO ball-position cross-court override!
    rawTargetX = aimInput * safeHalfWidth * worldSign;

    // Distinct tactical depth per shot type
    switch (shotType) {
      case 'dink':
        targetAbsZ = 0.82 + pwr * 1.35;
        break;
      case 'drop':
        targetAbsZ = 1.05 + pwr * 1.25;
        break;
      case 'volley':
        targetAbsZ = 2.6 + pwr * 2.5;
        break;
      case 'slice':
        targetAbsZ = 3.2 + pwr * 2.8;
        break;
      case 'topspin':
        targetAbsZ = 3.6 + pwr * 2.7;
        break;
      case 'bandeja':
        targetAbsZ = 4.6 + pwr * 1.65;
        break;
      case 'lob':
        targetAbsZ = 4.4 + pwr * 2.0;
        break;
      case 'smash':
        targetAbsZ = 3.1 + pwr * 2.85;
        break;
      case 'drive':
      default:
        targetAbsZ = 2.25 + pwr * 3.95;
        break;
    }

    // Contact quality modestly affects depth (early/late sits slightly shorter or deeper), never direction sign!
    if (!isCpu && timing.valid) {
      const qualityDepthShift = (1 - timing.quality) * (timing.normalized < 0 ? -0.35 : 0.45);
      targetAbsZ = Math.max(0.7, targetAbsZ + qualityDepthShift);
    }

    const assistedX = clamp(rawTargetX, -safeHalfWidth, safeHalfWidth);
    const assistedZ =
      shotType === 'dink' || shotType === 'drop'
        ? clamp(targetAbsZ, 0.72, court.kitchenDepth - 0.14)
        : clamp(targetAbsZ, court.kitchenDepth + 0.42, court.halfLength - 0.36);

    const assistEff = disableAimAssist ? 0 : Math.min(0.95, h.aimAssistStrength * touchMult);
    if (disableAimAssist) {
      targetX = rawTargetX;
    } else {
      targetX = rawTargetX + (assistedX - rawTargetX) * assistEff;
      targetAbsZ = targetAbsZ + (assistedZ - targetAbsZ) * assistEff;
    }
  }

  if(!isCpu && !isServe && !superShot && timing.valid) {
    // Early contact opens the angle. Late contact narrows it. Never reverse aim.
    const offCenter = (1-timing.quality) / Math.max(.8,touchMult);
    const pace = pwr*pwr;
    const brush = clamp(shotIntent.lift,0,.6);
    // Keep the endpoints fixed, even when contact is late.
    targetX *= 1 - timing.normalized * offCenter * (.08+.28*pace) * (1-Math.abs(aimInput));
    if(shotType==='topspin') targetAbsZ += pace*((.32-brush)*.52 + offCenter*.52);
    if(shotType==='slice') targetAbsZ += pace*(.22 + offCenter*.42);
    if(shotType==='drive') targetAbsZ += pace*clamp(shotIntent.lift,-.25,.25)*.5;
  }
  if (!superShot && !isCpu && !disableAimAssist && shotType !== 'drop' && shotType !== 'dink') {
    // Apply the baseline margin after spin and timing. Only excess power
    // can spend that margin, so a late, ordinary swing stays playable.
    targetAbsZ = Math.min(targetAbsZ, court.halfLength - .38);
    const excess = Math.max(0,pwr-h.powerRiskStart) / (1-h.powerRiskStart);
    const timingCost = isServe ? 0 : 1-timing.quality;
    // A shallow upward flick can classify as topspin at high speed.
    // Only a deliberate brush supplies enough dip to protect the baseline.
    const brushControl=swing.shotHint && swing.shotHint!=='auto' ? 1
      : clamp((shotIntent.lift-.24)/.16,0,1);
    const carry = shotType === 'drive' ? 1.36 + timingCost*4.2
      : shotType === 'topspin' ? .23 + timingCost*.18 + 1.05*(1-brushControl)
      : shotType === 'volley' ? 2.08 + timingCost*.4
      : shotType === 'smash' || shotType === 'bandeja' ? .48 + timingCost*.32
      : 1.17 + timingCost*.55;
    targetAbsZ += excess*excess*carry;
  }
  // The AI's long-error branch used to aim short of the baseline.
  if (isCpu && disableAimAssist && !isServe && pwr >= 0.99) {
    targetAbsZ = court.halfLength + 0.48;
  }

  const target: Vec3 = {
    x: targetX,
    y: GAME_CONFIG.ball.radius,
    z: targetHalfSign * targetAbsZ,
  };

  const horizDist = Math.hypot(target.x - ballPos.x, target.z - ballPos.z);
  const flightTimeSec = computeFlightTimeSec(shotType, horizDist, pwr);
  const { topspin, sidespin } = computeShotSpin({
    intent: shotIntent,
    worldSign,
    aimConfidence: isCpu ? 1 : swing.aimConfidence,
    spinMult,
    superShot,
  });

  const effectiveSpeedBoost = powerMult * (params.comebackSmash && shotType==='smash'?1.08:1) * (superShot ? GAME_CONFIG.superShot.speedMultiplier : 1);
  let finalFlightT = clamp(
    flightTimeSec / Math.max(0.85, effectiveSpeedBoost),
    GAME_CONFIG.solver.minFlightTimeSec,
    GAME_CONFIG.solver.maxFlightTimeSec,
  );
  const desiredClearance = profile.targetClearanceM;
  const maxArcH = profile.maxArcHeightM;
  const stepOptions: StepOptions = glassWalls ? { glassWalls: true } : {};

  let sol: BallisticSolution = solveBallisticSolution(
    ballPos,
    target,
    finalFlightT,
    topspin,
    sidespin,
    stepOptions,
  );
  let netClearanceM = 0;

  for (let pass = 0; pass < GAME_CONFIG.solver.clearancePasses; pass++) {
    const sim = createBallState(ballPos);
    sim.active = true;
    sim.vel = { ...sol.velocity };
    sim.topspin = topspin;
    sim.sidespin = sidespin;

    let cleared = true;
    let peakY = ballPos.y;
    let measuredClearance = -1;
    const dt = GAME_CONFIG.ball.fixedDt;
    const maxSteps = Math.ceil((finalFlightT + 0.6) / dt);
    for (let s = 0; s < maxSteps; s++) {
      const prevZ = sim.pos.z;
      const { events } = stepBallPhysics(sim, dt, { wallMode: true, wallZ: -999 });
      if (sim.pos.y > peakY) peakY = sim.pos.y;
      if ((prevZ > 0 && sim.pos.z <= 0) || (prevZ < 0 && sim.pos.z >= 0)) {
        const netTop = getNetHeightAt(sim.pos.x) + GAME_CONFIG.ball.radius;
        measuredClearance = sim.pos.y - netTop;
        if (measuredClearance < desiredClearance) cleared = false;
        break;
      }
      if (events.some((e) => e.type === 'ground_bounce')) {
        cleared = false;
        break;
      }
    }
    netClearanceM = measuredClearance;

    const arcExceeded = peakY > maxArcH + 0.65 && shotType !== 'lob';
    if ((cleared && !sol.hitNet && !arcExceeded) || finalFlightT >= GAME_CONFIG.solver.maxFlightTimeSec) {
      break;
    }
    if (!cleared || sol.hitNet) {
      finalFlightT = Math.min(GAME_CONFIG.solver.maxFlightTimeSec, finalFlightT + 0.12);
    } else if (arcExceeded) {
      finalFlightT = Math.max(GAME_CONFIG.solver.minFlightTimeSec, finalFlightT - 0.08);
    }
    sol = solveBallisticSolution(ballPos, target, finalFlightT, topspin, sidespin, stepOptions);
  }

  return {
    shotType,
    target,
    velocity: sol.velocity,
    topspin,
    sidespin,
    timingLabel: isServe ? 'PERFECT' : timing.label,
    aimInput,
    intendedTargetX: rawTargetX,
    intendedTargetZ: target.z,
    aimAssistDeltaX: Math.round((target.x - rawTargetX) * 1000) / 1000,
    predictedLanding: sol.predictedLanding,
    landingErrorM: sol.landingErrorM,
    converged: sol.converged,
    hitNet: sol.hitNet,
    netClearanceM: Math.round(netClearanceM * 1000) / 1000,
    shotIntent,
    timingQuality: isServe ? 1 : timing.quality,
  };
}

/**
 * Unified Wall Rally shot planner reusing the EXACT same aimX, classification, and spin logic as Match mode,
 * solving the wall impact target with drag, gravity, and Magnus spin via `solveWallSolution`.
 */
export function planWallShot(params: {
  ballPos: Vec3;
  swing: SwingEvent;
  timingOffsetMs: number;
  rttMs?: number;
  aimOverrideX?: number;
  characterStats?: Pick<CharacterProfile, 'powerMult' | 'spinMult' | 'touchPrecision' | 'superShot'>;
  superShot?: boolean;
  wallZ?: number;
}): PlannedShot {
  const {
    ballPos,
    swing,
    timingOffsetMs,
    rttMs = 0,
    characterStats,
    superShot = false,
    wallZ = GAME_CONFIG.wallRally.wallZ,
  } = params;
  const court = GAME_CONFIG.court;
  const wr = GAME_CONFIG.wallRally;
  const worldSign = playerAimToWorldSign(1);
  const powerMult = characterStats?.powerMult ?? 1.0;
  const spinMult = characterStats?.spinMult ?? 1.0;

  const timing = evaluateTiming(timingOffsetMs, rttMs);
  const aimInput = getSwingAimX(swing, params.aimOverrideX);
  const shotIntent = buildShotIntent({
    swing,
    ballHeight: ballPos.y,
    playerDistFromNet: Math.abs(ballPos.z),
    isServe: false,
    isVolley: ballPos.y > 0.72 && Math.abs(ballPos.z) < 4.6,
    aimOverrideX: aimInput,
    timingQuality: timing.quality,
    superShot,
    characterSuperShot: characterStats?.superShot,
  });

  const safeHalfWidth = court.halfWidth * GAME_CONFIG.aiming.maxTargetFraction;
  const rawTargetX = aimInput * safeHalfWidth * worldSign;
  const targetX = clamp(rawTargetX, -safeHalfWidth, safeHalfWidth);
  const targetY = clamp(
    wr.targetMinY + 0.48 + shotIntent.lift * 0.65,
    wr.targetMinY,
    wr.targetMaxY,
  );
  const target: Vec3 = { x: targetX, y: targetY, z: wallZ + GAME_CONFIG.ball.radius };

  const { topspin, sidespin } = computeShotSpin({
    intent: shotIntent,
    worldSign,
    aimConfidence: swing.aimConfidence,
    spinMult,
    superShot,
  });

  const dist = Math.hypot(target.x - ballPos.x, target.z - ballPos.z);
  const speed = (6.8 + shotIntent.power * 8.6) * powerMult * (superShot ? GAME_CONFIG.superShot.speedMultiplier : 1);
  const flightTimeSec = clamp(dist / Math.max(4.5, speed), 0.34, 1.35);
  const sol = solveWallSolution(ballPos, target, flightTimeSec, topspin, sidespin, wallZ);

  return {
    shotType: shotIntent.shotType,
    target,
    velocity: sol.velocity,
    topspin,
    sidespin,
    timingLabel: timing.label,
    aimInput,
    intendedTargetX: rawTargetX,
    intendedTargetZ: target.z,
    aimAssistDeltaX: Math.round((target.x - rawTargetX) * 1000) / 1000,
    predictedLanding: sol.predictedLanding,
    landingErrorM: sol.landingErrorM,
    converged: sol.converged,
    hitNet: false,
    netClearanceM: target.y,
    shotIntent,
    timingQuality: timing.quality,
  };
}
