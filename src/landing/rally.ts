import { MathUtils, type Vector3 } from 'three';

const {smoothstep,lerp}=MathUtils;
const floor=.25;
const reach=4.44;
const contact=1.57;
const high=2.63;
export const landing=.724;
export const endTime=2.55;

// One clock unit per return. Integers are paddle contacts, including the
// opening serve at zero. The camera, trail and actors sample the same curve.
export function sampleRally(out:Vector3,time:number,smash:number,winning:boolean){
  if(time<0){
    const t=smoothstep(time,-.81,0);
    return out.set(-reach-.18*(1-t),contact+3.25*t*(1-t),1.2);
  }
  if(winning)time=Math.min(time,smash+1.38);
  const leg=Math.min(Math.floor(time),smash);
  const side=leg%2?-1:1;
  const u=time-leg;
  const lob=leg===smash-1,drive=leg===smash;
  const start=drive?high:contact;
  const x=side*reach*(2*u-1);
  const z=side*lerp(1.2,winning&&drive?2.52:-1.2,u);
  // The lob is volleyed overhead. The winning drive bounces in the court,
  // passes the receiver on the open side and falls beyond the platform.
  let y:number;
  if(lob)y=lerp(contact,high,u)+6.8*u*(1-u);
  else if(u<landing)y=lerp(start,floor,u/landing)+(drive?6.7:11.9)*u*(landing-u);
  else if(winning&&drive)y=floor+4*(u-landing)-8*(u-landing)**2;
  else y=lerp(floor,contact,(u-landing)/(1-landing))+8*(u-landing)*(1-u);
  return out.set(x,y,z);
}

export function createRally(){
  let time=-.88,smash=Infinity,winning=false;
  let heroRequest=false,replay=false;
  const state={
    time,smash,winning,ended:false,impact:0,focus:0,celebrate:0,
    sample:(out:Vector3,offset=0)=>sampleRally(out,time-offset,smash,winning),
    restart(){
      time=-.88;smash=Infinity;winning=heroRequest=replay=false;
    },
    fire(){heroRequest=true;},
    replay(){replay=true;},
    update(dt:number,p:number,reduced:boolean){
      if(reduced){
        time=.42;smash=Infinity;winning=heroRequest=replay=false;
      }else{
        // Rewind the same winning point when the reader backs out.
        if(winning&&p<10.84)time=Math.min(time,smash-1+(endTime+1)*smoothstep(p,10.08,10.84));
        if(p<=10.08&&winning){
          winning=false;smash=Infinity;
        }
        if((!winning&&p>=10.84)||(replay&&winning)){
          if(replay)time=smash-1;
          else if(time<0)time=0;
          winning=true;smash=Math.ceil(time)+1;
        }else if(heroRequest&&!winning&&smash===Infinity){
          smash=Math.ceil(Math.max(0,time))+1;
        }
        replay=heroRequest=false;
        const phase=time-smash;
        // Hold the apex briefly, then release into the faster drive.
        const rate=time<0?.78:phase< -1?.79:phase<-.18?1.15:
          phase<.08?.5:phase<.86?1.43:.88;
        time+=dt*rate;
        if(winning)time=Math.min(time,smash+endTime);
        else if(time>=smash+1)smash=Infinity;
      }
      const phase=time-smash;
      state.time=time;state.smash=smash;state.winning=winning;
      state.ended=winning&&phase>=endTime-1e-6;
      state.impact=smoothstep(phase,-.06,0)*(1-smoothstep(phase,0,.2));
      state.focus=smoothstep(phase,-1,-.08)*(1-smoothstep(phase,.02,.92));
      state.celebrate=winning?smoothstep(phase,.88,1.94):0;
    }
  };
  return state;
}
