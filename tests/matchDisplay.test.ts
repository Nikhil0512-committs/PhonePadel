import { mastery } from '../src/shared/progression';
import { it, expect } from 'vitest';
import { rallyStatus, unlockHint } from '../src/ui/matchDisplay';

it('shows remaining XP until the next unlock',()=>{
  expect(unlockHint(240)).toContain('Marcus · 60 XP left');
  expect(unlockHint(300)).toContain('Kai · 300 XP left');
  expect(unlockHint(0)).toContain('Ryan · 100 XP left');
  expect(unlockHint(1500)).toContain('Nia · 500 XP left');
  expect(unlockHint(2600)).toContain('Zane · 700 XP left');
  expect(unlockHint(3300)).toContain('Aria · 800 XP left');
  expect(unlockHint(4100)).toContain('Rex · 900 XP left');
  expect(unlockHint(5000)).toContain('Full roster unlocked');
});

it('tracks consecutive hits and caps the meter at Blazing',()=>{
  const at=(n:number)=>rallyStatus({p1:0,p2:0},1,11,n);
  expect(at(0).meter).toContain('width:0%');
  expect(at(4).label).toBe('');
  expect(at(5).label).toBe('On Fire');
  expect(at(10).label).toBe('Blazing');
  expect(at(15).meter).toContain('width:100%');
});

it('requires serve and a winning margin for match point',()=>{
  expect(rallyStatus({p1:10,p2:9},2,11,0).label).toBe('');
  expect(rallyStatus({p1:10,p2:10},1,11,0).label).toBe('');
  expect(rallyStatus({p1:10,p2:11},2,11,5).label).toBe('Match Point · On Fire');
  expect(rallyStatus({p1:6,p2:3},1,7,0).label).toBe('Match Point');
  expect(rallyStatus({p1:7,p2:3},1,7,0,true).label).toBe('');
});

it('unlocks character celebrations and gear at lifetime win milestones',()=>{
  expect([0,2,3,4,5,9,10,60].map(w=>mastery(w).tier)).toEqual([0,0,1,1,2,2,3,3]);
  expect(mastery(5).celebration).toBe('Victory jump');
  expect(mastery(10).celebration).toBe('Victory spin');
});
