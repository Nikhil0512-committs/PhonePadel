import { GAME_CONFIG } from './config.js';
import type { CourtSide, PlayerSlot, Vec3 } from './types.js';

export type PointOutcome =
  | {
      type: 'point';
      winner: PlayerSlot;
      /** True when the server won the rally and scores a point; false on side-out. */
      scored: boolean;
      faultBy: PlayerSlot;
      reason: string;
    };

export interface RulesState {
  p1: number;
  p2: number;
  server: PlayerSlot;
  pointsToWin: number;
  winner?: PlayerSlot;
  /** Number of clean shots completed in the current rally (serve = 1, return = 2, third shot = 3...). */
  shotCountInRally: number;
  /** Last player who struck the ball cleanly. */
  lastHitter: PlayerSlot | null;
  /** Bounces recorded on the receiving side since the last hit. */
  bouncesSinceLastHit: number;
  /** Whether the ball has bounced on the receiver's side for the active shot. */
  bouncedInOpponentHalf: boolean;
  /** True while waiting for the server to start the point. */
  awaitingServe: boolean;
  rallyCount: number;
  longestRally: number;
}

export function createRulesState(
  startingServer: PlayerSlot = 1,
  pointsToWin: number = GAME_CONFIG.rules.pointsToWin,
): RulesState {
  return {
    p1: 0,
    p2: 0,
    server: startingServer,
    pointsToWin,
    winner: undefined,
    shotCountInRally: 0,
    lastHitter: null,
    bouncesSinceLastHit: 0,
    bouncedInOpponentHalf: false,
    awaitingServe: true,
    rallyCount: 0,
    longestRally: 0,
  };
}

export function getServerScore(state: RulesState): number {
  return state.server === 1 ? state.p1 : state.p2;
}

/**
 * Even server score -> serve from RIGHT (deuce) box; odd -> LEFT (ad) box.
 */
export function getServeSide(state: RulesState): CourtSide {
  return getServerScore(state) % 2 === 0 ? 'right' : 'left';
}

export function getOpponent(player: PlayerSlot): PlayerSlot {
  return player === 1 ? 2 : 1;
}

/**
 * Returns the sign of the Z coordinate belonging to a player's half of the court.
 * P1 = +Z (near camera), P2 = -Z (far side).
 */
export function getPlayerHalfSignZ(player: PlayerSlot): 1 | -1 {
  return player === 1 ? 1 : -1;
}

/**
 * Returns the X sign of a player's RIGHT or LEFT service box when facing the net.
 */
export function getServiceBoxSignX(player: PlayerSlot, side: CourtSide): 1 | -1 {
  // P1 faces -Z: right is +X, left is -X.
  // P2 faces +Z: right is -X, left is +X.
  if (player === 1) return side === 'right' ? 1 : -1;
  return side === 'right' ? -1 : 1;
}

/**
 * Recommended standing position for the server behind the baseline on the correct side.
 */
export function getServeSpot(state: RulesState): Vec3 {
  const halfZ = GAME_CONFIG.court.halfLength;
  const side = getServeSide(state);
  const zSign = getPlayerHalfSignZ(state.server);
  const xSign = getServiceBoxSignX(state.server, side);
  return {
    x: xSign * (GAME_CONFIG.court.halfWidth * 0.5),
    y: 0,
    z: zSign * (halfZ + 0.55),
  };
}

/**
 * Returns true if the ball position is inside the player's own half (Z sign matches).
 */
export function isInPlayerHalf(z: number, player: PlayerSlot): boolean {
  return player === 1 ? z > 0 : z < 0;
}

/**
 * Returns true if a landing coordinate (x, z) is inside the full singles court (lines count as IN).
 */
export function isInBounds(x: number, z: number): boolean {
  const { halfWidth, halfLength, lineTouchTolerance } = GAME_CONFIG.court;
  return (
    Math.abs(x) <= halfWidth + lineTouchTolerance &&
    Math.abs(z) <= halfLength + lineTouchTolerance
  );
}

