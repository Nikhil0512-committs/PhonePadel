import type { Frame } from '../shared/doubles.js';
import type { Vec3 } from '../shared/types.js';

// Times in seconds. Use differences so the two clocks need no shared epoch.
export class PacketTiming {
  private arrival?: number;
  jitter = 0;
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
    const error = latest-cursor-dt-delay;
    const rate = 1+Math.max(-.18,Math.min(.18,error*6));
    return Math.min(latest, Math.max(latest-.15,cursor+dt*rate));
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
