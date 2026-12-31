import { Footwork } from '../src/shared/footwork';
import { it,expect } from 'vitest';
import { capacity, Stamina } from '../src/shared/stamina';
import { DoublesGame } from '../server/doublesGame';
import { PhonePadelScreenApp } from '../src/screen/main';
import { validatePeerDataMessage } from '../src/shared/protocol';
import { unlockXP } from '../src/shared/progression';
import { GAME_CONFIG } from '../src/shared/config';

it('charges actual work independently of frame rate and rewards larger reserves',()=>{
  const meters=GAME_CONFIG.characters.map(c=>new Stamina(c.id));
  for (const m of meters) {
    expect(m.percent).toBe(100);
    expect(m.speedFactor).toBe(1);
    m.rally(12,48);
    expect(m.speedFactor).toBeLessThan(1);
  }
  const steps=new Stamina('jake');
  for(let i=0;i<1440;i++) steps.rally(1/120,4/120);
  expect(steps.speedFactor).toBeCloseTo(meters[0]!.speedFactor,8);
  for(const {id} of GAME_CONFIG.characters) {
    for(const other of GAME_CONFIG.characters) {
      if(unlockXP[id]>unlockXP[other.id]) expect(capacity[id]).toBeGreaterThan(capacity[other.id]);
    }
  }
  const rowan=new Stamina('rowan');
  rowan.rally(12,48);
  expect(rowan.speedFactor).toBeGreaterThan(steps.speedFactor);
});

function play(m:Stamina,count:number,seconds=5,metres=9) {
  for(let i=0;i<count;i++){
    m.rally(seconds,metres);
    m.contact(.7,'slice');
    m.contact(.7,'slice');
    m.endRally(i+1);
    m.rest(2);
  }
}

it.each([5,7,11,15,21])('paces effort through a game to %i',target=>{
  const m=new Stamina('jake',target);
  play(m,Math.round(target*.8));
  expect(m.percent).toBeGreaterThanOrEqual(15);
  expect(m.percent).toBeLessThanOrEqual(30);
  expect(m.speedFactor).toBeLessThan(.68);
  expect(m.reachFactor).toBeLessThan(1);
  const finish=new Stamina('jake',target);
  play(finish,target);
  expect(finish.percent).toBeLessThan(10);
});

it('charges side-outs without spending a full point each time or farming rest',()=>{
  const m=new Stamina('jake',11);
  for(let i=0;i<8;i++){
    const start=m.speedFactor;
    m.rally(5,9);
    m.endRally(0);
    const tired=m.speedFactor;
    m.rest(2);
    expect(m.speedFactor).toBeGreaterThan(tired);
    expect(m.speedFactor).toBeLessThan(start);
    const recovered=m.speedFactor;
    m.rest(60);
    expect(m.speedFactor).toBe(recovered);
  }
  expect(m.percent).toBeGreaterThan(80);
  expect(m.percent).toBeLessThan(90);
});

it('limits exhausted speed and reach even for elite characters',()=>{
  for(const {id} of GAME_CONFIG.characters){
    const m=new Stamina(id);
    // Play into deuce so even Rex's 184-point reserve is genuinely empty.
    for(let i=1;i<=17;i++){m.rally(12,48);m.endRally(i);}
    expect(m.percent).toBe(0);
    expect(m.speedFactor).toBeCloseTo(.2);
    expect(m.reachFactor).toBeCloseTo(.72);
  }
});

it('accelerates both players progressively and scales their first steps with fatigue',()=>{
  const speeds=(tired:boolean)=>{
    const stamina={1:new Stamina('jake'),2:new Stamina('ryan')};
    if(tired) for(const m of Object.values(stamina)) {play(m,15);m.rally(3,6);}
    const app=Object.assign(Object.create(PhonePadelScreenApp.prototype),{
      stamina,phase:'match',mode:'match',playerCharacter:'jake',cpuCharacter:'ryan',
      movementMode:'auto',difficulty:'medium',rules:{awaitingServe:false},ball:{active:false},
      p1Pos:{x:2,y:0,z:5},p2Pos:{x:-2,y:0,z:-5},keysDown:new Set(),p1VelX:0,p2VelX:0,
    });
    app.updateAutoMovement(1/60,false);
    return [app.p1Speed,app.p2Speed];
  };
  const fresh=speeds(false), tired=speeds(true);
  expect(fresh[0]).toBeGreaterThan(0);
  expect(fresh[0]).toBeLessThan(GAME_CONFIG.hitting.autoRunSpeedMps);
  for(let i=0;i<2;i++) expect(tired[i]).toBeCloseTo(fresh[i]!*.2,2);
});

it('tracks active doubles seats independently, including bots, and freezes spectators',()=>{
  for(const king of [false,true]){
    const g=new DoublesGame({target:5,bots:!king,king,theme:'sakura',difficulty:'easy'},
      ['jake','marcus','maya','ryan']);
    expect(g.stamina.map(m=>m.max)).toEqual([100,121,105,113]);
    g.swing(0,{seq:1,time:1,power:.64,side:'forehand',faceAngle:.3,lift:.25});
    for(let i=0;i<96;i++)g.step();
    const energy=g.frame().energy!;
    expect(energy[0]).toBeLessThan(100);
    expect(energy[2]).toBeLessThan(100);
    for(const i of [1,3]) expect(energy[i]===100).toBe(king);
    g.paused=true;
    for(let i=0;i<240;i++) g.step();
    expect(g.frame().energy).toEqual(energy);
  }
});