/**
 * Returns true if a player's foot position (x, z) is standing inside the non-volley zone (kitchen).
 * In pickleball, touching the kitchen line counts as IN the kitchen.
 */
export function isStandingInKitchen(z: number, player: PlayerSlot): boolean {
  const depth = GAME_CONFIG.court.kitchenDepth;
  const margin = GAME_CONFIG.rules.playerFootMargin;
  if (player === 1) {
    return z >= -0.05 && z <= depth + margin;
  }
  return z <= 0.05 && z >= -(depth + margin);
}

/**
 * Checks whether a served ball landed in the correct diagonal service box.
 * Kitchen line counts as SHORT (fault). Centerline, sideline, and baseline count as IN.
 */
export function checkServeLanding(
  server: PlayerSlot,
  serveSide: CourtSide,
  landing: Vec3,
): { ok: true } | { ok: false; reason: string } {
  const { halfWidth, halfLength, kitchenDepth, lineTouchTolerance } = GAME_CONFIG.court;
  const targetHalfSign = -getPlayerHalfSignZ(server); // opposite half of court
  const absZ = Math.abs(landing.z);

  // Check wrong half (did not cross net line)
  if (Math.sign(landing.z) !== targetHalfSign && absZ > 0.02) {
    return { ok: false, reason: 'Fault: serve did not clear the net' };
  }

  // Check sideline / baseline out of bounds
  if (Math.abs(landing.x) > halfWidth + lineTouchTolerance) {
    return { ok: false, reason: 'Fault: serve landed wide' };
  }
  if (absZ > halfLength + lineTouchTolerance) {
    return { ok: false, reason: 'Fault: serve landed long' };
  }

  // Kitchen line counts as SHORT on serve (must land strictly past kitchenDepth!)
  if (absZ <= kitchenDepth + lineTouchTolerance) {
    return { ok: false, reason: 'Fault: serve landed short in the kitchen' };
  }

  // Diagonal target box check: serve from server's `serveSide` must land in receiver's `serveSide`.
  const receiver = getOpponent(server);
  const expectedXSign = getServiceBoxSignX(receiver, serveSide);
  // The painted centerline belongs to both service courts.
  const onWrongSideX = landing.x * expectedXSign < -GAME_CONFIG.court.lineWidth / 2 - lineTouchTolerance;
  if (onWrongSideX) {
    return { ok: false, reason: 'Fault: serve landed in the wrong service box' };
  }

  return { ok: true };
}

/**
 * Validates whether a serve attempt complies with position and underhand motion rules.
 */
export function checkServeAttempt(
  server: PlayerSlot,
  playerZ: number,
  lift: number,
  strictUnderhand: boolean = GAME_CONFIG.rules.strictUnderhandFault,
  stance?: { x: number; side: CourtSide },
): { ok: true; warning?: string } | { ok: false; reason: string } {
  const { halfLength } = GAME_CONFIG.court;
  const foot = GAME_CONFIG.rules.playerFootMargin;
  const requiredMinAbsZ = halfLength + foot;
  if (stance) {
    const lateral = stance.x * getServiceBoxSignX(server, stance.side);
    if (lateral <= foot || lateral >= GAME_CONFIG.court.halfWidth - foot) {
      return {ok:false, reason:'Fault: serve from behind the correct service box'};
    }
  }

  if (Math.abs(playerZ) <= requiredMinAbsZ || Math.sign(playerZ) !== getPlayerHalfSignZ(server)) {
    return { ok: false, reason: 'Fault: foot fault on serve — stay behind the baseline' };
  }

  if (lift < GAME_CONFIG.rules.underhandMinLift) {
    if (strictUnderhand) {
      return { ok: false, reason: 'Fault: serve must be hit underhand' };
    }
    return { ok: true, warning: 'Tip: swing upward for an underhand serve' };
  }

  return { ok: true };
}

/**
 * Validates a player hitting the ball during a live rally against:
 * - Two-bounce rule (serve AND return must bounce before being hit)
 * - Non-volley zone (no volley while standing in or on the kitchen line)
 */
