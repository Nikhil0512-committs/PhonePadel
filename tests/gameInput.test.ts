import { Stamina } from '../src/shared/stamina';
import { VolleyMomentum } from '../src/shared/rules';
import { describe, expect, it, vi } from 'vitest';
import { PhonePadelScreenApp } from '../src/screen/main';
import { ControllerRtcLink } from '../src/shared/rtcPeer';
import { ScreenPeerLink } from '../src/shared/peerLink';

const swing = {
  seq: 1, time: 200, strikeTime: 100, emitTime: 200,
  power: 0.64, side: 'forehand', faceAngle: 0, lift: 0.08, source: 'sensor',
};

// Exercise the actual game loop handlers without starting WebGL or matchmaking.
function game(slot = 1) {
  const z = slot === 1 ? 5 : -5;
  return Object.assign(Object.create(PhonePadelScreenApp.prototype), {
    momentum:new VolleyMomentum(), phase: 'match', mode: 'online_1v1', difficulty: 'medium',
    rallyId: 1, ballFlightId: 1, rallyHistory: [],
    seenSwingIds: new Set(), seenSwingOrder: [],
    rules: { lastHitter: 3 - slot, shotCountInRally: 1, bouncedInOpponentHalf: false, rallyCount: 1 },
    p1Pos: { x: 0, y: 0, z: 5 }, p2Pos: { x: 0, y: 0, z: -5 },
    ball: { active: true, pos: { x: 0, y: 0.7, z }, vel: { x: 0, y: 1, z: z * 2 }, topspin: 0, sidespin: 0 },
    playerCharacter: 'jake', cpuCharacter: 'maya', superCharge: 0, p2SuperCharge: 0,
    matchStats: { shotCounts: {}, fastestShotKmh: 0, p1Hits: 0, p1PerfectHits: 0 },
    p2Hits: 0, p2PerfectHits: 0, triggerHitJuice: vi.fn(),
    courtScene: { triggerSwingAnim: vi.fn(), setShotColor: vi.fn(), sweetSpot:vi.fn() },
    audio:{playPaddleHit:vi.fn()},
    sendPlayerFeedback: vi.fn(), sendHostBallEvent: vi.fn(), sendHostState: vi.fn(),
    broadcastState: vi.fn(), showShotPopup: vi.fn(),
  });
}

it('signals deliberate exit before closing the guest connection',()=>{
  const guest=game(2);
  guest.isOnlineGuest=true;
  guest.peerTransport={status:'connected',send:vi.fn()};
  guest.leaveOnlineMatch=vi.fn();
  guest.handleMenuAction(1,'quit');
  expect(guest.peerTransport.send).toHaveBeenCalledWith({
    type:'peer_relay',payload:{type:'guest_action',action:'quit'},
  });
  expect(guest.peerTransport.send).toHaveBeenCalledBefore(guest.leaveOnlineMatch);
});

