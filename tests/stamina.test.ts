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
    m.endRally();
    m.rest(2);
  }
}

it('keeps reserves through 50 even exceptionally intense rallies',()=>{
  for(const {id} of GAME_CONFIG.characters) {
    const m=new Stamina(id);
    play(m,50,120,500);
    expect(m.percent).toBeGreaterThan(20);
    play(m,90);
    expect(m.percent).toBe(0);
    expect(m.speedFactor).toBeCloseTo(.2,2);
    expect(m.reachFactor).toBeCloseTo(.72,2);
  }
});

it('reaches low energy near rally 60 and caps recovery between points',()=>{
  const m=new Stamina('jake');
  play(m,50);
  expect(m.percent).toBeGreaterThan(25);
  play(m,10);
  expect(m.percent).toBeLessThanOrEqual(22);
  const pace=m.speedFactor;
  m.rest(60);
  expect(m.speedFactor).toBe(pace);
  m.rally(4,8);
  m.endRally();
  const before=m.speedFactor;
  m.rest(2);
  expect(m.speedFactor).toBeGreaterThan(before);
});

it('accelerates both players progressively and scales their first steps with fatigue',()=>{
  const speeds=(tired:boolean)=>{
    const stamina={1:new Stamina('jake'),2:new Stamina('ryan')};
    if(tired) for(const m of Object.values(stamina)) play(m,100);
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

it('separates endurance and pace under identical work',()=>{
  const basic=new Stamina('jake'),elite=new Stamina('axel');
  for(const player of [basic,elite])play(player,55);
  expect(elite.percent-basic.percent).toBeGreaterThan(20);
  expect(elite.speedFactor-basic.speedFactor).toBeGreaterThan(.18);
});

it('starts with two picks, grants sweet savings and uses character passives',()=>{
  expect(Object.keys(unlockXP).filter(k=>unlockXP[k as keyof typeof unlockXP]===0)).toEqual(['jake','maya']);
  const normal=new Stamina('ryan'),sweet=new Stamina('ryan'),kai=new Stamina('kai'),axel=new Stamina('axel');
  const baseline=new Stamina('kai');
  for(let i=0;i<40;i++){
    normal.contact(.9,'drive');sweet.contact(.9,'drive',true);
    kai.contact(.9,'volley');baseline.contact(.9,'drive');
    for(const m of [normal,sweet,kai,baseline]) m.endRally();
  }
  expect(sweet.percent).toBeGreaterThan(normal.percent+5);
  expect(kai.percent).toBeGreaterThan(baseline.percent);
  play(axel,80);
  expect(axel.percent).toBeLessThan(40);
  const before=axel.percent;
  for(let i=0;i<10;i++){axel.contact(1,'slice');axel.endRally();}
  expect(before-axel.percent).toBeLessThanOrEqual(6);
});
