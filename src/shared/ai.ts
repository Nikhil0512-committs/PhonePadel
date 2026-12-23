import { GAME_CONFIG } from './config.js';
import type { BallState } from './physics.js';
import type { RulesState } from './rules.js';
import { getServeSide } from './rules.js';
import type { Difficulty, SwingEvent, Vec3 } from './types.js';

export interface AiDecision {
  swing: SwingEvent;
  timingOffsetMs: number;
  aimOverrideX: number;
  /** True when the CPU commits a genuine unforced error (wide/long OUT). */
  forceError?: boolean;
}

/**
 * Pure CPU opponent that obeys the exact same rules as the human player
 * and varies reaction delay, move speed, aim error, shot selection, and mistake rate.
 */
export function computeCpuServe(
  difficulty: Difficulty,
  rules: RulesState,
  rng: () => number = Math.random,
): AiDecision {
  const cfg = GAME_CONFIG.ai[difficulty];
  const errX = (rng() * 2 - 1) * cfg.aimErrorM * 0.55;
  // Occasional realistic serve mistake on easier difficulties
  const willFaultShort = rng() < cfg.mistakeChance * 0.25;
  const power = willFaultShort ? 0.14 : 0.48 + rng() * 0.22 * cfg.powerScale;

  return {
    swing: {
      seq: 0,
      time: Date.now(),
      power,
      side: getServeSide(rules) === 'right' ? 'forehand' : 'backhand',
      aimX: Math.max(-0.6, Math.min(0.6, errX * 0.45)),
      faceAngle: Math.max(-0.6, Math.min(0.6, errX * 0.45)),
      lift: 0.18, // underhand serve
      spinIntent: 0,
      aimConfidence: 1,
      source: 'ai',
    },
    forceError: willFaultShort,
    timingOffsetMs: 0,
    aimOverrideX: Math.max(-0.65, Math.min(0.65, errX * 0.4)),
  };
}

/**
 * Chooses a return shot for the CPU when the ball is in its strike zone.
 */
export function computeCpuReturn(
  difficulty: Difficulty,
  ball: BallState,
  cpuPos: Vec3,
  humanPos: Vec3,
  rng: () => number = Math.random,
  isVolley = false,
): AiDecision {
  const cfg = GAME_CONFIG.ai[difficulty];
  const isHighBall = ball.pos.y >= GAME_CONFIG.hitting.bandejaMinBallHeight;
  const nearKitchen = Math.abs(cpuPos.z) <= GAME_CONFIG.hitting.dinkMaxDistFromNet;

  let power = 0.52 * cfg.powerScale + 0.18;
  let lift = 0.04;
  let shotHint: SwingEvent['shotHint'] = 'auto';

  const roll = rng();
  if (isHighBall && roll < cfg.smashAggression * 0.65) {
    power = 0.78 + rng() * 0.18;
    lift = -0.5;
    shotHint = 'smash';
  } else if (isHighBall && roll < cfg.smashAggression) {
    // Classic padel bandeja slice to keep pressure deep!
    power = 0.58 + rng() * 0.12;
    lift = -0.3;
    shotHint = 'bandeja';
  } else if (isVolley && nearKitchen && roll < 0.68) {
    power = 0.6 + rng() * 0.2;
    lift = -0.05;
    shotHint = 'volley';
  } else if (nearKitchen && roll < cfg.dinkPreference + 0.18) {
    power = 0.28 + rng() * 0.12;
    lift = 0.16;
    shotHint = 'dink';
  } else if (!nearKitchen && (Math.abs(humanPos.z) < 3.6 ? roll < 0.42 : roll < 0.2)) {
    // Mix in real lobs so the human player gets genuine Smash & Bandeja overhead opportunities!
    power = 0.56 + rng() * 0.14;
    lift = 0.6;
    shotHint = 'lob';
  } else if (!nearKitchen && roll < 0.34) {
    power = 0.36;
    lift = 0.22;
    shotHint = 'drop';
  } else if (roll < 0.58) {
    power = Math.min(0.9, 0.52 + rng() * 0.32 * cfg.powerScale);
    lift = 0.3;
    shotHint = 'topspin';
  } else if (roll < 0.8) {
    power = Math.min(0.76, 0.45 + rng() * 0.28 * cfg.powerScale);
    lift = -0.22;
    shotHint = 'slice';
  } else {
    power = Math.min(0.9, 0.48 + rng() * 0.35 * cfg.powerScale);
    lift = 0.08 + (rng() - 0.5) * 0.12;
    shotHint = 'drive';
  }

  // Convert world X target sign (away from human) into CPU (Player 2) player-relative aimX.
  // P2 faces +Z, so P2's right is world -X (playerAimToWorldSign(2) = -1).
  const awayFromHumanWorldSign = humanPos.x >= 0 ? -1 : 1;
  const awayFromHumanCpuSign = -awayFromHumanWorldSign;
  const aimError = (rng() * 2 - 1) * cfg.aimErrorM * 0.48;
  // Don't snipe corners mercilessly on Easy/Medium; leave playable replies so rallies feel fun!
  const cornerSpread = difficulty === 'easy' ? 0.18 : difficulty === 'medium' ? 0.32 : 0.52;
  let aimOverrideX = Math.max(-0.85, Math.min(0.85, awayFromHumanCpuSign * cornerSpread + aimError));
  let forceError = false;

  let timingOffsetMs = (rng() * 2 - 1) * cfg.timingJitterMs;
  if (rng() < cfg.mistakeChance) {
    forceError = true;
    if (rng() < 0.55) {
      // Wide unforced error outside sideline
      timingOffsetMs = (rng() < 0.5 ? -1 : 1) * GAME_CONFIG.hitting.baseTimingWindowMs * 0.9;
      aimOverrideX = (rng() < 0.5 ? -1 : 1) * 1.28;
    } else {
      // Long unforced error past baseline
      power = 0.995;
      timingOffsetMs = GAME_CONFIG.hitting.baseTimingWindowMs * 0.96;
    }
  }

  // Easier opponents keep more balls central and leave time to recover.
  if (!forceError) {
    if (difficulty === 'easy') {
      aimOverrideX *= .68;
      power *= .85;
    } else if (difficulty === 'medium') {
      aimOverrideX *= .88;
      power *= .94;
    } else if (difficulty === 'hard') {
      power = Math.min(.96,power*1.08);
    }
  }
  const side = ball.pos.x <= cpuPos.x ? 'forehand' : 'backhand';

  const aimVal = Math.max(-0.85, Math.min(0.85, forceError ? aimOverrideX * 0.6 : aimError * 0.45));
  return {
    swing: {
      seq: 0,
      time: Date.now(),
      power,
      side,
      aimX: aimVal,
      faceAngle: aimVal,
      lift,
      spinIntent: shotHint === 'slice' || shotHint === 'bandeja' ? (side === 'forehand' ? 0.25 : -0.25) : 0,
      aimConfidence: 1,
      shotHint,
      source: 'ai',
    },
    timingOffsetMs,
    aimOverrideX,
    forceError,
  };
}
