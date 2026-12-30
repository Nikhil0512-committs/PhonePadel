import type { CharacterId, ShotType } from './types.js';

// Capacity is measured in effort points. The HUD reports the fraction left.
export const capacity: Record<CharacterId,number> = {
  jake:100, maya:105, ryan:113, marcus:121, kai:129, mira:137, rowan:145, nia:153, axel:162, zane:170, aria:178, rex:184,
};

export const passives:Record<CharacterId,string>={
  jake:'Steady hands · Drives cost 15% less energy',
  maya:'Light feet · Running costs 12% less energy',
  ryan:'Precision · Sweet spots save an extra 0.5 energy',
  marcus:'Heavy hitter · Smashes cost 25% less energy',
  kai:'Quick hands · Volleys cost 25% less energy',
  mira:'Second wind · Recover 20% more between rallies',
  rowan:'Iron will · Lose less speed while energy lasts',
  nia:'Soft hands · Dinks and drops cost 30% less energy',
  zane:'Quick pivot · Brake faster on direction changes',
  aria:'Rhythm · Consecutive sweet spots restore energy',
  rex:'Rally back · Stronger smashes when trailing',
  axel:'Last stand · Hits cost 20% less below 40% energy',
};
export class Stamina {
  private remaining: number;
  private sweetChain=false;
  private effort=0;
  private restBudget=0;
  private leaderScore=0;
  private pointEffort=0;
  private readonly pointCost:number;
  readonly max:number;

  constructor(readonly character:CharacterId,target=11) {
    this.max=capacity[character];
    this.remaining=this.max;
    // Equal work costs equal energy before passives. Larger reserves last
    // longer without charging stronger characters extra for the same rally.
    this.pointCost=capacity.jake/target;
  }

  get percent() { return Math.floor(100*this.remaining/this.max); }

  get reachFactor() {
    return 1-.28*Math.max(0,1-this.remaining/(this.max*.4));
  }

  get speedFactor() {
    // Continuous effort matters most near exhaustion.
    // Rowan resists fatigue mid-rally but runs out like everyone else.
    const tired=Math.max(0,1-this.remaining/this.max);
    const strain=tired*(.22+.78*tired*tired);
    const resist=this.character==='rowan' ? .32*strain*(1-strain) : 0;
    return 1-.8*strain+resist;
  }

  private spend(effort:number) {
    // Side-outs share the lasting cost of play toward the next leading
    // point. Each rally also taxes a short-term reserve. Integrating the
    // difference of x/(x+k) keeps both charges independent of frame rate.
    const lasting=1.12*3.5*effort/((this.pointEffort+3.5)*(this.pointEffort+effort+3.5));
    const burst=.22*6*effort/((this.effort+6)*(this.effort+effort+6));
    this.pointEffort+=effort;
    this.effort+=effort;
    this.remaining=Math.max(0,this.remaining-this.pointCost*(lasting+burst));
    this.restBudget=0;
  }

  endRally(leaderScore:number) {
    // Recover part of the burst only. Idle spectators pay nothing.
    this.restBudget=this.pointCost*.18*(this.character==='mira'?1.2:1)*this.effort/(this.effort+6);
    this.sweetChain=false;
    this.effort=0;
    if(leaderScore>this.leaderScore){
      this.leaderScore=leaderScore;
      this.pointEffort=0;
    }
  }

  contact(power:number,shot?:ShotType,sweet=false) {
    const discount=this.character==='jake' && shot==='drive' ? .15
      : this.character==='marcus' && shot==='smash' ? .25
      : this.character==='kai' && shot==='volley' ? .25
      : this.character==='axel' && this.remaining<this.max*.4 ? .20
      : this.character==='nia' && (shot==='drop'||shot==='dink') ? .30 : 0;
    const saving=sweet ? (this.character==='ryan'?1.25:.75) : 0;
    this.spend(Math.max(.1,(1.1+2.2*power*power)*(1-discount)-saving));
    if(this.character==='aria'){
      if(sweet && this.sweetChain)this.remaining=Math.min(this.max,this.remaining+this.pointCost*.045);
      this.sweetChain=sweet;
    }
  }

  rally(seconds:number,metres:number) {
    if(seconds<=0) return;
    // Sprint effort rises above jogging pace. Use distance over time so a
    // high refresh rate doesn't charge more energy for the same movement.
    const sprint=Math.max(0,metres-4*seconds);
    this.spend(.65*seconds+(.88*metres+.32*sprint)*(this.character==='maya'?.88:1));
  }

  rest(seconds:number) {
    // A finite break allowance prevents farming stamina by delaying serves.
    const recovered=Math.min(this.restBudget,seconds*this.pointCost*(this.character==='mira'?.18:.15));
    this.remaining=Math.min(this.max,this.remaining+recovered);
    this.restBudget-=recovered;
  }
}
