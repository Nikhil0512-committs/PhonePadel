import type { CalibrationData, SwingEvent } from '../shared/types.js';

const clamp=(v:number,limit:number)=>Math.max(-limit,Math.min(limit,v));
const median=(values:number[])=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)]!;

// Per calibration, hand and side. Never adapt the directional axes or
// thresholds for detecting a swing. Keep only a window of normal returns.
export class SwingProfile {
  private calibration?:CalibrationData;
  private dirty=false;
  private groups=new Map<string,{samples:{power:number;wrist:number}[];gain:number;spin:number}>();

  // Persist only bounded tuning values, never the underlying motion samples.
  // Run storage operations outside the sensor callback.
  save() {
    const cal=this.calibration;
    if(!cal || !this.groups.size || !this.dirty) return;
    const values=Array.from(this.groups,([key,{gain,spin}])=>({key,gain,spin}));
    try {
      localStorage.setItem('phonepadel.swingProfile',JSON.stringify({at:cal.calibratedAt,hand:cal.hand,values}));
      this.dirty=false;
    } catch { /* Session-only tuning when browser storage is blocked. */ }
  }

  restore(cal:CalibrationData) {
    this.groups.clear();
    this.calibration=cal;
    try {
      const saved=JSON.parse(localStorage.getItem('phonepadel.swingProfile')??'null');
      if(saved?.at!==cal.calibratedAt || saved.hand!==cal.hand || !Array.isArray(saved.values)) return;
      for(const v of saved.values.slice(0,2)) {
        if(![cal.hand+'forehand',cal.hand+'backhand'].includes(v?.key) ||
           !Number.isFinite(v.gain) || !Number.isFinite(v.spin)) continue;
        this.groups.set(v.key,{samples:[],gain:clamp(v.gain,.09),spin:clamp(v.spin,.12)});
      }
    } catch { /* Ignore stale data. */ }
  }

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
        // Let consistent strokes settle quickly. Ease off adaptation for a
        // mixture of power drives and soft blocks, without re-aiming the shot.
        const spread=median(group.samples.map(x=>Math.abs(x.power-strength)));
        const rate=.2/(1+spread*8);
        group.gain+=(clamp((.58-strength)*.55,.09)-gain)*rate;
        this.dirty=true;
        group.spin+=(clamp((.65-wrist)*.4,.12)-spin)*rate;
      }
    }
    if(!gain && !spin) return s;
    // Smooth taper at both ends keeps dinks gentle and full power reachable.
    const taper=Math.max(0,1-((s.power-.56)/.36)**2);
    return {...s,power:s.power*(1+gain*taper),
      spinIntent:s.spinIntent===undefined ? undefined : clamp(s.spinIntent*(1+spin*taper),1)};
  }
}
