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
  private effort=0;
  private restBudget=0;
  readonly max:number;

  constructor(readonly character:CharacterId) {
    this.max=capacity[character];
    this.remaining=this.max;
  }

  get percent() { return Math.floor(100*this.remaining/this.max); }

  get reachFactor() {
    return 1-.28*Math.max(0,1-this.remaining/(this.max*.4));
  }

  get speedFactor() {
    // Continuous effort matters most near exhaustion.
    // Rowan resists fatigue mid-rally but runs out like everyone else.
    const tired=Math.max(0,1-this.remaining/this.max);
    const strain=tired*(.64+.36*tired);
    const resist=this.character==='rowan' ? .32*strain*(1-strain) : 0;
    return 1-.8*strain+resist;
  }

  private spend(effort:number) {
    // Charge incremental work against a 1.58-point rally budget. The
    // difference of the two fractions is independent of simulation rate.
    const before=this.effort;
    this.effort+=effort;
    const cost=1.58*1.75*effort/((before+1.75)*(this.effort+1.75));
    this.remaining=Math.max(0,this.remaining-cost);
    this.restBudget=0;
  }

  endRally() {
    this.restBudget=this.effort>0 ? this.max*(this.character==='mira'?.00084:.0007) : 0;
    this.effort=0;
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
    const recovered=Math.min(this.restBudget,seconds*this.max*(this.character==='mira'?.0006:.0005));
    this.remaining=Math.min(this.max,this.remaining+recovered);
    this.restBudget-=recovered;
  }
}