it('validates energy updates without breaking older snapshots',()=>{
  const v={x:0,y:1,z:0};
  function decode(energy:unknown) {
    const result=validatePeerDataMessage({type:'host_snap',seq:1,rallyId:1,ballFlightId:1,
      p1Pos:v,p2Pos:v,p1Speed:0,p2Speed:0,p1VelX:0,p2VelX:0,ballActive:true,ballPos:v,
      ballVel:v,topspin:0,sidespin:0,energy});
    if(!result.ok || result.value.type!=='host_snap') throw Error('invalid snapshot');
    return result.value.energy;
  }
  expect(decode([73,84])).toEqual([73,84]);
  expect(decode([120,-1])).toBeUndefined();
  expect(decode(undefined)).toBeUndefined();
});

it.each([5,7,11,15,21])('gives every higher-tier character more usable energy to %i',target=>{
  const players=GAME_CONFIG.characters.map(c=>new Stamina(c.id,target)).sort((a,b)=>a.max-b.max);
  for(const player of players) play(player,Math.round(target*.8));
  for(let i=1;i<players.length;i++){
    expect(players[i]!.percent).toBeGreaterThan(players[i-1]!.percent);
  }
  const starter=players[0]!,elite=players[players.length-1]!;
  expect(elite.percent-starter.percent).toBeGreaterThan(25);
});

it('separates endurance and pace under identical work',()=>{
  const basic=new Stamina('jake'),elite=new Stamina('axel');
  for(const player of [basic,elite])play(player,10);
  expect(elite.percent-basic.percent).toBeGreaterThan(17);
  expect(elite.speedFactor-basic.speedFactor).toBeGreaterThan(.18);
});

it('starts with two picks, grants sweet savings and uses character passives',()=>{
  expect(Object.keys(unlockXP).filter(k=>unlockXP[k as keyof typeof unlockXP]===0)).toEqual(['jake','maya']);
  const normal=new Stamina('ryan'),sweet=new Stamina('ryan'),kai=new Stamina('kai'),axel=new Stamina('axel');
  const baseline=new Stamina('kai');
  for(let i=0;i<10;i++){
    normal.contact(.9,'drive');sweet.contact(.9,'drive',true);
    kai.contact(.9,'volley');baseline.contact(.9,'drive');
    for(const m of [normal,sweet,kai,baseline]) m.endRally(i+1);
  }
  expect(sweet.percent).toBeGreaterThan(normal.percent+5);
  expect(kai.percent).toBeGreaterThan(baseline.percent);
  play(axel,12);
  expect(axel.percent).toBeLessThan(40);
  const before=axel.percent;
  axel.contact(1,'slice');
  const fresh=new Stamina('axel');
  fresh.contact(1,'slice');
  expect(before-axel.percent).toBeLessThan(100-fresh.percent);
});

it('lets Zane brake faster on reversals while preserving normal forward movement',()=>{
  const reverse=(quick:boolean)=>{
    const stride=new Footwork(),p={x:0,y:0,z:0};
    for(let i=0;i<24;i++)stride.move(p,4,0,6,1/120,quick);
    const first=p.x;
    for(let i=0;i<8;i++)stride.move(p,-4,0,6,1/120,quick);
    return [first,p.x-first] as const;
  };
  expect(reverse(true)[0]).toBe(reverse(false)[0]);
  expect(reverse(true)[1]).toBeLessThan(reverse(false)[1]);
});

it('restores energy for consecutive perfect shots by Aria only within a rally',()=>{
  const m=new Stamina('aria',5);
  m.rally(7,18);m.contact(.75,'drive',true);
  const first=m.speedFactor;
  m.contact(.75,'drive',true);
  expect(m.speedFactor).toBeGreaterThan(first);
  m.endRally(1);
  const next=m.speedFactor;
  m.contact(.75,'drive',true);
  expect(m.speedFactor).toBeLessThan(next);
});

it.each([5,7,11])('keeps draining during a long live rally to %i before any score changes',target=>{
  for(const id of ['jake','rex'] as const){
    const m=new Stamina(id,target);
    for(let segment=0;segment<5;segment++){
      const before=m.percent,pace=m.speedFactor;
      for(let frame=0;frame<360;frame++) m.rally(1/120,3/120);
      expect(m.percent).toBeLessThan(before);
      expect(m.speedFactor).toBeLessThan(pace);
    }
    const live=m.percent;
    m.endRally(0);
    expect(m.percent).toBe(live);
    m.rest(2);
    expect(m.percent).toBeGreaterThan(live);
  }
});

it('charges running and powerful contacts more even late in the same rally',()=>{
  const wait=new Stamina('jake'),run=new Stamina('jake'),drive=new Stamina('jake');
  for(const m of [wait,run,drive]) m.rally(10,30);
  const before=wait.percent;
  wait.rally(3,0);
  run.rally(3,18);
  drive.rally(3,18);
  drive.contact(1,'smash');
  expect(wait.percent).toBeLessThan(before);
  expect(run.percent).toBeLessThan(wait.percent);
  expect(drive.speedFactor).toBeLessThan(run.speedFactor);
});