describe('phone inputs', () => {
  it.each([1,2])('keeps diagonal and exhausted swings inside paddle reach for P%i',slot=>{
    const app=game(slot),meter=new Stamina('jake');
    app.stamina={[slot]:meter};
    const p=slot===1?app.p1Pos:app.p2Pos;
    const hit=(x:number,z:number)=>app.measureTimingToAvatar(p,slot,250,{...app.ball.pos,x,z:p.z-z*Math.sign(p.z)}).valid;
    expect(hit(1.2,0)).toBe(true);
    expect(hit(1.2,1.1)).toBe(false);
    expect(hit(0,2.2)).toBe(false);
    for(let i=0;i<11;i++){meter.rally(12,40);meter.endRally(i+1);}
    expect(hit(1.2,0)).toBe(false);
    expect(hit(.4,.45)).toBe(true);
  });

  it('rejects an old contact after an exhausted player has been passed',()=>{
    const app=game(),meter=new Stamina('jake');
    app.stamina={1:meter};
    for(let i=0;i<11;i++){meter.rally(12,40);meter.endRally(i+1);}
    app.rules.bouncedInOpponentHalf=true;
    app.resolveStrikeSnapshot=()=>({avatarPos:app.p1Pos,ballPos:{...app.ball.pos},ballVel:app.ball.vel,usedHistory:true});
    const previous=app.resolveStrikeSnapshot();
    app.resolveStrikeSnapshot=()=>previous;
    app.ball.pos.z=7.2;
    app.handleMatchSwing(1,swing,240);
    expect(app.rules.lastHitter).toBe(2);
    expect(app.sendHostBallEvent).not.toHaveBeenCalled();
  });

  it('filters redundant packets but accepts restarted sequences', () => {
    const app = game();
    expect(app.acceptIncomingSwing(swing)).toBe(true);
    expect(app.acceptIncomingSwing({ ...swing })).toBe(false);
    expect(app.acceptIncomingSwing({ ...swing, time: 42 })).toBe(true);
  });

  it.each([1, 2])('waits for the bounce then uses live contact once for P%i', slot => {
    const app = game(slot);
    app.rules.shotCountInRally = slot;
    app.handleMatchSwing(slot, swing, 80);
    const key = slot === 1 ? 'bufferedSwing' : 'p2BufferedSwing';
    const pending = app[key];
    expect(pending).toBeTruthy();
    app.tryBufferedSwing(slot, false);
    expect(app[key]).toBe(pending);
    app.rules.bouncedInOpponentHalf = true;
    app.resolveStrikeSnapshot = vi.fn();
    app.tryBufferedSwing(slot, false);
    app.tryBufferedSwing(slot, false);
    expect(app.resolveStrikeSnapshot).not.toHaveBeenCalled();
    expect(app.ball.vel.z * app.ball.pos.z).toBeLessThan(0);
    expect(app.sendHostBallEvent).toHaveBeenCalledTimes(1);
  });

  it('expires early swings and never carries them to another flight', () => {
    const app = game();
    app.handleMatchSwing(1, swing, 0);
    app.bufferedSwing.expiresAtMs = -1;
    app.tryBufferedSwing(1, false);
    expect(app.bufferedSwing).toBeNull();
    expect(app.sendPlayerFeedback).toHaveBeenCalledOnce();
    app.handleMatchSwing(1, swing, 0);
    app.bumpBallFlight();
    expect(app.bufferedSwing).toBeNull();
  });

  it('does not strike an outgoing wall shot twice', () => {
    const app = game();
    app.ball.vel.z = -8;
    app.handleWallRallySwing(swing, 0);
    expect(app.ball.vel.z).toBe(-8);
    expect(app.courtScene.triggerSwingAnim).not.toHaveBeenCalled();
  });

  it('holds the contact position after the first bounce', () => {
    const app = game();
    app.keysDown = new Set();
    app.rules.bouncedInOpponentHalf = true;
    app.firstBounceZ = 4.35;
    app.updateAutoMovement(1 / 60, false);
    expect(app.p1Pos.z).toBeCloseTo(5);
  });

  it.each(['move_input', 'guest_move'])('orders all %s transitions', type => {
    const ctrl = { readyState: 'open', send: vi.fn() };
    const fast = { readyState: 'open', send: vi.fn() };
    const proto = type === 'move_input' ? ControllerRtcLink.prototype : ScreenPeerLink.prototype;
    const link = Object.assign(Object.create(proto), { ctrl, fast });
    for (const dir of [-1, 0, 1, 0]) link.send({ type, dir });
    expect(ctrl.send.mock.calls.map(([msg]) => JSON.parse(msg).dir)).toEqual([-1, 0, 1, 0]);
    expect(fast.send).not.toHaveBeenCalled();
  });
});

import { shotPresets } from '../src/shared/shotPresets';
import { predictFirstLanding } from '../src/shared/physics';

it.each(Object.entries(shotPresets))('plays the %s tap preset from either end', (shotHint, preset) => {
  for (const slot of [1, 2]) {
    const app = game(slot);
    app.rules.shotCountInRally = 4;
    app.rules.bouncedInOpponentHalf = shotHint !== 'volley';
    if (shotHint === 'smash' || shotHint === 'bandeja') app.ball.pos.y = 1.9;
    app.handleMatchSwing(slot, { ...swing, ...preset, shotHint, source: 'touch' }, 0);
    if (shotHint !== 'auto') expect(app.courtScene.setShotColor).toHaveBeenCalledWith(shotHint,slot);
    const landing = predictFirstLanding(app.ball);
    expect(landing.found).toBe(true);
    expect(landing.pos.z * app.ball.pos.z).toBeLessThan(0);
  }
});

it.each(Object.entries(shotPresets))('accepts a live %s when network history is too early', (shotHint,preset)=>{
  for(const slot of [1,2]){
    const app=game(slot);
    app.rules.shotCountInRally=4;
    app.rules.bouncedInOpponentHalf=shotHint!=='volley';
    if(shotHint==='bandeja'||shotHint==='smash') app.ball.pos.y=1.9;
    app.resolveStrikeSnapshot=()=>({avatarPos:slot===1?app.p1Pos:app.p2Pos,
      ballPos:{...app.ball.pos,z:slot===1?1:-1},ballVel:app.ball.vel,usedHistory:true});
    app.handleMatchSwing(slot,{...swing,...preset,shotHint},160);
    expect(app.rules.lastHitter).toBe(slot);
    if(shotHint!=='auto') expect(app.courtScene.setShotColor).toHaveBeenCalledWith(shotHint,slot);
    expect(app.sendPlayerFeedback).toHaveBeenCalledOnce();
    const landing=predictFirstLanding(app.ball);
    expect(landing.found && landing.pos.z*app.ball.pos.z<0).toBe(true);
  }
});

