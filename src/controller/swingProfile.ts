import type { CalibrationData, SwingEvent } from '../shared/types.js';

const clamp=(v:number,limit:number)=>Math.max(-limit,Math.min(limit,v));
const median=(values:number[])=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)]!;

// Session-local, per hand and side. Never adapt the directional axes or
// thresholds for detecting a swing. Keep only a window of normal returns.
export class SwingProfile {
  private calibration?:CalibrationData;
  private groups=new Map<string,{samples:{power:number;wrist:number}[];gain:number;spin:number}>();

  apply(s:SwingEvent,cal:CalibrationData):SwingEvent {
    if(s.source!=='sensor') return s;
    if(this.calibration!==cal) {
      this.groups.clear();
      this.calibration=cal;
    }
    const key=cal.hand+s.side;
    const group=this.groups.get(key) ?? {samples:[],gain:0,spin:0};
    this.groups.set(key,group);
    const {gain,spin}=group;
    if(s.power>=.32 && s.power<=.82 && Math.abs(s.lift)<.5 &&
       (s.aimConfidence ?? 1)>=.5 && s.peakAccel && s.peakRot != null) {
      group.samples.push({power:s.power,wrist:s.peakRot/Math.max(1,cal.practicePeakRot)});
      if(group.samples.length>11) group.samples.shift();
      if(group.samples.length>=5) {
        const strength=median(group.samples.map(x=>x.power));
        const wrist=median(group.samples.map(x=>x.wrist));
        group.gain+=(clamp((.58-strength)*.55,.09)-gain)*.2;
        group.spin+=(clamp((.65-wrist)*.4,.12)-spin)*.2;
      }
    }
    if(!gain && !spin) return s;
    // Smooth taper at both ends keeps dinks gentle and full power reachable.
    const taper=Math.max(0,1-((s.power-.56)/.36)**2);
    return {...s,power:s.power*(1+gain*taper),
      spinIntent:s.spinIntent===undefined ? undefined : clamp(s.spinIntent*(1+spin*taper),1)};
  }
}
