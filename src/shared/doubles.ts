import type { Gear } from './progression.js';
import type { CharacterId, CourtTheme, Difficulty, Handedness, PlayerSlot, ShotType, SwingSide, TimingLabel, Vec3 } from './types.js';
import type { RulesState } from './rules.js';

export const team = (seat: number): PlayerSlot => seat < 2 ? 1 : 2;
export const seatLabel = (seat: number) => (seat < 2 ? 'A' : 'B') + (seat % 2 + 1);
export type Format = 1 | 3 | 5;
export function formatOf(input:unknown):Format { return input===3 || input===5 ? input : 1; }
export function seriesWon(bestOf:Format, a:number, b:number) {
  return bestOf>1 && Math.max(a,b)>bestOf/2;
}
export const challenges = [
  {name:'Break the ice', goal:'Win against Easy', difficulty:'easy', theme:'fjord'},
  {name:'Long game', goal:'Beat Medium with a 4-hit rally', difficulty:'medium', theme:'sakura'},
  {name:'Double impact', goal:'Beat Hard with a hit from each partner', difficulty:'hard', theme:'orbit'},
] as const;
export interface Options {
  king?:boolean; stage?:number; bestOf?:Format; opener?:1|2;
  bots: boolean; target: number; theme: CourtTheme; difficulty: Difficulty;
}
export interface Member { gear?:Gear; name: string; character: CharacterId; hand: Handedness; ready: boolean; online: boolean }
export interface Frame {
  energy?:number[];
  time: number;
  bothHit?:boolean;
  serveSeconds: number;
  positions: Vec3[];
  ball: Vec3;
  landing: Vec3 | null;
  rules: RulesState;
  server: number;
  receiver: number;
  second: boolean;
  right: boolean;
  notice: string;
  paused: boolean;
  cover: number;
  hit: { timing?:TimingLabel; power?:number; sweet?:boolean; id: number; seat: number; shot: ShotType; side: SwingSide; pos: Vec3 } | null;
  bounce: { id: number; pos: Vec3 } | null;
}
export interface Lobby extends Options {
  introMs?:number;
  code: string;
  seats: (Member | null)[];
  host: number;
  me: number;
  token: string;
  playing: boolean;
  ranked: boolean;
  reward?: number;
  series?: [number,number];
  crowns?: number[];
  cleared?: boolean;
  round?:number;
}
