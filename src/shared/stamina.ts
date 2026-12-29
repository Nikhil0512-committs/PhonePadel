import type { CharacterId, ShotType } from './types.js';

// Capacity is measured in effort points. The HUD reports the fraction left.
export const capacity: Record<CharacterId,number> = {
  jake:100, maya:105, ryan:113, marcus:121, kai:129, mira:137, rowan:145, nia:153, axel:162,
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
  axel:'Last stand · Hits cost 20% less below 40% energy',
};
export class Stamina {
  private remaining: number;
  private ceiling: number;
  private restBudget=0;
  readonly max:number;

  constructor(readonly character:CharacterId) {
    this.max=capacity[character];
    this.remaining=this.ceiling=this.max;
  }

  get percent() { return Math.round(100*this.remaining/this.max); }

  get speedFactor() {
    // Full stride above 96%. Continuous effort matters most near exhaustion.
    // Rowan resists fatigue mid-rally but runs out like everyone else.
    const tired=Math.max(0,1-this.remaining/(this.max*.96));
    const strain=tired*(.64+.36*tired);
    const resist=this.character==='rowan' ? .32*strain*(1-strain) : 0;
    return 1-.8*strain+resist;
  }

  private spend(effort:number) {
    this.remaining=Math.max(0,this.remaining-effort);
    // Part of the work accumulates over the game, even across short rallies.
    this.ceiling=Math.max(this.max*.58,this.ceiling-effort*.21);
    this.restBudget=this.max*(this.character==='mira'?.132:.11);
  }

  contact(power:number,shot?:ShotType,sweet=false) {
    const discount=this.character==='jake' && shot==='drive' ? .15
      : this.character==='marcus' && shot==='smash' ? .25
      : this.character==='kai' && shot==='volley' ? .25
      : this.character==='axel' && this.remaining<this.max*.4 ? .20
      : this.character==='nia' && (shot==='drop'||shot==='dink') ? .30 : 0;
    const saving=sweet ? (this.character==='ryan'?1.25:.75) : 0;
    this.spend(Math.max(.1,(1.1+2.2*power*power)*(1-discount)-saving));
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
    const recovered=Math.min(this.restBudget,seconds*this.max*(this.character==='mira'?.06:.05));
    this.remaining=Math.min(this.ceiling,this.remaining+recovered);
    this.restBudget-=recovered;
  }
}
