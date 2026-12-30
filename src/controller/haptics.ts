import type {FeedbackMessage,StateMessage} from '../shared/protocol.js';
import {rallyStatus} from '../ui/matchDisplay.js';

export const patterns={
  dink:[12],drop:[19],drive:[36],serve:[28],volley:[21,18,10],topspin:[22,25,24],
  slice:[12,18,29],lob:[26,30,12],smash:[66],bandeja:[35,17,18],
  miss:[9,36,10],mishit:[12,24,32],empty:[48,35,16,35,16],perfect:[16,28,19],super:[25,22,25,22,55],point:[30,45,55],fault:[56,54,56],
  charged:[15,30,36],tired:[48,65,16],pressure:[19,65,27,260,17,65,26],victory:[28,35,28,35,72],defeat:[67,70,23]
};
type Cue=keyof typeof patterns;
const levels={off:0,light:.62,normal:1,strong:1.45};
type Level=keyof typeof levels;
const key='phonepadel.haptics';
export function pulse(pattern:number[],level:Level){
  if(level==='off')return [];
  return pattern.map((v,i)=>i%2?v:Math.max(8,Math.round(v*levels[level])));
}
export function impact(msg:FeedbackMessage):Cue|undefined {
  if(msg.kind==='miss')return 'miss';
  if(msg.kind!=='hit')return msg.kind;
  if(msg.superShot)return 'super';
  if(msg.timing==='MISS')return 'mishit';
  if(msg.timing==='PERFECT' && msg.shot!=='serve')return 'perfect';
  return msg.shot??'drive';
}
export class Haptics {
  private level:Level='normal';
  private busy=0;
  private lastHit=0;
  private warned=false;
  private depleted=false;
  private pressure=false;
  constructor(){
    try{
      const saved=localStorage.getItem(key);
      if(saved && Object.hasOwn(levels,saved))this.level=saved as Level;
    }catch{}
  }
  stop(){
    this.busy=0;
    try{navigator.vibrate?.(0);}catch{}
  }
  play(cue:Cue|number|number[],force=false){
    if(this.level==='off'||document.hidden||typeof navigator.vibrate!=='function')return false;
    const now=performance.now();
    if(!force && now<this.busy)return false;
    const raw=typeof cue==='string'?patterns[cue]:typeof cue==='number'?[cue]:cue;
    if(!Array.isArray(raw))return false;
    const pattern=pulse(raw,this.level);
    try{
      const ok=navigator.vibrate(pattern);
      if(ok)this.busy=now+pattern.reduce((a,b)=>a+b,0);
      return ok;
    }catch{return false;}
  }
  feedback(msg:FeedbackMessage){
    const cue=impact(msg);
    if(!cue)return;
    if(cue==='super')return this.play('super',true);
    if(msg.kind!=='hit' || !msg.shot || msg.superShot || cue==='mishit')return this.play(cue);
    const pattern=patterns[msg.shot].slice();
    const scale=msg.power===undefined?1:.72+.53*msg.power;
    pattern[0]=Math.max(8,Math.round(pattern[0]!*scale));
    if(cue==='perfect') pattern.push(23,12);
    else if(msg.timing==='EARLY'||msg.timing==='LATE') pattern.push(35,8);
    this.play(pattern,true);
  }
  state(prev:StateMessage|null,s:StateMessage){
    if(s.phase==='result' && s.winner && !prev?.winner && s.myTeam)
      this.play(s.winner===s.myTeam?'victory':'defeat',true);
    if(s.phase!=='match'){
      if(s.phase!=='paused'){this.depleted=false;this.warned=false;this.pressure=false;this.lastHit=0;}
      return;
    }
    const me=s.doubles?s.myTeam:s.guestScreen?2:1;
    if(!me)return;
    if(s.winner){
      if(!prev?.winner)this.play(s.winner===me?'victory':'defeat',true);
      return;
    }
    if(s.impact && s.impact.id>this.lastHit){
      this.lastHit=s.impact.id;
      this.feedback({type:'feedback',kind:'hit',...s.impact,timing:s.impact.timing??(s.impact.sweet?'PERFECT':undefined)});
    }
    const pressure=!s.rallyCount &&
      rallyStatus(s.score,s.whoServes,s.targetScore??11,0,false).matchPoint;
    if(pressure&&!this.pressure)this.play('pressure');
    this.pressure=pressure;
    if(!s.doubles && (s.superCharge??0)>=100 && (prev?.superCharge??0)<100)this.play('charged');
    const energy=s.energyPct??100;
    if(energy>29)this.warned=false;
    if(energy>13)this.depleted=false;
    if(energy<=5){
      if(!this.depleted)this.depleted=this.warned=this.play('empty');
    } else if(!this.warned && energy<20)this.warned=this.play('tired');
  }
  panel(){
    const options=(obj:object,sel:string)=>Object.keys(obj).map(k=>'<option '+(k===sel?'selected':'')+'>'+k+'</option>').join('');
    return '<details class="motion-options haptic-settings"><summary>Phone haptics &amp; test</summary>'+
      (typeof navigator.vibrate!=='function'?'<p>Vibration unavailable here. Visual feedback stays on.</p>':
      '<div class="haptic-controls"><label>Pulse length<select id="pulse-level">'+options(levels,this.level)+'</select></label>'+
      '<label>Preview<select id="pulse-cue">'+options(patterns,'drive')+'</select></label>'+
      '<button class="btn btn-outline btn-sm" id="pulse-test">Test</button></div>'+
      '<small role="status">Feel varies by device. Test with the screen awake.</small>')+'</details>';
  }
  bind(root:HTMLElement){
    const level=root.querySelector<HTMLSelectElement>('#pulse-level');
    if(!level)return;
    const status=root.querySelector('.haptic-settings small')!;
    level.onchange=()=>{
      this.stop();
      this.level=level.value as Level;
      status.textContent=this.level==='off'?'Vibration off.':'Pulse length updated.';
      try{localStorage.setItem(key,this.level);}catch{}
    };
    root.querySelector<HTMLButtonElement>('#pulse-test')!.onclick=()=>{
      const cue=root.querySelector<HTMLSelectElement>('#pulse-cue')!.value as Cue;
      status.textContent=this.level==='off'?'Choose a pulse length first.':this.play(cue,true)?'Preview sent · '+cue:'Vibration blocked or unavailable.';
    };
  }
}