export function checkHitLegality(
  state: RulesState,
  hitter: PlayerSlot,
  playerZ: number,
  ballBouncedBeforeHit: boolean,
): { ok: true } | { ok: false; reason: string } {
  // Shot 1 is the serve (handled via checkServeAttempt)
  if (state.shotCountInRally === 1) {
    // Receiver returning the serve: serve MUST bounce first!
    if (!ballBouncedBeforeHit) {
      return { ok: false, reason: 'Fault: let the serve bounce first' };
    }
    return { ok: true };
  }

  if (state.shotCountInRally === 2) {
    // Server hitting the third shot (after the return): return MUST bounce first!
    if (!ballBouncedBeforeHit) {
      return { ok: false, reason: 'Fault: let the return bounce first (two-bounce rule)' };
    }
    return { ok: true };
  }

  // From shot 3 onward, volleys are legal ONLY outside the kitchen.
  if (!ballBouncedBeforeHit && isStandingInKitchen(playerZ, hitter)) {
    return { ok: false, reason: 'Fault: no volley from inside the kitchen' };
  }

  return { ok: true };
}

/**
 * Records a clean serve hit and transitions rally state out of awaitingServe.
 */
export function recordServe(state: RulesState): void {
  state.awaitingServe = false;
  state.shotCountInRally = 1;
  state.lastHitter = state.server;
  state.bouncesSinceLastHit = 0;
  state.bouncedInOpponentHalf = false;
  state.rallyCount = 1;
  if (state.rallyCount > state.longestRally) state.longestRally = state.rallyCount;
}

/**
 * Records a legal return/rally shot by `hitter`.
 */
export function recordLegalHit(state: RulesState, hitter: PlayerSlot): void {
  state.shotCountInRally += 1;
  state.lastHitter = hitter;
  state.bouncesSinceLastHit = 0;
  state.bouncedInOpponentHalf = false;
  state.rallyCount += 1;
  if (state.rallyCount > state.longestRally) state.longestRally = state.rallyCount;
}

/**
 * Processes a ground bounce during a live rally.
 * Returns a PointOutcome if the bounce causes an immediate fault (out, short serve, double bounce).
 */
export function processGroundBounce(state: RulesState, landing: Vec3, serveSide = getServeSide(state)): PointOutcome | null {
  if (state.awaitingServe || !state.lastHitter) return null;

  const hitter = state.lastHitter;
  const receiver = getOpponent(hitter);

  // First bounce after a shot
  if (state.bouncesSinceLastHit === 0) {
    // Ball bounced on hitter's OWN side before clearing the net -> fault on hitter!
    if (!isInPlayerHalf(landing.z, receiver)) {
      return awardFault(state, hitter, 'Ball did not cross the net');
    }

    // Serve landing validation (must land diagonally past kitchen)
    if (state.shotCountInRally === 1) {
      const serveCheck = checkServeLanding(hitter, serveSide, landing);
      if (!serveCheck.ok) {
        return awardFault(state, hitter, serveCheck.reason);
      }
    } else if (!isInBounds(landing.x, landing.z)) {
      const longBy = Math.abs(landing.z) - GAME_CONFIG.court.halfLength;
      return awardFault(state, hitter, longBy > GAME_CONFIG.court.lineTouchTolerance
        ? 'Out of bounds · ' + Math.round(longBy * 100) + ' cm long'
        : 'Out of bounds');
    }

    state.bouncesSinceLastHit = 1;
    state.bouncedInOpponentHalf = true;
    return null;
  }

  // Second bounce without receiver returning -> point/side-out for hitter!
  state.bouncesSinceLastHit += 1;
  return awardFault(state, receiver, 'Ball bounced twice');
}

export function awardNetFault(state: RulesState): PointOutcome | null {
  if (!state.lastHitter) return null;
  return awardFault(state, state.lastHitter, 'Ball hit the net');
}

export function awardGlassFault(state: RulesState): PointOutcome | null {
  if (!state.lastHitter) return null;
  return awardFault(state, state.lastHitter, 'Hit the glass wall on the fly');
}

