import type { CalibrationData, ProcessedMotionSample, SensorVector } from '../shared/types.js';

// Compare gravity only when still. Wrist rotations during a stroke and short
// rests between strokes should never be mistaken for a change of grip.
export class GripMonitor {
  private since?:number;
  private last=0;
  warning=false;

  update(t:number,neutral:SensorVector,g:SensorVector,still:boolean) {
    const length=Math.hypot(g.x,g.y,g.z);
    const dot=(g.x*neutral.x+g.y*neutral.y+g.z*neutral.z)/
      (length*Math.hypot(neutral.x,neutral.y,neutral.z));
    if(t-this.last>350 || t<this.last) this.since=undefined;
    this.last=t;
    if(!still || length<8 || length>11.5 || !Number.isFinite(dot) || dot>.93) {
      this.since=undefined;
      this.warning=false;
    } else if(dot<.8) {
      this.since??=t;
      this.warning=t-this.since>2200;
    } else this.since=undefined;
    return this.warning;
  }
}

export class PaddleView {
  private art?:HTMLElement;
  private hint?:HTMLElement;
  private grip=new GripMonitor();
  private last=-Infinity;
  private pitch=0;
  private yaw=0;
  private roll=0;

  bind(root:HTMLElement) {
    this.art=root.querySelector<HTMLElement>('.live-paddle')??undefined;
    this.hint=root.querySelector<HTMLElement>('.grip-cue')??undefined;
    this.grip=new GripMonitor();
    this.last=-Infinity;
    this.pitch=this.yaw=this.roll=0;
  }

  update(s:ProcessedMotionSample,cal:CalibrationData) {
    if(!this.art || !s.valid || s.t-this.last<30) return;
    const blend=1-Math.exp(-(s.t-this.last)/48);
    this.last=s.t;
    const {wrist:w,raw,linearDevice:a,gyroDevice:r}=s;
    if(w && !this.art.hidden) {
      this.pitch+=(-w.x*110-this.pitch)*blend;
      this.yaw+=(w.y*105-this.yaw)*blend;
      this.roll+=(-w.z*120-this.roll)*blend;
      this.art.style.transform=`perspective(360px) rotateZ(${this.roll.toFixed(1)}deg) rotateX(${this.pitch.toFixed(1)}deg) rotateY(${this.yaw.toFixed(1)}deg)`;
    }
    if(this.hint && raw.hasGravity) {
      const still=Math.hypot(a.x,a.y,a.z)<.85 && Math.hypot(r.x,r.y,r.z)<12;
      const warn=this.grip.update(s.t,cal.neutralGravity,{x:raw.gx,y:raw.gy,z:raw.gz},still);
      if(this.hint.hidden===warn) this.hint.hidden=!warn;
    }
  }
}
