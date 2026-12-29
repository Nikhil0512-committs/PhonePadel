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

it('slows every character progressively down to a walk, then recovers',()=>{
  for(const {id} of GAME_CONFIG.characters) {
    const m=new Stamina(id);
    let last=1;
    for(let i=1;i<=10;i++) {
      m.rally(m.max*.1/.65,0);
      expect(m.speedFactor).toBeLessThanOrEqual(last);
      if(i===5) expect(m.speedFactor).toBeLessThan(.87);
      if(i===8) expect(m.speedFactor).toBeLessThan(.55);
      last=m.speedFactor;
    }
    expect(m.percent).toBe(0);
    expect(last).toBeCloseTo(.2);
    m.rest(1);
    expect(m.speedFactor).toBeGreaterThan(last);
  }
});

it('limits fatigue, restores energy between points and retains match wear',()=>{
  const m=new Stamina('jake');
  m.contact(.8);
  expect(m.speedFactor).toBe(1);
  m.rally(4,11);
  m.rest(4);
  expect(m.percent).toBeLessThan(100);
  m.rally(120,500);
  expect(m.percent).toBe(0);
  expect(m.speedFactor).toBeCloseTo(.2);
  m.rest(1);
  expect(m.percent).toBe(5);
  m.rest(60);
  expect(m.percent).toBe(11);
  expect(new Stamina('jake').percent).toBe(100);
});

it('accelerates both players progressively and scales their first steps with fatigue',()=>{
  const speeds=(tired:boolean)=>{
    const stamina={1:new Stamina('jake'),2:new Stamina('ryan')};
    if(tired) for(const m of Object.values(stamina)) m.rally(90,220);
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
  for(let i=0;i<2;i++) expect(tired[i]).toBeCloseTo(fresh[i]!*.2);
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
  for(const player of [basic,elite])player.rally(15,60);
  expect(elite.percent-basic.percent).toBeGreaterThan(20);
  expect(elite.speedFactor-basic.speedFactor).toBeGreaterThan(.18);
});

it('starts with two picks, grants sweet savings and uses character passives',()=>{
  expect(Object.keys(unlockXP).filter(k=>unlockXP[k as keyof typeof unlockXP]===0)).toEqual(['jake','maya']);
  const normal=new Stamina('ryan'),sweet=new Stamina('ryan'),kai=new Stamina('kai'),axel=new Stamina('axel');
  for(let i=0;i<8;i++){normal.contact(.9,'drive');sweet.contact(.9,'drive',true);}
  expect(sweet.percent).toBeGreaterThan(normal.percent+7);
  const baseline=new Stamina('kai');
  for(let i=0;i<10;i++){kai.contact(.9,'volley');baseline.contact(.9,'drive');}
  expect(kai.percent).toBeGreaterThan(baseline.percent);
  axel.rally(axel.max*.7/.65,0);
  expect(axel.percent).toBe(30);
  const before=axel.percent;
  for(let i=0;i<10;i++)axel.contact(1,'slice');
  expect(before-axel.percent).toBeLessThan(17);
});
