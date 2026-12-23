import type { Difficulty, Vec3 } from '../shared/types.js';

// Learn from committed shots only. Break the pattern with a change of
// direction and the bot will be caught leaning the wrong way.
export class OpponentRead {
  private shots: {x:number;z:number}[]=[];
  x=0;
  z=0;
  observe(target:Vec3,difficulty:Difficulty) {
    if(difficulty==='easy') return;
    const depth=Math.abs(target.z);
    this.shots.push({x:Math.abs(target.x)<.85?0:Math.sign(target.x),z:depth<3?1:depth>5?-1:0});
    if(this.shots.length>5) this.shots.shift();
    const bias=(axis:'x'|'z')=>{
      const sum=this.shots.reduce((n,s)=>n+s[axis],0);
      return Math.sign(sum)*Math.max(0,Math.abs(sum)-2)/3;
    };
    const scale=difficulty==='medium'?.36:.85;
    this.x=bias('x')*scale;
    this.z=bias('z')*scale*.8;
  }
}
