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

// Keep remote footwork moving between packets. Never extrapolate through a
// serve reset, a large time gap or more than one normal snapshot interval.
export class AvatarTrack {
  private sample?:Vec3;
  private age=0;
  private vx=0;
  private vz=0;

  receive(display:Vec3, next:Vec3, seconds:number, active:boolean) {
    const prev=this.sample;
    this.sample={...next};
    this.age=0;
    const reset=!prev || seconds<=0 || seconds>.25 ||
      Math.hypot(next.x-display.x,next.z-display.z)>1.8;
    if(reset) Object.assign(display,next);
    this.vx=!reset && active ? (next.x-prev.x)/seconds : 0;
    this.vz=!reset && active ? (next.z-prev.z)/seconds : 0;
  }

  advance(display:Vec3,dt:number,jitter:number,localDepth=0) {
    if(!this.sample) return;
    this.age+=dt;
    const look=Math.min(.055,this.age);
    const k=1-Math.exp(-dt/(.022+Math.min(.03,jitter)));
    const depthBlend=localDepth ? 1-Math.exp(-dt/.013) : k;
    const x=this.sample.x+Math.max(-.32,Math.min(.32,this.vx*look));
    const z=this.sample.z+Math.max(-.32,Math.min(.32,localDepth || this.vz*look));
    display.x+=(x-display.x)*k;
    display.z+=(z-display.z)*depthBlend;
  }
}
