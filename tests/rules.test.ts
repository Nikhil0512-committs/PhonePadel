import { describe, expect, it } from 'vitest';
import { GAME_CONFIG } from '../src/shared/config.js';
import {
  VolleyMomentum,
  awardFault,
  awardGlassFault,
  awardNetFault,
  checkHitLegality,
  checkServeAttempt,
  checkServeLanding,
  createRulesState,
  describePointOutcome,
  getServeSide,
  isInBounds,
  isStandingInKitchen,
  processGroundBounce,
  recordLegalHit,
  recordServe,
} from '../src/shared/rules.js';

describe('pickleball rules', () => {
  it('serves from right when score is even and left when odd', () => {
    const s = createRulesState(1);
    expect(getServeSide(s)).toBe('right');
    s.p1 = 1;
    expect(getServeSide(s)).toBe('left');
    s.p1 = 2;
    expect(getServeSide(s)).toBe('right');
    s.server = 2;
    s.p2 = 3;
    expect(getServeSide(s)).toBe('left');
  });

  it('uses side-out scoring: only the server scores', () => {
    const s = createRulesState(1);
    // Receiver faults -> server scores and keeps serve
    const o1 = awardFault(s, 2, 'Fault: out of bounds');
    expect(o1.scored).toBe(true);
    expect(s.p1).toBe(1);
    expect(s.p2).toBe(0);
    expect(s.server).toBe(1);

    // Server faults -> side-out, NO point scored
    const o2 = awardFault(s, 1, 'Fault: ball hit the net');
    expect(o2.scored).toBe(false);
    expect(s.p1).toBe(1);
    expect(s.p2).toBe(0);
    expect(s.server).toBe(2);

    // Now P2 serves and P1 faults -> P2 scores
    const o3 = awardFault(s, 1, 'Fault: ball bounced twice');
    expect(o3.scored).toBe(true);
    expect(s.p2).toBe(1);
    expect(s.server).toBe(2);
  });

  it('enforces first to 11, win by 2', () => {
    const s = createRulesState(1);
    s.p1 = 10;
    s.p2 = 10;
    awardFault(s, 2, 'Fault: out of bounds');
    expect(s.p1).toBe(11);
    expect(s.winner).toBeUndefined(); // need win by 2

    awardFault(s, 2, 'Fault: out of bounds');
    expect(s.p1).toBe(12);
    expect(s.winner).toBe(1);
  });

  it('supports custom winning scoreline (e.g. first to 5, win by 2)', () => {
    const s = createRulesState(1, 5);
    s.p1 = 4;
    s.p2 = 4;
    awardFault(s, 2, 'Fault: out of bounds');
    expect(s.p1).toBe(5);
    expect(s.winner).toBeUndefined(); // must win by 2

    awardFault(s, 2, 'Fault: out of bounds');
    expect(s.p1).toBe(6);
    expect(s.winner).toBe(1);
  });

  it('validates diagonal serve box and treats kitchen line as short', () => {
    // P1 serves from RIGHT (+X) -> must land in P2's RIGHT (-X), past -kitchenDepth
    expect(checkServeLanding(1, 'right', { x: -1.4, y: 0, z: -4.2 }).ok).toBe(true);

    // Kitchen line itself counts as short (fault!)
    const onKitchenLine = checkServeLanding(1, 'right', {
      x: -1.4,
      y: 0,
      z: -GAME_CONFIG.court.kitchenDepth,
    });
    expect(onKitchenLine.ok).toBe(false);
    if (!onKitchenLine.ok) {
      expect(onKitchenLine.reason.toLowerCase()).toContain('kitchen');
    }

    // Wrong diagonal box
    const wrongBox = checkServeLanding(1, 'right', { x: 1.5, y: 0, z: -4.2 });
    expect(wrongBox.ok).toBe(false);

    // Odd serve (LEFT) -> lands in +X box
    expect(checkServeLanding(1, 'left', { x: 1.2, y: 0, z: -5.0 }).ok).toBe(true);

    // Wide and long serves
    expect(checkServeLanding(1, 'right', { x: -3.5, y: 0, z: -4.0 }).ok).toBe(false);
    expect(checkServeLanding(1, 'right', { x: -1.5, y: 0, z: -7.1 }).ok).toBe(false);
  });

  it('supports forgiving underhand serve warning vs strict fault toggle', () => {
    const forgiving = checkServeAttempt(1, 7.0, -0.5, false);
    expect(forgiving.ok).toBe(true);
    if (forgiving.ok) expect(forgiving.warning).toBeTruthy();

    const strict = checkServeAttempt(1, 7.0, -0.5, true);
    expect(strict.ok).toBe(false);
    if (!strict.ok) expect(strict.reason.toLowerCase()).toContain('underhand');

    // Foot fault behind baseline
    const footFault = checkServeAttempt(1, 5.2, 0.2, false);
    expect(footFault.ok).toBe(false);
  });

  it('enforces the two-bounce rule on serve and return', () => {
    const s = createRulesState(1);
    recordServe(s);
    // Receiver tries to volley serve before it bounces -> FAULT
    const volleyServe = checkHitLegality(s, 2, -4.0, false);
    expect(volleyServe.ok).toBe(false);
    if (!volleyServe.ok) expect(volleyServe.reason.toLowerCase()).toContain('serve bounce');

    // Receiver hits after bounce -> LEGAL
    expect(checkHitLegality(s, 2, -4.0, true).ok).toBe(true);
    recordLegalHit(s, 2);

    // Server tries to volley the return (3rd shot) before it bounces -> FAULT
    const volleyReturn = checkHitLegality(s, 1, 4.0, false);
    expect(volleyReturn.ok).toBe(false);
    if (!volleyReturn.ok) expect(volleyReturn.reason.toLowerCase()).toContain('two-bounce');

    // After return bounces -> LEGAL
    expect(checkHitLegality(s, 1, 4.0, true).ok).toBe(true);
  });

  it('forbids volleying inside the kitchen (including kitchen line)', () => {
    const s = createRulesState(1);
    recordServe(s);
    recordLegalHit(s, 2);
    recordLegalHit(s, 1); // now shot 3+

    expect(isStandingInKitchen(GAME_CONFIG.court.kitchenDepth, 1)).toBe(true);
    expect(isStandingInKitchen(GAME_CONFIG.court.kitchenDepth + 0.5, 1)).toBe(false);

    const nvzFault = checkHitLegality(s, 1, 1.8, false);
    expect(nvzFault.ok).toBe(false);
    if (!nvzFault.ok) expect(nvzFault.reason.toLowerCase()).toContain('kitchen');

    // Reaching into kitchen when ball HAS bounced is legal
    expect(checkHitLegality(s, 1, 1.8, true).ok).toBe(true);
  });

  it('handles out-of-bounds, line-in, net fault, and double-bounce calls', () => {
    expect(isInBounds(GAME_CONFIG.court.halfWidth, 3.0)).toBe(true); // line counts as IN
    expect(isInBounds(GAME_CONFIG.court.halfWidth + 0.25, 3.0)).toBe(false);

    const s = createRulesState(1);
    recordServe(s);
    // Good diagonal serve bounce
    expect(processGroundBounce(s, { x: -1.4, y: 0, z: -4.2 })).toBeNull();
    // Second bounce on receiver's side -> fault on receiver, P1 scores!
    const dbl = processGroundBounce(s, { x: -1.6, y: 0, z: -5.0 });
    expect(dbl).not.toBeNull();
    expect(dbl?.faultBy).toBe(2);
    expect(dbl?.scored).toBe(true);
    expect(dbl?.reason.toLowerCase()).toContain('twice');

    // Net fault
    const s2 = createRulesState(1);
    recordServe(s2);
    const netOut = awardNetFault(s2);
    expect(netOut?.faultBy).toBe(1);
    expect(netOut?.reason.toLowerCase()).toContain('net');

    // Glass wall on-the-fly fault (Padel Glass Walls mode)
    const s3 = createRulesState(1);
    recordServe(s3);
    const glassOut = awardGlassFault(s3);
    expect(glassOut?.faultBy).toBe(1);
    expect(glassOut?.reason.toLowerCase()).toContain('glass');
  });

  it('formats point vs side-out vs fault banners per player perspective', () => {
    const s = createRulesState(1);
    recordServe(s);
    expect(processGroundBounce(s, { x: -1.4, y: 0, z: -4.2 })).toBeNull();
    // P1 hits a clean winner that bounces twice on P2's side while P1 is serving
    const dbl = processGroundBounce(s, { x: -1.4, y: 0, z: -4.8 });
    expect(dbl).not.toBeNull();
    if (!dbl) return;

    const p1View = describePointOutcome(dbl, 1);
    expect(p1View.tone).toBe('point');
    expect(p1View.headline).toContain('POINT');
    expect(p1View.detail.toLowerCase()).not.toContain('fault');

    const p2View = describePointOutcome(dbl, 2);
    expect(p2View.tone).toBe('fault');
    expect(p2View.headline).toBe('POINT LOST');

    // Now P2 wins while P1 was serving -> SIDE OUT (no point scored!)
    const sideOut = awardFault(s, 1, 'Out of bounds');
    const p1SideOut = describePointOutcome(sideOut, 1);
    expect(p1SideOut.tone).toBe('fault');
    expect(p1SideOut.headline).toContain('SIDE OUT');

    const p2SideOut = describePointOutcome(sideOut, 2);
    expect(p1SideOut.headline).toContain('NO POINT');
    expect(p2SideOut.headline).toContain('NO POINT');
    expect(p2SideOut.tone).toBe('sideout');
    expect(p2SideOut.headline).toContain('YOUR SERVE');
    expect(p2SideOut.detail.toLowerCase()).not.toContain('fault');
  });
});