it('rewinds the guest by both peer legs and one phone leg',()=>{
  const app=game(2);
  app.peerLink={getRttMs:()=>80};
  const now=vi.spyOn(performance,'now').mockReturnValue(1000);
  try {
    app.recordRallySnapshot(790);
    app.ball.pos.z=-5.2;
    app.recordRallySnapshot(810);
    expect(app.resolveStrikeSnapshot(swing,120,2).ballPos.z).toBeCloseTo(-5.1);
  } finally {now.mockRestore();}
});

it('interpolates phone strike time between same-flight frames without crossing bounces',()=>{
  const app=game();
  const now=vi.spyOn(performance,'now').mockReturnValue(1000);
  try {
    app.recordRallySnapshot(890);
    app.ball.pos.z=5.2;
    app.p1Pos.x=1;
    app.recordRallySnapshot(910);
    const at=app.resolveStrikeSnapshot(swing,0);
    expect(at.ballPos.z).toBeCloseTo(5.1);
    expect(at.avatarPos.x).toBeCloseTo(.5);
    app.rallyHistory[0].ballVel.y=-2;
    expect(app.resolveStrikeSnapshot(swing,0).ballPos.z).toBe(5.2);
  } finally {now.mockRestore();}
});

it('keeps late bounce effects without replaying old ball positions',()=>{
  const app=game(2);
  Object.assign(app,{isOnlineGuest:true,lastAppliedEventSeq:1,lastAppliedSnapSeq:0,
    guestCorrection:{x:0,y:0,z:0},prevBallPos:{...app.ball.pos}});
  app.audio.playBounce=vi.fn();
  app.courtScene.spawnBounceRipple=vi.fn();
  const frame={type:'host_snap',seq:4,eventSeq:2,rallyId:1,ballFlightId:1,
    p1Pos:app.p1Pos,p2Pos:app.p2Pos,ballActive:true,ballPos:{...app.ball.pos},
    ballVel:{...app.ball.vel},topspin:0,sidespin:0};
  app.handlePeerData(frame);
  app.applyGuestBallEvent({seq:2,eventKind:'bounce',active:true,rallyId:1,ballFlightId:1,
    pos:{x:0,y:0,z:-4},vel:frame.ballVel,topspin:0,sidespin:0});
  expect(app.ball.pos.z).toBe(-5);
  expect(app.audio.playBounce).toHaveBeenCalledOnce();
  app.lastAppliedEventSeq=3;
  app.handlePeerData({...frame,seq:5,ballPos:{x:0,y:1,z:-3}});
  expect(app.ball.pos.z).toBe(-5);
});

it.each([true, false])('matches arena scores to viewer order (guest=%s)', guest => {
  const app = game();
  app.isOnlineGuest = guest;
  app.rules.p1 = 8;
  app.rules.p2 = 11;
  app.courtScene.setArenaScoreboard = vi.fn();
  app.syncArenaScoreboard();
  const [, mine, , theirs] = app.courtScene.setArenaScoreboard.mock.calls[0];
  expect([mine, theirs]).toEqual(guest ? [11, 8] : [8, 11]);
});

it('keeps the displayed guest ball continuous during corrections and ignores older flights', () => {
  const app = game();
  app.isOnlineGuest = true;
  app.lastAppliedEventSeq = 1;
  app.lastAppliedSnapSeq = 0;
  app.guestCorrection = { x: 0, y: 0, z: 0 };
  app.prevBallPos = { ...app.ball.pos, z: 4.9 };
  const snap = {
    type: 'host_snap', seq: 1, rallyId: 1, ballFlightId: 1,
    p1Pos: app.p1Pos, p2Pos: app.p2Pos, ballActive: true,
    ballPos: { ...app.ball.pos, z: 5.2 }, ballVel: { ...app.ball.vel },
    topspin: 0, sidespin: 0,
  };
  app.handlePeerData(snap);
  expect(app.ball.pos.z).toBeGreaterThan(5);
  expect(app.ball.pos.z + app.guestCorrection.z).toBeCloseTo(5);
  expect(app.prevBallPos.z + app.guestCorrection.z).toBeCloseTo(4.9);
  app.handlePeerData({ ...snap, seq: 2, ballFlightId: 0, ballActive: false });
  expect(app.ball.active).toBe(true);
});

