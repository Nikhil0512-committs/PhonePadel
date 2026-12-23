import { expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { DoublesGame } from '../server/doublesGame.js';
import { migration } from '../server/accounts.js';
import { Room } from '../server/doubles.js';
import { challengeCleared, saveDoubles } from '../server/doublesResults.js';

const create=(bots=false)=>new DoublesGame({target:5,bots,theme:'sakura',difficulty:'medium'});
const shot={seq:1,time:1,side:'forehand' as const,power:.64,lift:.2,faceAngle:.2};
const advance=(g:DoublesGame,n:number)=>{for(let i=0;i<n;i++)g.step();};

it('only accepts the named server, freezes on pause and rotates sides on points',()=>{
  const g=create();
  g.swing(1,shot);
  advance(g,10);
  expect(g.rules.awaitingServe).toBe(true);
  g.swing(0,shot);
  advance(g,1);
  expect(g.rules.lastHitter).toBe(1);
  g.paused=true;
  const before=JSON.stringify(g.frame());
  advance(g,80);
  expect(JSON.stringify(g.frame())).toBe(before);
  g.paused=false;
  advance(g,600);
  expect([g.rules.p1,g.server,g.receiver,g.frame().right]).toEqual([1,0,3,false]);
  for(let i=0;i<4;i++){g.swing(0,shot);advance(g,600);}
  expect(g.rules.winner).toBe(1);
});

it('uses one opening server then both opposing servers, including left-box service',()=>{
  const g=create();
  for(const [server,next,second] of [[0,2,false],[2,3,true],[3,0,false]] as const){
    g.swing(server,shot);
    g.step();
    g.ball.pos={x:4,y:.06,z:server<2?-4:4};
    g.ball.vel={x:0,y:-2,z:0};
    advance(g,200);
    expect([g.server,g.second,g.rules.p1,g.rules.p2]).toEqual([next,second,0,0]);
  }
});

it('both bots play independently and can finish a match',()=>{
  const rng=vi.spyOn(Math,'random').mockReturnValue(.61);
  try {
    const g=create(true);
    g.swing(0,shot);
    advance(g,1);
    g.ball.pos={x:4,y:.06,z:-4};
    g.ball.vel={x:0,y:-2,z:0};
    advance(g,5000);
    expect(g.rules.winner).toBe(2);
    expect(g.hits[2]).toBe(5);
    const rally=create(true);
    rally.swing(0,shot);
    advance(rally,250);
    expect(rally.hits[2]).toBe(1);
    rally.swing(0,shot);
    rally.swing(1,shot);
    advance(rally,20);
    expect(rally.rules.shotCountInRally).toBeLessThanOrEqual(3);
  } finally {rng.mockRestore();}
});

it('records four perspectives and co-op XP atomically in PostgreSQL',async()=>{
  const db=new PGlite();
  try {
    await db.exec(migration);
    const seats=Array.from({length:4},(_,i)=>({userId:randomUUID(),name:'player'+i,character:'jake' as const,
      hand:'right' as const,ready:true,online:true}));
    for(const s of seats) await db.query("insert into phonepadel.players(id,name,salt,digest) values($1,$2,'a','b')",[s.userId,s.name]);
    for(const bots of [true,false]) {
      const game=create(bots);
      Object.assign(game.rules,{p1:3,p2:5,winner:2});
      expect(await saveDoubles(db,game,seats)).toEqual(bots?[30,30]:[50,50,150,150]);
    }
    expect((await db.query('select count(*)::int n from phonepadel.results where mine=5 and xp=150')).rows).toEqual([{n:2}]);
    const king=new DoublesGame({...create().options,king:true});
    Object.assign(king.rules,{winner:1,p1:5,p2:1});
    expect(await saveDoubles(db,king,seats)).toEqual([150,0,50,0]);
    expect((await db.query('select count(*)::int n from phonepadel.results where rival is not null')).rows).toEqual([{n:2}]);
    const last=new DoublesGame({...create(true).options,stage:2});
    Object.assign(last.rules,{winner:1,p1:5,p2:1});
    last.hits=[4,4,3,3];
    await saveDoubles(db,last,seats);
    expect((await db.query("select count(*)::int n from phonepadel.results where setup->>'stage'='2' and setup->>'cleared'='true'")).rows).toEqual([{n:2}]);
  } finally {await db.close();}
},30000);

it('pauses the serve clock, then applies a single side out on timeout',()=>{
  const g=create();
  advance(g,600);
  g.paused=true;
  advance(g,1300);
  expect(g.server).toBe(0);
  g.paused=false;
  advance(g,601);
  expect(g.server).toBe(2);
  expect(g.second).toBe(false);
  expect(g.frame().notice).toContain('clock');
});

it('penalizes a downward serve and makes the next team start on the right',()=>{
  const g=create();
  g.swing(0,{...shot,lift:-.6});
  g.step();
  expect(g.frame().notice).toContain('underhand');
  expect([g.server,g.frame().right,g.rules.p1,g.rules.p2]).toEqual([2,true,0,0]);
});

it('both co-op bots return their own diagonal serves on Easy',()=>{
  const rng=vi.spyOn(Math,'random').mockReturnValue(.73);
  try {
    for(const odd of [false,true]) {
      const g=new DoublesGame({target:5,bots:true,theme:'sakura',difficulty:'easy'});
      if(odd){
        g.rules.p1=1;
        g.positions[0]!.x*=-1;
        g.positions[1]!.x*=-1;
        g.ball.pos.x=g.positions[0]!.x;
      }
      const receiver=g.receiver;
      g.swing(0,shot);
      advance(g,230);
      expect(g.hits[receiver]).toBe(1);
      expect(g.hits[receiver^1]).toBe(0);
    }
  } finally {rng.mockRestore();}
});

it('keeps spectators off court and uses a single server on every side out',()=>{
  const g=new DoublesGame({...create().options,king:true});
  g.swing(1,shot);g.swing(3,shot);advance(g,10);
  expect(g.rules.awaitingServe).toBe(true);
  g.swing(0,shot);advance(g,600);
  expect([g.rules.p1,g.receiver,g.frame().right]).toEqual([1,2,false]);
  g.swing(0,{...shot,lift:-.8});advance(g,200);
  expect(g.server).toBe(2);
  g.swing(2,{...shot,lift:-.8});advance(g,200);
  expect(g.server).toBe(0);
  expect(g.receiver).toBe(2);
});

it('keeps the King, rotates the queue, retains the host and resets after three crowns',()=>{
  const room=new Room('000001',{...create().options,king:true});
  room.seats=[0,1,2,3].map(i=>({token:String(i),name:String(i),character:'jake',hand:'right',ready:true,online:true}));
  room.startRound();
  for(const winner of [2,1,1] as const) {
    room.game!.rules.winner=winner;
    room.finishRound(room.game!);
    room.startRound();
    expect(room.seats[0]?.name).toBe('2');
    expect(room.seats[room.host]?.name).toBe('0');
    expect(room.game!.server).toBe(2);
  }
  expect(room.crowns).toEqual([0,0,0,0]);
  expect(room.seats.map(s=>s!.name)).toEqual(['2','1','0','3']);
});

it.each([3,5] as const)('alternates doubles openers and stops best of %i at the majority',bestOf=>{
  const room=new Room('000002',{...create().options,bestOf});
  for(let i=0;i<Math.ceil(bestOf/2);i++){
    room.startRound();
    expect(room.game!.server).toBe(i%2*2);
    room.game!.rules.winner=2;
    room.finishRound(room.game!);
    expect(room.series).toEqual([0,i+1]);
  }
  room.startRound();
  expect(room.series).toEqual([0,0]);
});

it('advances the co-op ladder only on a win that meets the objective',()=>{
  const room=new Room('000003',{...create(true).options,stage:0});
  room.startRound();
  for(const [winner,rally,partner,stage] of [[2,6,1,0],[1,2,0,1],[1,3,2,1],[1,4,1,2],[1,6,0,2],[1,6,1,0]] as const) {
    const g=room.game!;
    Object.assign(g.rules,{winner,longestRally:rally});
    g.hits=[1,partner,0,0];
    expect(challengeCleared(g)).toBe(stage!==room.options.stage);
    room.startRound();
    expect(room.options.stage).toBe(stage);
  }
});

it('keeps spectator outages and exits out of live King games',()=>{
  const room=new Room('012300',{...create().options,king:true});
  room.seats=[0,1,2,3].map(i=>({token:String(i),userId:String(i),name:String(i),character:'jake',hand:'right',ready:true,online:true}));
  room.startRound();
  room.crowns[0]=2;
  const g=room.game!;
  room.disconnect(1,0);
  expect(g.paused).toBe(false);
  room.update(601000);
  expect(room.seats[1]).toBeNull();
  expect(room.game).toBe(g);
  expect(room.ranked).toBe(true);
  expect(room.crowns[0]).toBe(2);
  room.disconnect(2,601000);
  expect(g.paused).toBe(true);
});

it('reserves an active seat and preserves completed games after timeout',()=>{
  const room=new Room('012301',{...create().options,bestOf:5});
  room.seats=[0,1,2,3].map(i=>({token:String(i),name:String(i),character:'jake',hand:'right',ready:true,online:true}));
  room.startRound();room.series=[1,2];
  const g=room.game!;
  g.rules.p1=3;
  room.disconnect(2,0);
  room.update(31000);
  expect(room.game?.rules.p1).toBe(3);
  expect(room.game?.paused).toBe(true);
  expect(room.seats[2]?.token).toBe('2');
  room.update(601000);
  expect(room.series).toEqual([1,2]);
  expect(room.seats[2]).toBeNull();
});

it('keeps unlocked co-op stages across a partner change',()=>{
  const room=new Room('012302',{...create(true).options,stage:1});
  room.seats[0]={token:'a',name:'Host',character:'jake',hand:'right',ready:true,online:true};
  room.startRound();
  room.remove(1);
  expect(room.options.stage).toBe(1);
});

it('holds the serve clock for the three-second rules intro on every round',()=>{
  const room=new Room('012303',create(true).options);
  for(let round=0;round<2;round++){
    room.startRound();
    const game=room.game!;
    const seconds=game.frame().serveSeconds;
    room.update(room.introEnd-1);
    expect(game.time).toBe(0);
    expect(game.frame().serveSeconds).toBe(seconds);
    room.update(room.introEnd+50);
    expect(game.time).toBeGreaterThan(0);
    expect(game.time).toBeLessThanOrEqual(.051);
  }
});