it('judges where the ball touches the ground and includes the painted centerline',()=>{
  const {halfWidth,halfLength,kitchenDepth,lineWidth}=GAME_CONFIG.court;
  expect(isInBounds(halfWidth,halfLength)).toBe(true);
  expect(isInBounds(halfWidth+.005,halfLength)).toBe(false);
  expect(checkServeLanding(1,'right',{x:lineWidth/2,y:0,z:-4}).ok).toBe(true);
  expect(checkServeLanding(1,'right',{x:lineWidth/2+.001,y:0,z:-4}).ok).toBe(false);
  expect(checkServeLanding(2,'right',{x:1,y:0,z:kitchenDepth+.005}).ok).toBe(true);
});

it('faults downward volley serves, baseline contact and incorrect service positions',()=>{
  expect(checkServeAttempt(1,7,-.01).ok).toBe(false);
  expect(checkServeAttempt(2,-GAME_CONFIG.court.halfLength,.2).ok).toBe(false);
  expect(checkServeAttempt(1,7,.2,true,{x:-1,side:'right'}).ok).toBe(false);
  expect(checkServeAttempt(2,-7,.2,true,{x:-3.2,side:'right'}).ok).toBe(false);
  expect(checkServeAttempt(2,-7,.2,true,{x:-1,side:'right'}).ok).toBe(true);
});

it('tracks forward momentum per player until stopping, with no restriction on ground strokes',()=>{
  const m=new VolleyMomentum();
  m.contact(0,true,true);
  m.contact(1,false,true);
  expect(m.step(1,1,2.3,2)).toBe(false);
  expect(m.step(0,1,2.5,2.3)).toBe(false);
  expect(m.step(0,1,2.3,2.1)).toBe(true);
  m.contact(2,true,true);
  expect(m.step(2,2,-2.5,-2.5)).toBe(false);
  expect(m.step(2,2,-2.5,-2)).toBe(false);
});
