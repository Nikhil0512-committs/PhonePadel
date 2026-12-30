import type { Vec3 } from './types.js';

// Bound acceleration as well as cruise speed. Short substeps keep braking
// similar on a 60 Hz screen, a 144 Hz screen and the doubles server.
export class Footwork {
  private vx=0;
  private vz=0;
  reset() {this.vx=this.vz=0;}
  move(p:Vec3,x:number,z:number,limit:number,dt:number,quickPivot=false) {
    if(dt<=0 || limit<=0) return 0;
    const startX=p.x,startZ=p.z;
    const steps=Math.ceil(dt*120),h=dt/steps;
    for(let n=0;n<steps;n++) {
      const dx=x-p.x,dz=z-p.z,distance=Math.hypot(dx,dz);
      if(distance<.001) {this.reset();break;}
      const brake=limit/.074;
      const speed=Math.min(limit,Math.sqrt(2*brake*distance));
      const ax=dx*speed/distance-this.vx,az=dz*speed/distance-this.vz;
      const reversing=dx*this.vx+dz*this.vz<0;
      const rate=quickPivot && reversing ? brake*1.4 : ax*this.vx+az*this.vz<0 ? brake : limit/.095;
      const k=Math.min(1,rate*h/Math.max(.0001,Math.hypot(ax,az)));
      this.vx+=ax*k;
      this.vz+=az*k;
      const cap=Math.min(1,limit/Math.max(.0001,Math.hypot(this.vx,this.vz)));
      this.vx*=cap;this.vz*=cap;
      if((this.vx*dx+this.vz*dz)*h>=distance*distance) {
        p.x=x;p.z=z;this.reset();break;
      }
      p.x+=this.vx*h;p.z+=this.vz*h;
    }
    return Math.hypot(p.x-startX,p.z-startZ)/dt;
  }
}
