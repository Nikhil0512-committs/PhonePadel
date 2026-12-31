import { introDurationMs, remainingIntro } from '../src/shared/gameIntro.js';
import type { SocketBudget } from './limits.js';
import { randomInt, randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import { GAME_CONFIG } from '../src/shared/config.js';
import type { Member, Options, Lobby } from '../src/shared/doubles.js';
import { validateIncomingMessage } from '../src/shared/protocol.js';
import { courtAvailable } from '../src/shared/progression.js';
import { member as account, type Store } from './accounts.js';
import { cosmeticIds, unlockXP } from '../src/shared/progression.js';
import { formatOf, challenges, seriesWon } from '../src/shared/doubles.js';
import { saveDoubles, challengeCleared } from './doublesResults.js';
import { DoublesGame } from './doublesGame.js';

interface Seat extends Member { userId?: string; reward?: number; socket?: WebSocket; token: string; expires?: number }
const rooms = new Map<string,Room>();
function send(ws: WebSocket, data: object) {
  if (ws.readyState===1) ws.send(JSON.stringify(data));
}
export class Room {
  series:[number,number]=[0,0];
  crowns=[0,0,0,0];
  round=0;
  introEnd=0;
  startRound() {
    const o=this.options, previous=this.game;
    if (o.king && previous?.rules.winner) {
      // Active slots are 0 and 2. First and second in line are slots 1 and 3.
      const winner=previous.rules.winner===1?0:2;
      const order=[winner,3,1,2-winner];
      this.host=order.indexOf(this.host);
      this.seats=order.map(i=>this.seats[i]!);
      this.crowns=order.map(i=>this.crowns[i]!);
      if(Math.max(...this.crowns)>=3) this.crowns.fill(0);
    }
    if(o.stage!==undefined){
      if(previous && challengeCleared(previous)) o.stage=(o.stage+1)%challenges.length;
      const stage=challenges[o.stage]!;
      o.difficulty=stage.difficulty;
      o.theme=stage.theme;
    }
    if(seriesWon(o.bestOf??1,...this.series) || o.bestOf===1) this.series=[0,0];
    o.opener=o.king && previous ? 2 : (this.series[0]+this.series[1])%2===1 ? 2 : 1;
    this.round++;
    this.game=new DoublesGame({...o},this.seats.map(s=>s?.character ?? 'jake'));
    this.seats.forEach((s,i)=>{if(s){s.reward=undefined;s.ready=!s.token || i===this.host;}});
    this.tick=performance.now();
    this.introEnd=this.tick+introDurationMs;
  }
  finishRound(g:DoublesGame) {
    if(!g.rules.winner) return;
    if(this.options.king) this.crowns[g.rules.winner===1?0:2]!++;
    else if((this.options.bestOf??1)>1) this.series[g.rules.winner-1]!++;
  }
  seats: (Seat|null)[] = [null,null,null,null];
  host = 0;
  game?: DoublesGame;
  private tick = performance.now();
  private nextFrame = 0;
  get ranked() {
    const ids=this.seats.filter((s,i)=>s?.token && !this.watching(i)).map(s=>s!.userId);
    if(ids.length!==(this.options.bots || this.options.king?2:4)) return false;
    return ids.every(Boolean) && new Set(ids).size===ids.length;
  }
  constructor(readonly code: string, readonly options: Options, readonly db?: Store) {
    if (options.bots) {
      this.seats[2] = {name:'AI Maya', character:'maya', hand:'right', ready:true, online:true,token:''};
      this.seats[3] = {name:'AI Ryan', character:'ryan', hand:'left', ready:true, online:true,token:''};
    }
  }
  watching(i:number) { return !!this.options.king && i%2===1; }
  disconnect(i:number, now=performance.now()) {
    const s=this.seats[i];
    if(!s?.token) return;
    s.online=false;
    s.socket=undefined;
    s.expires=now+10*60_000;
    if(this.game && !this.game.rules.winner && !this.watching(i)){
      this.game.paused=true;
      this.game.move.fill(0);
    }
    this.sync();
  }
  sync() {
    const seats = this.seats.map(s=> s && ({name:s.name,gear:s.gear,character:s.character,hand:s.hand,ready:s.ready,online:s.online}));
    this.seats.forEach((s,me)=>{
      if (!s?.socket) return;
      send(s.socket,{...this.options,introMs:this.game?remainingIntro(this.introEnd):0,series:this.series,crowns:this.crowns,round:this.round,
        cleared:this.game && challengeCleared(this.game),code:this.code,seats,host:this.host,playing:!!this.game,me,token:s.token,ranked:this.ranked,reward:s.reward} satisfies Lobby);
    });
    this.broadcast();
  }
  broadcast() {
    if (!this.game) return;
    const frame = JSON.stringify(this.game.frame());
    for (const s of this.seats) if (s?.socket?.readyState===1 && s.socket.bufferedAmount<8192) s.socket.send(frame);
  }
  remove(i: number) {
    this.seats[i]=null;
    this.crowns[i]=0;
    // A queue vacancy doesn't affect the live singles game. For a departing
    // competitor keep completed rounds but never give a substitute a partial win.
    if(!this.watching(i)){
      if(this.game && challengeCleared(this.game) && this.options.stage!==undefined) {
        const n=(this.options.stage+1)%challenges.length;
        Object.assign(this.options,{stage:n,difficulty:challenges[n]!.difficulty,theme:challenges[n]!.theme});
      }
      this.game=undefined;
    }
    if (i===this.host) {
      this.host=this.seats.findIndex(s=>s?.token && s.online);
      if(this.host<0) this.host=this.seats.findIndex(s=>!!s?.token);
    }
    if (this.host<0) { rooms.delete(this.code); return; }
    this.seats.forEach((s,j)=>{ if(s) s.ready=!s.token || j===this.host; });
    this.sync();
  }
  update(now: number) {
    this.seats.forEach((s,i)=>{ if (s?.expires && now>s.expires) this.remove(i); });
    const g = this.game;
    this.tick = Math.max(this.tick, now-100);
    if (!g || g.paused || g.rules.winner || now<this.introEnd) { this.tick=now; return; }
    this.tick=Math.max(this.tick,this.introEnd);
    const step = GAME_CONFIG.ball.fixedDt*1000;
    while (this.tick+step<=now) { this.tick+=step; g.step(); }
    if(g.rules.winner) { this.finishRound(g); this.sync(); }
    if (g.rules.winner && this.ranked && this.db) {
      const seats=this.seats.slice() as Seat[];
      void saveDoubles(this.db,g,seats).then(xps=>{
        xps.forEach((xp,i)=>{ if(this.game===g && seats[i]) seats[i]!.reward=xp; });
      }).catch(()=>{ if(this.game===g) seats.forEach(s=>{if(s)s.reward=0;}); })
        .finally(()=>{if(this.game===g) this.sync();});
    }
    if (now>=this.nextFrame || g.rules.winner) {
      this.nextFrame=now+30;
      this.broadcast();
    }
  }
}
setInterval(()=>{ const now=performance.now(); for (const r of rooms.values()) r.update(now); },8).unref();

export function attachDoubles(ws: WebSocket, db?:Store, key?:string,budget?:SocketBudget) {
  const identity=db && key ? account(db,key).catch(()=>undefined) : undefined;
  let joining=false;
  let room: Room|undefined;
  let member: Seat|undefined;
  let count=0, start=performance.now(), alive=true;
  const fail = (error:string)=>send(ws,{error});
  const timer=setInterval(()=>{
    if (!alive || !member) return ws.terminate();
    alive=false;
    ws.ping();
  },10000);
  ws.on('pong',()=>{alive=true;});
  ws.on('close',()=>{
    clearInterval(timer);
    if (!room || !member || member.socket!==ws) return;
    room.disconnect(room.seats.indexOf(member));
  });
  ws.on('error',()=>ws.terminate());
  ws.on('message',async (data,binary)=>{
    if(budget && !budget.frame(Buffer.byteLength(data as Buffer))) return ws.terminate();
    if (performance.now()-start>1000) {count=0;start=performance.now();}
    if (binary || ++count>80 || data.toString().length>2048) return ws.close(1008);
    let m;
    try { m=JSON.parse(data.toString()); } catch { return ws.close(1007); }
    if (!m || typeof m!=='object') return;
    if (!member || !room) {
      if(budget && !budget.room(m.type)) return ws.close(1008,'Too many room attempts');
      if(joining) return;
      joining=true;
      const user=await identity;
      joining=false;
      if(ws.readyState!==1) return;
      if (m.type==='create') {
        if(m.token) return fail('Invalid room request.');
        if (rooms.size>=300) return fail('Server busy. Try again shortly.');
        let code;
        do { code=String(randomInt(100000,1000000)); } while (rooms.has(code));
        const king=m.king===true, challenge=!king && m.challenge===true, bots=!king && (challenge || m.bots===true);
        if(!challenge && typeof m.theme==='string' && !courtAvailable(m.theme,user?.owned)) return fail('Unlock this court in the shop first.');
        room=new Room(code,{king,bots,bestOf:king || bots ? 1 : formatOf(m.bestOf),stage:challenge?0:undefined,
          target:king || challenge ? 5 :GAME_CONFIG.rules.targetScoreOptions.includes(m.target)?m.target:11,
          difficulty:challenge?'easy':['easy','medium','hard'].includes(m.difficulty)?m.difficulty:'medium',
          theme:challenge?'fjord':typeof m.theme==='string' && Object.hasOwn(GAME_CONFIG.themes,m.theme)?m.theme:'sakura'},db);
        rooms.set(code,room);
      } else if (m.type==='join') room=rooms.get(m.code);
      else return;
      if (!room) return fail('Room unavailable. Check the six digits.');
      // Reclaim a disconnected seat on another browser with the same signed-in account.
      const reserved=user?.id ? room.seats.find(s=>s && s.userId===user.id && !s.online) : undefined;
      if (m.token || reserved) {
        member=reserved ?? room.seats.find(s=>s && s.token===m.token && s.userId===user?.id) ?? undefined;
        if (!member) return fail('Seat expired. Join the lobby again.');
        member.socket?.close();
        Object.assign(member,{socket:ws,online:true,expires:undefined});
      } else {
        const i=room.seats.indexOf(null);
        if (i<0 || (room.game && !room.watching(i))) return fail('Room full or match in progress.');
        const character=GAME_CONFIG.characters.find(c=>c.id===m.character)?.id ?? 'jake';
        const name=user?.name;
        member={socket:ws,token:randomUUID(),online:true,ready:i===room.host,name:name||'Player '+(i+1),
          userId:user?.id,gear:cosmeticIds(user?.gear),character:unlockXP[character]<=(user?.xp??0)?character:'jake',hand:m.hand==='left'?'left':'right'};
        room.seats[i]=member;
      }
      room.sync();
      return;
    }
    if (member.socket!==ws) return;
    const i=room.seats.indexOf(member), g=room.game;
    if (m.type==='leave') {room.remove(i);member=undefined;ws.close();return;}
    if (m.type==='hand' && (m.hand==='left'||m.hand==='right')) member.hand=m.hand;
    else if (m.type==='ready' && (!g || g.rules.winner) && i!==room.host) member.ready=!member.ready;
    else if (m.type==='seat' && !g && Number.isInteger(m.seat) && room.seats[m.seat]===null) {
      room.seats[m.seat]=member;
      room.seats[i]=null;
      if (room.host===i) room.host=m.seat;
      else member.ready=false;
    } else if (m.type==='start' && i===room.host && (!g || g.rules.winner) && room.seats.every(s=>s?.online && s.ready)) {
      room.startRound();
    } else if (g && !g.rules.winner && m.type==='pause' && !room.watching(i) &&
      room.seats.every((s,j)=>s?.online || room!.watching(j))) {
      g.paused=!g.paused;
      g.move.fill(0);
    } else if (g && remainingIntro(room.introEnd) && (m.type==='swing' || m.type==='move')) return;
    else if (g && !room.watching(i) && m.type==='swing') {
      const result=validateIncomingMessage(m);
      if (result.ok && result.value.type==='swing') g.swing(i,result.value);
      return;
    } else if (g && !room.watching(i) && m.type==='move' && [-1,0,1].includes(m.dir)) {g.move[i]=m.dir;return;}
    else return;
    room.sync();
  });
}
