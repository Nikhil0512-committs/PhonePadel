import { randomUUID } from 'node:crypto';
import { reward } from '../src/shared/progression.js';
import type { Store } from './accounts.js';
import type { DoublesGame } from './doublesGame.js';
import type { Member } from '../src/shared/doubles.js';

export type Competitor = Member & {userId?:string};

export async function saveDoubles(db: Store, game: DoublesGame, players: Competitor[]) {
  const {target,theme,bots,difficulty}=game.options;
  const {p1,p2,winner,longestRally}=game.rules;
  if(game.options.king) {
    const a=players[0], b=players[2];
    if(!winner || !a?.userId || !b?.userId || a.userId===b.userId) throw Error('Invalid singles');
    const setup={online:true,king:true,target,theme,difficulty,ruleset:'classic',player:a.character,opponent:b.character};
    const stats={speed:game.speed,smash1:game.smash[0],smash2:game.smash[2],rally:longestRally,hits1:game.hits[0],hits2:game.hits[2],perfect1:game.perfect[0],perfect2:game.perfect[2]};
    const xp1=reward(true,winner===1),xp2=reward(true,winner===2);
    await db.query(`insert into phonepadel.matches(id,host,guest,setup,stats,p1,p2,xp1,xp2,started,finished)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,now()-$10::float*interval '1 second',now())`,
      [randomUUID(),a.userId,b.userId,JSON.stringify(setup),JSON.stringify(stats),p1,p2,xp1,xp2,game.time]);
    return [xp1,0,xp2,0];
  }
  const humans=players.slice(0,bots?2:4);
  if(!winner || players.length!==4 || humans.some(p=>!p.userId) ||
    new Set(humans.map(p=>p.userId)).size!==humans.length) throw Error('Incomplete doubles result');
  const match=randomUUID();
  const rows=humans.map((player,i)=>{
    const other=i<2?2:0;
    const setup={online:!bots,stage:game.options.stage,cleared:challengeCleared(game),target,theme,difficulty,ruleset:'classic',player:player.character,
      opponent:players[other]!.character,doubles:{match,partner:players[i^1]!.name,
        rivals:players[other]!.name+' + '+players[other+1]!.name}};
    const stats={speed:game.speed,rally:longestRally,hits1:game.hits[i],perfect1:game.perfect[i]};
    return {id:randomUUID(),host:player.userId,setup,stats,p1:i<2?p1:p2,p2:i<2?p2:p1,
      xp:reward(!bots,winner===(i<2?1:2))};
  });
  // Insert each player's perspective atomically into the existing history.
  await db.query(`insert into phonepadel.matches(id,host,setup,stats,p1,p2,xp1,started,finished)
    select id,host,setup,stats,p1,p2,xp,now()-$2::float*interval '1 second',now()
    from jsonb_to_recordset($1::jsonb) as x(id uuid,host uuid,setup jsonb,stats jsonb,p1 int,p2 int,xp int)`,
    [JSON.stringify(rows),game.time]);
  return rows.map(r=>r.xp);
}

export function challengeCleared(game:DoublesGame) {
  if(game.rules.winner!==1 || !game.options.bots) return false;
  switch(game.options.stage) {
    case 0: return true;
    case 1: return game.rules.longestRally>=4;
    case 2: return !!(game.hits[0] && game.hits[1]);
    default: return false;
  }
}