export type PointBannerTone = 'point' | 'sideout' | 'fault';

/**
 * Formats a point outcome from a specific player's perspective so a player
 * who WON the rally sees Point (+1) / Side Out (Your Serve) instead of "Fault!".
 */
export function describePointOutcome(
  outcome: Pick<PointOutcome, 'winner' | 'scored' | 'faultBy' | 'reason'>,
  viewer: PlayerSlot,
): { headline: string; detail: string; tone: PointBannerTone } {
  const cleanReason = outcome.reason.replace(/^Fault:\s*/i, '').trim();
  const low = cleanReason.toLowerCase();

  if (outcome.winner === viewer) {
    const headline = outcome.scored ? 'POINT! +1' : 'SIDE OUT · YOUR SERVE · NO POINT';
    let detail = cleanReason;
    if (low.includes('bounced twice')) {
      detail = 'Winner — ball bounced twice!';
    } else if (low.includes('out of bounds')) {
      detail = 'Opponent hit out of bounds';
    } else if (low.includes('net')) {
      detail = 'Opponent hit the net';
    } else if (low.includes('glass')) {
      detail = 'Opponent hit the glass on the fly';
    } else if (low.includes('kitchen')) {
      detail = low.includes('serve') ? 'Opponent serve landed short' : 'Opponent kitchen volley fault';
    } else if (low.includes('serve')) {
      detail = `Opponent serve fault (${cleanReason.toLowerCase()})`;
    }
    return {
      headline,
      detail,
      tone: outcome.scored ? 'point' : 'sideout',
    };
  }

  let headline = 'FAULT';
  if (low.includes('bounced twice')) {
    headline = outcome.scored ? 'POINT LOST' : 'SIDE OUT';
  } else if (low.includes('out of bounds') || low.includes('wide') || low.includes('long')) {
    headline = outcome.scored ? 'OUT — POINT LOST' : 'OUT — SIDE OUT';
  } else if (!outcome.scored) {
    headline = 'FAULT — SIDE OUT';
  }
  if(!outcome.scored) headline+=' · NO POINT';
  return { headline, detail: cleanReason, tone: 'fault' };
}

/**
 * Resolves a fault by `faultBy`.
 * Singles side-out scoring:
 * - Only the server can score a point.
 * - If receiver faults, server gets +1 point and keeps serving (switches sides automatically because score parity changed).
 * - If server faults, NO point is scored — side-out passes serve to opponent!
 */
export function awardFault(
  state: RulesState,
  faultBy: PlayerSlot,
  reason: string,
): PointOutcome {
  const winner = getOpponent(faultBy);
  const scored = winner === state.server;

  if (scored) {
    if (winner === 1) state.p1 += 1;
    else state.p2 += 1;
  } else {
    state.server = winner;
  }

  const { winBy } = GAME_CONFIG.rules;
  const maxScore = Math.max(state.p1, state.p2);
  const diff = Math.abs(state.p1 - state.p2);
  if (maxScore >= state.pointsToWin && diff >= winBy) {
    state.winner = state.p1 > state.p2 ? 1 : 2;
  }

  state.awaitingServe = true;
  state.lastHitter = null;
  state.shotCountInRally = 0;
  state.bouncesSinceLastHit = 0;
  state.bouncedInOpponentHalf = false;
  state.rallyCount = 0;

  return {
    type: 'point',
    winner,
    scored,
    faultBy,
    reason,
  };
}

/** A continuous forward run after volley contact ends when the avatar brakes or turns. */
export class VolleyMomentum {
  private advancing = new Set<number>();

  contact(seat: number, volley: boolean, advancing: boolean) {
    if (volley && advancing) this.advancing.add(seat);
    else this.advancing.delete(seat);
  }

  step(seat: number, side: PlayerSlot, previousZ: number, z: number) {
    if (!this.advancing.has(seat)) return false;
    if (Math.abs(z) >= Math.abs(previousZ)) this.advancing.delete(seat);
    return isStandingInKitchen(z, side);
  }
  clear() { this.advancing.clear(); }
}
