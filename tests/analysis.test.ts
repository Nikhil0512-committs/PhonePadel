import {it,expect,vi,afterEach} from 'vitest';
import {MatchAnalysis} from '../src/screen/matchAnalysis';
import {Haptics,patterns,pulse,impact} from '../src/controller/haptics';
import type {Frame} from '../src/shared/doubles';
import type {StateMessage} from '../src/shared/protocol';

afterEach(()=>vi.unstubAllGlobals());
it('normalizes aim, counts just first bounces and excludes serves from sweet spots',()=>{
  const r=new MatchAnalysis();
  for(const seat of [0,2]){
    const sign=seat? -1:1;
    r.hit(seat,'serve',true,55);r.land({x:sign*2,y:0,z:-sign*5},false);
    r.hit(seat,'drive',true,88);r.land({x:sign*2,y:0,z:-sign*5});r.land({x:1,y:0,z:8});
    r.hit(seat,'drop',false);r.endRally();
    expect(r.summary([seat])).toMatchObject({legal:1,faults:1,hits:3,perfect:1,right:1,fastest:88});
    expect(r.summary([seat],'serve')).toMatchObject({perfect:0,hits:1,faults:1});
  }
  expect(r.summary([0]).zones).toEqual(r.summary([2]).zones);
});
it('bounds markers without dropping density history',()=>{
  const r=new MatchAnalysis();
  for(let n=0;n<500;n++){r.hit(0,'slice',true);r.land({x:0,y:0,z:-3});}
  const s=r.summary([0],'return');
  expect(s.points).toHaveLength(150);
  expect(Math.max(...s.zones)).toBe(500);
});
it('matches a doubles bounce to the prior hitter before a simultaneous return',()=>{
  const r=new MatchAnalysis();
  const empty={rules:{p1:0,p2:0},hit:null,bounce:null} as Frame;
  const a={...empty,hit:{id:1,seat:1,shot:'drive',sweet:true}} as Frame;
  const b={...a,hit:{id:2,seat:2,shot:'slice'},bounce:{id:1,pos:{x:1,y:0,z:-6}}} as Frame;
  r.doubles(empty,a);r.doubles(a,b);r.doubles(b,b);
  expect(r.summary([0,1])).toMatchObject({hits:1,perfect:1,legal:1});
  expect(r.summary([2,3])).toMatchObject({hits:1,legal:0});
});
it('keeps timing gaps fixed and prioritizes confirmed contacts',()=>{
  expect(pulse(patterns.perfect,'off')).toEqual([]);
  expect(pulse(patterns.perfect,'strong')[1]).toBe(patterns.perfect[1]);
  expect(impact({type:'feedback',kind:'miss'})).toBe('miss');
  expect(impact({type:'feedback',kind:'hit',shot:'serve',timing:'PERFECT'})).toBe('serve');
  expect(impact({type:'feedback',kind:'hit',shot:'drive',timing:'PERFECT',superShot:true})).toBe('super');
});
it('deduplicates doubles vibrations and safely ignores missing vibration support',()=>{
  const vibrate=vi.fn(()=>true);
  vi.stubGlobal('navigator',{vibrate});vi.stubGlobal('document',{hidden:false});
  const h=new Haptics();
  const s={phase:'match',doubles:true,myTeam:1,rallyCount:3,impact:{id:3,shot:'slice',sweet:false}} as StateMessage;
  h.state(null,s);h.state(s,s);
  expect(vibrate).toHaveBeenCalledExactlyOnceWith(patterns.slice);
  vi.stubGlobal('navigator',{});
  expect(h.play('smash',true)).toBe(false);
});

it('cues both sides once at match point and stays silent at deuce',()=>{
  const vibrate=vi.fn(()=>true);
  vi.stubGlobal('navigator',{vibrate});vi.stubGlobal('document',{hidden:false});
  for(const myTeam of [1,2] as const){
    vibrate.mockClear();
    const h=new Haptics();
    const s={phase:'match',doubles:true,myTeam,rallyCount:0,whoServes:1,
      targetScore:5,score:{p1:4,p2:4}} as StateMessage;
    h.state(null,s);
    expect(vibrate).not.toHaveBeenCalled();
    const next={...s,score:{p1:5,p2:4}};
    h.state(s,next);h.state(next,next);
    expect(vibrate).toHaveBeenCalledExactlyOnceWith(patterns.pressure);
  }
});

it('keeps shot identity on perfect contact and scales pulses with power',()=>{
  const vibrate=vi.fn(()=>true);
  vi.stubGlobal('navigator',{vibrate});vi.stubGlobal('document',{hidden:false});
  const h=new Haptics();
  for(const power of [.3,.9])h.feedback({type:'feedback',kind:'hit',shot:'drive',power,timing:'PERFECT'});
  h.feedback({type:'feedback',kind:'hit',shot:'dink',power:.3,timing:'PERFECT'});
  const pulses=vibrate.mock.calls as unknown as number[][][];
  expect(pulses[0]![0]![0]).toBeLessThan(pulses[1]![0]![0]!);
  expect(pulses[2]![0]![0]).toBeLessThan(pulses[0]![0]![0]!);
  expect(pulses[2]![0]!.length).toBe(3);
});
