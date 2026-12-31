import type { CharacterId, CourtRuleset, CourtTheme, Difficulty } from './types.js';

export const unlockXP: Record<CharacterId, number> = {
  jake: 0, maya: 0, ryan: 100, marcus: 300, kai: 600, mira: 1000, rowan: 1500, nia: 2000, axel: 2600, zane: 3300, aria: 4100, rex: 5000,
};
export const level = (xp: number) => 1 + Math.floor(xp / 100);
export const reward = (online: boolean, won: boolean) => online ? (won ? 150 : 50) : (won ? 100 : 30);

export interface MatchSetup {
  id: string;
  online: boolean;
  target: number;
  theme: CourtTheme;
  ruleset: CourtRuleset;
  difficulty: Difficulty;
  player: CharacterId;
  opponent: CharacterId;
}
export interface HistoryEntry extends MatchSetup {
  king?:boolean; stage?:number; cleared?:boolean;
  doubles?: {partner:string; rivals:string};
  played: string;
  rival: string;
  mine: number;
  theirs: number;
  xp: number;
  rally: number;
  hits: number;
  perfect: number;
  speed: number;
}
// Stable item keys are stored on accounts. Match history is the earnings ledger.
export const coinReward=(won:boolean)=>won?50:20;
export const courtPrices={tokyo:150,royal:250,volcano:350} as const;
export const premiumCourts=Object.keys(courtPrices) as (keyof typeof courtPrices)[];
export function courtAvailable(theme:CourtTheme,owned:readonly string[]=[]){
  return !Object.hasOwn(courtPrices,theme) || owned.includes(theme);
}

export const finishes = [
  {name:'Original', color:'', xp:0},
  {name:'Lagoon', color:'#38f5ce', xp:0},
  {name:'Orchid', color:'#df86ff', xp:0},
  {name:'Glacier', color:'#76cdff', xp:300},
  {name:'Ember', color:'#ff6046', xp:750},
  {name:'Solar Flare', color:'#ffce38', xp:0, challenge:true},
  {name:'Acid Lime', color:'#c3ff38', xp:0, key:'lime', price:80},
  {name:'Hot Pink', color:'#ff308c', xp:0, key:'pink', price:120},
  {name:'Ultraviolet', color:'#834aff', xp:0, key:'uv', price:180},
];
export const shopPrices=new Map<string,number>(Object.entries(courtPrices));
for(const finish of finishes) if(finish.key) shopPrices.set(finish.key,finish.price);

export type Gear = {paddle:number;trail:number;impact:number};
export const defaultGear:Gear={paddle:0,trail:0,impact:0};
export function available(id:number,xp:number,solar:boolean,owned:readonly string[]=[]) {
  const item=finishes[id];
  return Number.isInteger(id) && !!item && (!item.key || owned.includes(item.key)) && xp>=item.xp && (!item.challenge || solar);
}
export function mastery(wins:number) {
  const tier=wins>=10?3:wins>=5?2:wins>=3?1:0;
  return {
    tier, title:['Rookie','Contender','Ace','Legend'][tier]!,
    next:['3 wins · Signature paddle','5 wins · Champion jersey','10 wins · Victory spin','Mastered'][tier]!,
    celebration:['Paddle salute','Paddle salute','Victory jump','Victory spin'][tier]!,
  };
}

export interface Profile {
  coins?:number;
  owned?:string[];
  gear?:Gear;
  solar?:boolean;
  name: string;
  xp: number;
  wins: number;
  losses: number;
  mastery?:Partial<Record<CharacterId,number>>;
  history: HistoryEntry[];
}

export function cosmeticIds(value:unknown):Gear {
  const g=value as Partial<Gear>|null;
  const id=(n:unknown)=>typeof n==='number' && Number.isInteger(n) && n>=0 && n<finishes.length?n:0;
  return {paddle:id(g?.paddle),trail:id(g?.trail),impact:id(g?.impact)};
}
