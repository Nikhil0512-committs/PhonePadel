import type { CharacterId, ShotType } from './types.js';

// Capacity is measured in effort points. The HUD reports the fraction left.
export const capacity: Record<CharacterId,number> = {
  jake:100, maya:102, ryan:104, marcus:108, kai:112, mira:116, rowan:120, nia:124, axel:128,
};

export const passives:Record<CharacterId,string>={
  jake:'Steady hands · Drives cost 15% less energy',
  maya:'Light feet · Running costs 12% less energy',
  ryan:'Precision · Sweet spots save an extra 0.5 energy',
  marcus:'Heavy hitter · Smashes cost 25% less energy',
  kai:'Quick hands · Volleys cost 25% less energy',
  mira:'Second wind · Recover 20% more between rallies',
  rowan:'Iron will · Fatigue slows movement by at most 14%',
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
    // Leave fresh footwork intact. Ease into fatigue without a speed cliff.
    const tired=Math.max(0,1-this.remaining/(this.max*.8));
    const fatigue=this.character==='rowan'?.14:.18;
    return 1-fatigue*tired*tired*(3-2*tired);
  }

  private spend(effort:number) {
    this.remaining=Math.max(0,this.remaining-effort);
    // Part of the work accumulates over the game, even across short rallies.
    this.ceiling=Math.max(this.max*.68,this.ceiling-effort*.18);
    this.restBudget=this.max*(this.character==='mira'?.132:.11);
  }

  contact(power:number,shot?:ShotType,sweet=false) {
    const discount=this.character==='jake' && shot==='drive' ? .15
      : this.character==='marcus' && shot==='smash' ? .25
      : this.character==='kai' && shot==='volley' ? .25
      : this.character==='axel' && this.remaining<this.max*.4 ? .20
      : this.character==='nia' && (shot==='drop'||shot==='dink') ? .30 : 0;
    const saving=sweet ? (this.character==='ryan'?1.1:.6) : 0;
    this.spend(Math.max(.1,(.7+1.6*power*power)*(1-discount)-saving));
  }

  rally(seconds:number,metres:number) {
    if(seconds<=0) return;
    // Sprint effort rises above jogging pace. Use distance over time so a
    // high refresh rate doesn't charge more energy for the same movement.
    const sprint=Math.max(0,metres-4*seconds);
    this.spend(.65*seconds+(.63*metres+.16*sprint)*(this.character==='maya'?.88:1));
  }

  rest(seconds:number) {
    // A finite break allowance prevents farming stamina by delaying serves.
    const recovered=Math.min(this.restBudget,seconds*this.max*(this.character==='mira'?.06:.05));
    this.remaining=Math.min(this.ceiling,this.remaining+recovered);
    this.restBudget-=recovered;
  }
}
