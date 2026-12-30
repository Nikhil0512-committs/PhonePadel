import { Footwork } from '../src/shared/footwork.js';
import { Stamina } from '../src/shared/stamina.js';
import { GAME_CONFIG as cfg } from '../src/shared/config.js';
import { team, type Frame, type Options } from '../src/shared/doubles.js';
import { computeCpuReturn, computeCpuServe } from '../src/shared/ai.js';
import { createBallState, predictFirstLanding, stepBallPhysics } from '../src/shared/physics.js';
import { planShot } from '../src/shared/shotPlanner.js';
import { awardFault, checkHitLegality, checkServeAttempt, VolleyMomentum, createRulesState, getOpponent, isInPlayerHalf,
  processGroundBounce, recordLegalHit, recordServe, type PointOutcome } from '../src/shared/rules.js';
import type { CharacterId, SwingEvent, Vec3 } from '../src/shared/types.js';

const dt = cfg.ball.fixedDt;
const end = (i: number) => i < 2 ? 1 : -1;
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));

export class DoublesGame {
  rules;
  ball = createBallState();
  positions: Vec3[] = [];
  move = [0,0,0,0];
  paused = false;
  time = 0;
  hits = [0,0,0,0];
  perfect = [0,0,0,0];
  speed = 0;
  smash = [0,0,0,0];
  server = 0;
  second = true; // The opening team has only one service turn.
  private notice = '';
  private until = 0;
  private lastShot = 0;
  private momentum = new VolleyMomentum();
  private readonly feet=Array.from({length:4},()=>new Footwork());
  private advancing = [false,false,false,false];
  private hit: Frame['hit'] = null;
  private bounce: Frame['bounce'] = null;
  private landing: Vec3 | null = null;
  private pending = new Map<number,{swing: SwingEvent; expires: number}>();
  private cover = -1;

  readonly stamina:Stamina[];
  private readonly pace:number[];
  constructor(public options: Options, characters:CharacterId[] = []) {
    this.stamina=this.move.map((_,i)=>new Stamina(characters[i] ?? 'jake',options.target));
    this.pace=this.stamina.map(m=>cfg.characters.find(c=>c.id===m.character)?.speedMult??1);
    this.server=options.opener===2 ? 2 : 0;
    this.rules = createRulesState(team(this.server), options.target);
    this.reset();
  }

