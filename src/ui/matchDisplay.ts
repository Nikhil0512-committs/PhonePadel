import { GAME_CONFIG } from '../shared/config.js';
import { unlockXP } from '../shared/progression.js';
import type { PlayerSlot } from '../shared/types.js';

export function unlockHint(xp:number) {
  const next = GAME_CONFIG.characters.filter(c=>unlockXP[c.id]>xp)
    .sort((a,b)=>unlockXP[a.id]-unlockXP[b.id])[0];
  if (!next) return '<span class="unlock-note">Full roster unlocked</span>';
  const remaining = unlockXP[next.id]-xp;
  return '<span class="unlock-note">Next · '+next.name+' · '+remaining+' XP left</span>';
}

export function rallyStatus(score:{p1:number;p2:number},server:PlayerSlot,target:number,count:number,finished=false) {
  const {onFireThreshold,blazingThreshold}=GAME_CONFIG.juices;
  const serving=server===1?score.p1:score.p2;
  const receiving=server===1?score.p2:score.p1;
  const matchPoint=!finished && serving+1>=target && serving+1-receiving>=GAME_CONFIG.rules.winBy;
  const heat=count>=blazingThreshold?'Blazing':count>=onFireThreshold?'On Fire':'';
  const label=[matchPoint?'Match Point':'',heat].filter(Boolean).join(' · ');
  const progress=Math.min(blazingThreshold,count);
  const meter='<div class="rally-track '+(heat?'hot':'')+'" role="progressbar" aria-label="Rally progress" aria-valuemin="0" aria-valuemax="'+blazingThreshold+'" aria-valuenow="'+progress+'"><span style="width:'+100*progress/blazingThreshold+'%"></span></div>';
  return {label,meter,matchPoint};
}
