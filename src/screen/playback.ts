import type { Frame } from '../shared/doubles.js';
import type { Vec3 } from '../shared/types.js';

// Interpolate the two completed physics steps once. No frame-time filter
// after this point: extra delay on late frames makes the next frame jump.
export function ballAtFrame(previous:Vec3,current:Vec3,alpha:number):Vec3 {
  const k=Math.max(0,Math.min(1,alpha));
  return {x:previous.x+(current.x-previous.x)*k,
    y:previous.y+(current.y-previous.y)*k,z:previous.z+(current.z-previous.z)*k};
}

// Times in seconds. Use differences so the two clocks need no shared epoch.
// Never let a late snapshot cancel the forward motion of a gentle shot.
// Limit correction in metres per second relative to the current flight.
export function correctionDecay(dt:number,error:number,speed:number,jitter:number) {
  const rate=Math.min(8,Math.max(.4,speed*.34));
  return Math.max(Math.exp(-dt/(.042+1.2*jitter)),1-dt*rate/Math.max(error,.001));
}

export class PacketTiming {
  private arrival?: number;
  jitter = 0;
  private clockError=0;
  sample(interval: number, now = performance.now()/1000) {
    const elapsed = this.arrival === undefined ? interval : now-this.arrival;
    this.arrival = now;
    if(elapsed > .5 || interval <= 0 || interval > .5) this.jitter = 0;
    else {
      const error = Math.min(.09, Math.abs(elapsed-interval));
      this.jitter += (error-this.jitter)*(error>this.jitter ? .2 : .055);
    }
    return elapsed;
  }

  advance(cursor:number, latest:number, dt:number, cadence:number) {
    const delay = Math.min(.105, Math.max(.032,cadence*1.18)+this.jitter*1.55);
    // Smooth the rate correction over a packet interval. This avoids a new
    // speed jump on every arrival without leaving a permanent clock offset.
    const offset = latest-cursor-dt-delay;
    this.clockError+=(offset-this.clockError)*(1-Math.exp(-dt/Math.max(.02,cadence)));
    const rate = 1+Math.max(-.18,Math.min(.18,this.clockError*6));
    // Bound backlog relative to the current buffer, including after a slow
    // render frame. Contact events are still consumed in server time order.
    return Math.min(latest, Math.max(latest-delay-.035,cursor+dt*rate));
  }
}

type Contact = { time:number; pos:Vec3 } & (
  {kind:'hit'; event:NonNullable<Frame['hit']>} |
  {kind:'bounce'; event:NonNullable<Frame['bounce']>}
);
const distance=(a:Vec3,b:Vec3)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);

// The wire format repeats the most recent contact. Reconstruct the turn
// between snapshots using distance along the incoming and outgoing paths.
export function contacts(a:Frame,b:Frame): Contact[] {
  const list:Contact[]=[];
  if(b.bounce && a.bounce?.id!==b.bounce.id)
    list.push({kind:'bounce',event:b.bounce,pos:b.bounce.pos,time:b.time});
  if(b.hit && a.hit?.id!==b.hit.id)
    list.push({kind:'hit',event:b.hit,pos:b.hit.pos,time:b.time});
  if(!list.length) return list;
  let from=a.ball, length=0;
  const offsets=list.map(c=>{
    length+=distance(from,c.pos);
    from=c.pos;
    return length;
  });
  length+=distance(from,b.ball);
  if(length && !a.rules.awaitingServe && !b.rules.awaitingServe)
    list.forEach((c,i)=>c.time=a.time+(b.time-a.time)*offsets[i]!/length);
  return list;
}

// Buffer positions in host time. A late burst appends samples without
// moving either avatar until the display clock advances.
export class AvatarTrack {
  private frames:{time:number;pos:Vec3}[]=[];
  private clock=new PacketTiming();
  private cursor=0;
  private cadence=.05;
  private preview=0;
  private active=false;

  receive(display:Vec3,next:Vec3,seconds:number,active:boolean) {
    const last=this.frames.at(-1);
    if(!last || seconds<=0 || seconds>.25 || this.active!==active ||
       Math.hypot(next.x-last.pos.x,next.z-last.pos.z)>1.8) {
      this.frames=[{time:0,pos:{...next}}];
      this.cursor=this.preview=0;
      this.active=active;
      this.clock=new PacketTiming();
      Object.assign(display,next);
      return;
    }
    this.cadence+=.25*(Math.min(seconds,.075)-this.cadence);
    this.frames.push({time:last.time+seconds,pos:{...next}});
    if(this.frames.length>12) this.frames.shift();
  }

  advance(display:Vec3,dt:number,jitter:number,localDepth=0) {
    const latest=this.frames.at(-1);
    if(!latest || dt<=0) return;
    this.clock.jitter=jitter;
    this.cursor=this.clock.advance(this.cursor,latest.time,dt,this.cadence);
    while(this.frames.length>2 && this.frames[1]!.time<=this.cursor) this.frames.shift();
    const a=this.frames[0]!,b=this.frames[1]??a;
    const t=a===b?1:Math.max(0,Math.min(1,(this.cursor-a.time)/(b.time-a.time)));
    const x=a.pos.x+(b.pos.x-a.pos.x)*t, z=a.pos.z+(b.pos.z-a.pos.z)*t;
    // Limit a catch-up after a network stall. Apply local input outside the
    // interpolation buffer and decay it gradually when the button is released.
    const dx=x-display.x,dz=z-(display.z-this.preview);
    const k=Math.min(1,dt*9/Math.max(.001,Math.hypot(dx,dz)));
    display.x+=dx*k;
    display.z+=dz*k+localDepth-this.preview;
    this.preview=localDepth;
  }
}

// Browser clock origins differ. Remove the shortest observed transit offset
// and compensate only excess queueing, preserving normal one-way latency.
export class SnapshotClock {
  private floor=Infinity;
  private arrival=-Infinity;
  age(stamp:number|undefined,now:number) {
    if(stamp===undefined || !Number.isFinite(stamp)) return 0;
    const offset=now-stamp;
    const elapsed=now-this.arrival;
    this.floor=elapsed>.5*1000 || elapsed<0 ? offset : Math.min(offset,this.floor+elapsed*.006);
    this.arrival=now;
    return Math.min(.12,Math.max(0,offset-this.floor)/1000);
  }
}