  private right(i: number) {
    return (team(i) === 1 ? this.rules.p1 : this.rules.p2) % 2 === i % 2;
  }
  get receiver() {
    const first = this.server < 2 ? 2 : 0;
    if(this.options.king) return first;
    return this.right(first) === this.right(this.server) ? first : first + 1;
  }
  private lane(i: number) { return end(i) * (this.right(i) ? 1 : -1); }
  private reset() {
    this.positions = this.move.map((_,i) => ({
      x: (this.options.king && i===this.receiver ? -this.lane(this.server) : this.lane(i)) * cfg.court.halfWidth / 2, y: 0,
      z: end(i) * (i === this.server ? cfg.court.halfLength + .55 :
        i === this.receiver ? 6.55 : team(i) === this.rules.server ? 6.25 : 2.65)
    }));
    this.ball = createBallState({...this.positions[this.server], y:.84});
    this.cover = this.server;
    this.pending.clear();
    this.momentum.clear();
    this.advancing.fill(false);
    this.feet.forEach(stride=>stride.reset());
    this.landing = null;
  }
  private finish(result: PointOutcome) {
    for(const meter of this.stamina) meter.endRally(Math.max(this.rules.p1,this.rules.p2));
    if (this.options.king) {
      this.server=(this.rules.server-1)*2;
      this.second=false;
    } else if (!result.scored) {
      if (this.second) {
        this.server = (this.rules.server - 1) * 2;
        if (!this.right(this.server)) this.server++;
      } else {
        this.server ^= 1;
        this.rules.server = team(this.server);
      }
      this.second = !this.second;
    }
    this.notice = (result.scored ? 'Point +1' : this.second ? 'No point · Second server' : 'No point · Side out') + ' · ' + result.reason;
    this.until = this.time + 1.45;
    this.reset();
  }
  swing(i: number, swing: SwingEvent) {
    if (this.paused || this.rules.winner || this.time < this.until || !this.eligible(i)) return;
    if ((this.pending.get(i)?.expires ?? 0)>this.time) return;
    this.pending.set(i,{swing, expires:this.time + cfg.hitting.swingBufferMs/1000});
  }
  private eligible(i: number) {
    if (this.options.king && i%2) return false;
    return this.rules.awaitingServe ? i === this.server :
      this.rules.shotCountInRally === 1 ? i === this.receiver : team(i) !== this.rules.lastHitter;
  }
  private strike(i: number, input?: SwingEvent) {
    const r = this.rules, serve = r.awaitingServe, volley = !serve && !r.bouncesSinceLastHit;
    const cpu = input ? null : serve ? computeCpuServe(this.options.difficulty,r) :
      computeCpuReturn(this.options.difficulty,this.ball,this.positions[i]!,this.positions[i%2]!,Math.random,volley);
    const swing = input ?? cpu!.swing;
    if (serve) {
      const spot=this.positions[i]!;
      const attempt=checkServeAttempt(team(i),spot.z,swing.lift,true,
        {x:spot.x,side:this.right(i)?'right':'left'});
      if (!attempt.ok) return this.finish(awardFault(r,team(i),attempt.reason));
    }
    this.momentum.contact(i,volley,!!this.advancing[i]);
    const hero=this.stamina[i]!.character;
    const shot = planShot({
      characterStats:['zane','aria','rex'].includes(hero)?cfg.characters.find(c=>c.id===hero):undefined,
      comebackSmash:hero==='rex' && (team(i)===1?r.p1<r.p2:r.p2<r.p1),
      hitter:team(i), ballPos:this.ball.pos, swing, isCpu:!!cpu,
      timingOffsetMs:cpu?.timingOffsetMs ?? (this.ball.pos.z-this.positions[i]!.z)*end(i)*73, aimOverrideX:cpu?.aimOverrideX,
      disableAimAssist:cpu?.forceError, isServe:serve, isVolley:volley, serveSide:this.right(this.server)?'right':'left'});
    const sweet=!serve && shot.timingLabel==='PERFECT';
    this.stamina[i]!.contact(swing.power,shot.shotType,sweet);
    this.hits[i]!++;
    if (shot.timingLabel==='PERFECT') this.perfect[i]!++;
    const speed=Math.round(Math.hypot(shot.velocity.x,shot.velocity.y,shot.velocity.z)*3.6);
    this.speed=Math.max(this.speed,speed);
    if(shot.shotType==='smash') this.smash[i]=Math.max(this.smash[i]!,speed);
    this.hit = {sweet,power:Math.round(swing.power*100)/100,timing:shot.timingLabel,id:(this.hit?.id ?? 0)+1,seat:i,shot:shot.shotType,side:swing.side,pos:{...this.ball.pos}};
    this.lastShot = this.time;
    this.pending.clear();
    Object.assign(this.ball,{active:true,vel:shot.velocity,topspin:shot.topspin,sidespin:shot.sidespin});
    if (serve) recordServe(r);
    else recordLegalHit(r,team(i));
    this.landing = predictFirstLanding(this.ball).pos;
    const a = i < 2 ? 2 : 0;
    this.cover = this.options.king ? a : serve ? this.receiver : this.lane(a)*this.landing.x >= 0 ? a : a+1;
  }
  private run(i: number, p: Vec3) {
    const lane = this.lane(i), own = this.cover === i;
    const incoming = this.eligible(i);
    const bot=this.options.bots && i>=2;
    if(bot && incoming && this.time-this.lastShot < cfg.ai[this.options.difficulty].reactionDelayMs/1000) return;
    const target = this.landing!;
    const x = this.options.king ? (incoming ? clamp(target.x,-3.45,3.45) : 0) : lane * (own ? clamp(target.x*lane,.32,3.45) : 1.65);
    const depth = incoming && own ? clamp(Math.abs(target.z)+.95,1.2,7.45) :
      this.rules.shotCountInRally < 2 && team(i) === this.rules.server ? 6.55 : 3.1;
    const safeDepth = !this.rules.bouncesSinceLastHit ? Math.max(depth,cfg.court.kitchenDepth+.22) : depth;
    const z = end(i) * (this.move[i] ? (this.move[i]! > 0 ? 7.45 : .85) : safeDepth);
    const speed = this.options.bots && i>=2 ? cfg.ai[this.options.difficulty].moveSpeedMps : cfg.hitting.autoRunSpeedMps;
    this.feet[i]!.move(p,x,z,speed*this.pace[i]!*this.stamina[i]!.speedFactor,dt,this.stamina[i]!.character==='zane');
  }
  step() {
    if (this.paused || this.rules.winner) return;
    this.time += dt;
    if(this.time<this.until || this.rules.awaitingServe) {
      for(const meter of this.stamina) meter.rest(dt);
    }
    if (this.time < this.until) return;
    const r = this.rules;
    if (r.awaitingServe) {
      if (this.time-this.until >= cfg.rules.serveSeconds)
        return this.finish(awardFault(r,r.server,'Serve clock expired'));
      const input = this.pending.get(this.server);
      if (input || (this.options.bots && this.server>=2 && this.time-this.until>1.1))
        this.strike(this.server,input?.swing);
      return;
    }
    for (const ev of stepBallPhysics(this.ball,dt).events) {
      if (ev.type === 'net_hit' && !ev.crossed)
        return this.finish(awardFault(r,r.lastHitter!,'Net'));
      if (ev.type === 'ground_bounce') {
        this.bounce = {id:(this.bounce?.id ?? 0)+1,pos:ev.pos};
        const outcome = processGroundBounce(r,ev.pos,this.right(this.server)?'right':'left');
        if (outcome) return this.finish(outcome);
      }
    }
    if (!this.ball.active || this.time-this.lastShot>7)
      return this.finish(awardFault(r,r.bouncesSinceLastHit ? getOpponent(r.lastHitter!) : r.lastHitter!,'Ball stopped'));
    const b = this.ball.pos;
    for (const [i,p] of this.positions.entries()) {
      if(this.options.king && i%2) continue;
      const previous=p.z, fromX=p.x;
      this.run(i,p);
      this.stamina[i]!.rally(dt,Math.hypot(p.x-fromX,p.z-previous));
      this.advancing[i]=Math.abs(p.z)<Math.abs(previous);
      if (this.momentum.step(i,team(i),previous,p.z))
        return this.finish(awardFault(r,team(i),'Volley momentum carried into the kitchen'));
    }
    if (!isInPlayerHalf(b.z,getOpponent(r.lastHitter!)) || b.y<.12 || b.y>2.65) return;
    // Early inputs are queued, but neither side can strike the first two shots in the air.
    if (r.shotCountInRally<=2 && !r.bouncesSinceLastHit) return;
    // Choose the closest contact when partners swing together.
    let best = Infinity, chosen = -1;
    this.positions.forEach((p,i)=>{
      if (!this.eligible(i)) return;
      const bot = this.options.bots && i>=2;
      if (bot && !r.bouncesSinceLastHit && this.landing && Math.abs(this.landing.z)>cfg.court.halfLength+.15) return;
      const ai=cfg.ai[this.options.difficulty];
      if (bot ? this.time-this.lastShot<ai.reactionDelayMs/1000 ||
        !checkHitLegality(r,team(i),p.z,!!r.bouncesSinceLastHit).ok :
        (this.pending.get(i)?.expires ?? 0)<this.time) return;
      const distance = Math.hypot((p.x-b.x)/(bot?ai.reachX:cfg.hitting.playerReachX),(p.z-b.z)/(bot?ai.reachZ:cfg.hitting.playerReachZ));
      if (distance<=this.stamina[i]!.reachFactor && distance<best) { best=distance; chosen=i; }
    });
    if (chosen>=0) {
      const legal=checkHitLegality(r,team(chosen),this.positions[chosen]!.z,!!r.bouncesSinceLastHit);
      if (!legal.ok) return this.finish(awardFault(r,team(chosen),legal.reason));
      this.strike(chosen,this.pending.get(chosen)?.swing);
    }
  }
  frame(): Frame {
    return {time:this.time,energy:this.stamina.map(m=>m.percent),bothHit:!!(this.hits[0] && this.hits[1]),serveSeconds:this.rules.awaitingServe ? Math.max(0,Math.ceil(cfg.rules.serveSeconds-Math.max(0,this.time-this.until))) : 0,positions:this.positions, ball:this.ball.pos,landing:this.rules.bouncesSinceLastHit?null:this.landing,
      rules:this.rules,server:this.server,receiver:this.receiver,second:this.second,right:this.right(this.server),
      notice:this.time<this.until?this.notice:'',paused:this.paused,cover:this.cover,hit:this.hit,bounce:this.bounce};
  }
}