it('eases a same-flight packet gap but cuts immediately to a new shot',()=>{
  const app=game();
  Object.assign(app,{isOnlineGuest:true,lastAppliedEventSeq:1,lastAppliedSnapSeq:0,
    guestCorrection:{x:0,y:0,z:0},prevBallPos:{...app.ball.pos,z:4.9}});
  const snap={type:'host_snap',seq:1,rallyId:1,ballFlightId:1,
    p1Pos:app.p1Pos,p2Pos:app.p2Pos,ballActive:true,
    ballPos:{...app.ball.pos,z:5.85},ballVel:{...app.ball.vel},topspin:0,sidespin:0};
  app.handlePeerData(snap);
  expect(app.ball.pos.z).toBeCloseTo(5.85);
  expect(app.ball.pos.z+app.guestCorrection.z).toBeCloseTo(5);
  expect(app.prevBallPos.z+app.guestCorrection.z).toBeCloseTo(4.9);
  app.handlePeerData({...snap,seq:2,ballFlightId:2,ballVel:{...snap.ballVel,z:-10}});
  expect(app.guestCorrection.z).toBe(0);
  expect(app.ball.vel.z).toBe(-10);
});

it('retains early LAN candidates and falls back when an open channel loses its route', async () => {
  const addIceCandidate = vi.fn();
  class Peer {
    addIceCandidate = addIceCandidate;
    addEventListener = vi.fn();
    setRemoteDescription = vi.fn();
    createAnswer = async () => ({sdp:'local-answer'});
    setLocalDescription = vi.fn();
  }
  vi.stubGlobal('RTCPeerConnection', Peer);
  try {
    const phone = new ControllerRtcLink({sendSignal:vi.fn(),onState:vi.fn(),onMessage:vi.fn(),onRtt:vi.fn()});
    const candidate = {candidate:'test-local-candidate'};
    await phone.handleIce(candidate);
    await phone.handleOffer('offer');
    expect(addIceCandidate).toHaveBeenCalledWith(candidate);
    const send = vi.fn();
    Object.assign(phone,{pc:{connectionState:'disconnected'}, ctrl:{readyState:'open',send}});
    expect(phone.send({type:'move_input',dir:0})).toBe(false);
    expect(send).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});

it('reuses flight predictions until the next contact or collision',()=>{
  const app=game();
  const first=app.nextLanding(false);
  expect(app.nextLanding(false)).toBe(first);
  app.ball.vel.x=3;
  app.bumpBallFlight();
  const next=app.nextLanding(false);
  expect(next).not.toBe(first);
  expect(next.pos.x).toBeGreaterThan(first.pos.x);
  app.invalidateFlightPrediction();
  expect(app.nextLanding(false)).not.toBe(next);
});

it('requires readiness for host starts and fresh mutual consent for each rematch',()=>{
  const a=game();
  Object.assign(a,{phase:'lobby',guestConnected:true,guestReady:false,p1Ready:false});
  expect(()=>a.startSelectedMode()).not.toThrow();
  expect(a.phase).toBe('lobby');
  a.phase='result';
  a.startSelectedMode=vi.fn();
  a.requestNextGame(2);
  a.requestNextGame(2);
  expect(a.startSelectedMode).not.toHaveBeenCalled();
  a.requestNextGame(1);
  expect(a.startSelectedMode).toHaveBeenCalledOnce();
});

it.each([1,2])('awards a sweet spot once for a legal perfect return by P%i',slot=>{
  const a=game(slot);
  a.rules.bouncedInOpponentHalf=true;
  a.stamina={1:new Stamina('jake'),2:new Stamina('maya')};
  const contact=vi.spyOn(a.stamina[slot],'contact');
  a.handleMatchSwing(slot,swing,0,undefined,true);
  a.handleMatchSwing(slot,swing,0,undefined,true);
  expect(contact).toHaveBeenCalledWith(swing.power,expect.any(String),true);
  expect(contact).toHaveBeenCalledOnce();
  expect(a.courtScene.sweetSpot).toHaveBeenCalledOnce();
  expect(a.audio.playPaddleHit).toHaveBeenCalledOnce();
  expect(a.audio.playPaddleHit).toHaveBeenCalledWith(swing.power,expect.any(String),slot===2,true);
  expect(a.sendHostBallEvent).toHaveBeenCalledWith('hit',expect.objectContaining({timing:'PERFECT'}));
});
