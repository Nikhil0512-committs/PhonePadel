import type { ProcessedMotionSample } from './types.js';

// Visual-only angles and forward motion. No absolute heading or raw sensors leave the device.
export interface PaddlePose { tilt:number; sweep:number; push:number }
const clamp=(v:number)=>Math.max(-1,Math.min(1,v));
const trim=(v:number)=>Math.round(100*clamp(Math.sign(v)*Math.max(0,Math.abs(v)-.035)));

export class WristTracker {
  private last=-Infinity;
  private sent='';
  private push=0;
  private seq=0;
  private onset=-Infinity;
  sample(p:ProcessedMotionSample,starting=false) {
    if(!p.valid || !p.wrist || p.confidence<.4) return;
    const gap=p.t-this.last;
    if(gap>180) this.push=0;
    const dt=Math.min(.05,Math.max(0,p.dtSec));
    this.push=this.push*Math.exp(-dt*13)+clamp(p.linearPlayer.z/6)*(1-Math.exp(-dt*32));
    // Let the paddle lead the confirmed strike without triggering a hit.
    if(starting && p.t-this.onset>=120) {
      this.onset=p.t;
      this.push=Math.max(this.push,p.linearPlayer.z>3?.38:.19);
    } else if(gap<30) return;
    const tilt=trim(p.wrist.x*2.6), sweep=trim((p.wrist.y-p.wrist.z*.45)*2.4), push=trim(this.push);
    const key=tilt+','+sweep+','+push;
    if(this.sent===key && gap<85) return;
    this.last=p.t;
    this.sent=key;
    return 'w:'+ (++this.seq)+','+key;
  }
}

// Fast data channel packets are unordered. Sequence numbers are scoped to a connection.
export function readPose(packet:string,last:number) {
  if(packet.length>38 || !/^w:\d{1,10}(,-?\d{1,3}){3}$/.test(packet)) return;
  const [seq=0,tilt=0,sweep=0,push=0]=packet.slice(2).split(',').map(Number);
  if(seq<=last || Math.max(Math.abs(tilt),Math.abs(sweep),Math.abs(push))>100) return;
  return {seq,tilt:tilt/100,sweep:sweep/100,push:push/100};
}

export class PaddlePreview {
  tilt=0;
  sweep=0;
  push=0;
  private target?: PaddlePose;
  private at=-Infinity;
  receive(p:PaddlePose,now:number) {this.target=p;this.at=now;}
  advance(dt:number,now:number,blocked:boolean) {
    if(blocked) {
      this.target=undefined;
      this.tilt=this.sweep=this.push=0;
      return;
    }
    const pose=now-this.at<145 ? this.target : undefined;
    // A small tracking error usually means a steady grip. Let committed
    // moves catch up quickly, independently of the display refresh rate.
    const tilt=(pose?.tilt??0)-this.tilt;
    const sweep=(pose?.sweep??0)-this.sweep;
    const push=(pose?.push??0)-this.push;
    const error=Math.max(Math.abs(tilt),Math.abs(sweep),Math.abs(push));
    const rate=pose ? 22+62*Math.min(1,error/.36) : 19;
    const k=1-Math.exp(-dt*rate);
    this.tilt+=tilt*k;
    this.sweep+=sweep*k;
    this.push+=push*k;
  }
}
