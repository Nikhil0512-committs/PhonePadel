import type { PlayerSlot, ShotType } from '../shared/types.js';
import type { PointOutcome, RulesState } from '../shared/rules.js';
import { GAME_CONFIG } from '../shared/config.js';

export interface Encounter {
  mine:number; theirs:number;
  wins?:number; losses?:number;
  series?:{p1:number;p2:number};
}
type Score = Pick<RulesState, 'p1' | 'p2' | 'winner' | 'pointsToWin'>;
type Result = Pick<PointOutcome, 'winner' | 'scored' | 'reason'>;

function canFinish(own: number, other: number, target: number): boolean {
  return own + 1 >= target && own + 1 - other >= GAME_CONFIG.rules.winBy;
}

// Only the host writes commentary. The same line is sent to both screens.
export class MatchCommentary {
  private lastShot: ShotType = 'serve';
  private hits = 0;
  private offGlass = false;
  private fastest = 0;
  private lastSpeed = 0;
  private penultimate: ShotType = 'serve';
  private matchSaves: Record<PlayerSlot, number> = {1:0,2:0};
  private lastScorer?: PlayerSlot;
  private run = 0;
  private deficits = {1:0,2:0};
  private previous?: Encounter;
  private gap = {1:0,2:0};
  private lastLineAt = -Infinity;
  private recent = new Map<string, number>();
  private serial = 0;

  private say(now: number, category: string, lines: string[]): string {
    // Choose among the least recently used variants, even when names change.
    const ages = lines.map((_, i) => this.recent.get(category + i) ?? 0);
    const oldest = Math.min(...ages);
    const options = ages.flatMap((age, i) => age === oldest ? [i] : []);
    const index = options[Math.floor(Math.random() * options.length)]!;
    this.recent.set(category + index, ++this.serial);
    this.lastLineAt = now;
    return lines[index]!;
  }

  opening(now: number, server: string, receiver: string, target: number, previous?:Encounter): string {
    this.previous=previous;
    if(previous) {
      const {mine,theirs,wins,losses,series}=previous;
      const last=Math.max(mine,theirs)+' to '+Math.min(mine,theirs);
      if(series && series.p1===series.p2 && series.p1)
        return this.say(now,'even',['Series tied at '+series.p1+' apiece. '+server+' serves.']);
      if(wins!==undefined && losses!==undefined && wins+losses>1) {
        const record=wins===losses ? 'Even at '+wins+' wins each.' :
          'Head to head, '+Math.max(wins,losses)+' to '+Math.min(wins,losses)+'.';
        return this.say(now,'record',[record+' Last game, '+last+'.']);
      }
      return this.say(now,'rematch',[
        'Last time it ended '+last+'. '+server+' to serve.',
        'A rematch after that '+last+' finish. '+receiver+' receives.',
      ]);
    }
    return this.say(now, 'opening', [
      server + ' against ' + receiver + '. Game to ' + target + '.',
      'First serve to ' + server + '. Play to ' + target + '.',
      receiver + ' to receive. ' + server + ' gets us underway.',
    ]);
  }

  wall(now: number, count: number, best: number): string | undefined {
    if (now - this.lastLineAt < 4500) return;
    if (best >= 5 && count === best + 1) return this.say(now, 'best', [
      'New personal best! ' + count + ' returns.', count + '! The old record is gone.', 'A new mark at ' + count + '!',
    ]);
    if (count === 5 || count % 10 === 0) return this.say(now, 'wall', [
      count + ' in a row. Nice rhythm.', 'That makes ' + count + ' clean returns!', 'Still going at ' + count + '!',
    ]);
  }

  glass(): void {
    this.offGlass = true;
  }

  shot(now: number, name: string, shot: ShotType, speed = 0, special?: string): string | undefined {
    const previous = this.lastShot;
    this.penultimate = previous;
    this.lastSpeed = speed;
    const recovered = this.offGlass;
    this.offGlass = false;
    const record = this.fastest > 0 && speed >= this.fastest + 4 && speed >= 60;
    this.fastest = Math.max(speed, this.fastest);
    this.lastShot = shot;
    this.hits++;
    if (now - this.lastLineAt < 6500) return;
    if (special) return this.say(now, 'special', [
      name + ' unleashes ' + special + '!', 'Here comes ' + special + '!', special + '! What a hit!',
    ]);
    if (recovered) return this.say(now, 'recovery', [
      name + ' reads the glass!', 'Off the wall and back in play!', 'What a pickup off the glass!',
    ]);
    if (record) return this.say(now, 'pace', [
      speed + ' kilometers an hour!', 'Fastest return yet from ' + name + '!', 'That leaves the paddle at ' + speed + ' kilometers an hour!',
    ]);
    if (previous === 'smash') return this.say(now, 'save', [
      'How did ' + name + ' get that back?', 'Somehow, still alive!', name + ' survives the smash!',
    ]);
    if (shot === 'smash' && previous === 'lob') return this.say(now, 'overhead', [
      'That lob sat up!', name + ' reads the lob!', 'A smash off the lob!',
    ]);
    if (this.hits === 12 || this.hits === 20) return this.say(now, 'marathon', [
      this.hits + ' shots. Still no opening.', name + ' keeps it alive after ' + this.hits + ' shots.',
    ]);
  }

  point(now: number, state: Score, result: Result, winner: string): string | undefined {
    const { p1, p2, pointsToWin } = state;
    const [own, other] = result.winner === 1 ? [p1, p2] : [p2, p1];
    const shots = this.hits;
    const shot = this.lastShot;
    this.hits = 0;
    this.offGlass = false;
    this.lastShot = 'serve';
    if (result.scored) {
      this.gap[1]=Math.max(this.gap[1],p2-p1);
      this.gap[2]=Math.max(this.gap[2],p1-p2);
      this.deficits[1]=Math.max(this.deficits[1],p2-p1);
      this.deficits[2]=Math.max(this.deficits[2],p1-p2);
      this.run = this.lastScorer === result.winner ? this.run + 1 : 1;
      this.lastScorer = result.winner;
    }
    const score = own + ' to ' + other;
    const say = (key: string, ...lines: string[]) => this.say(now, key, lines);
    const deficit=this.deficits[result.winner];
    const gap=this.gap[result.winner];
    if(result.scored && own>=other) this.gap[result.winner]=0;
    if(state.winner && deficit>=2)
      return say('rallyWin','Down '+deficit+' at one stage. '+winner+' wins '+score+'!');
    if(state.winner && this.previous && (this.previous.mine>this.previous.theirs)!==(result.winner===1))
      return say('revenge',winner+' turns the tables! '+score+'.');
    if (state.winner) return say('finish',
      'Game to ' + winner + '! ' + score + '.', winner + ' closes it out, ' + score + '!',
      'That does it! ' + winner + ' wins, ' + score + '!');
    if (!result.scored && canFinish(other, own, pointsToWin)) {
      const saves = ++this.matchSaves[result.winner];
      if (saves > 1) return say('escape',
        'Match points saved: ' + saves + '. ' + winner + ' to serve.',
        winner + ' survives another match point.');
      return say('saved', 'Match point saved by ' + winner + '!', 'Still in it! ' + winner + ' gets the serve.',
        'Not over yet! ' + winner + ' holds on.');
    }
    if (canFinish(own, other, pointsToWin))
      return say('chance', winner + ' serves for the match.', 'One more for ' + winner + '!',
        'Match point for ' + winner + '.', winner + ' can finish it here.');
    if (result.scored && own === other && own >= pointsToWin - 1)
      return say('deuce', 'Deuce! Two clear to win.', 'Level at ' + own + ' apiece!', 'Back to deuce. What a finish!');
    if (now - this.lastLineAt < 3000) return;
    if(result.scored && gap>=2 && own===other)
      return say('level',winner+' comes back from '+gap+' down. '+own+' all!');
    if (result.scored && this.run >= 3 && own === other)
      return say('comeback', 'All the way back! ' + own + ' all.', winner + ' draws level after ' + this.run + ' straight!');
    if (result.scored && (this.run === 3 || this.run === 5))
      return say('run', this.run + ' straight points for ' + winner + '!', winner + ' strings together ' + this.run + '!',
        'That makes ' + this.run + ' in a row!');
    if (shots >= 8) return say('long',
      shots + ' shots! ' + winner + ' takes the rally.', winner + ' wins a ' + shots + ' shot battle!',
      'What a rally! ' + winner + ' comes through.');
    if (result.scored && own === other)
      return say('tie', 'All square at ' + own + '.', winner + ' pulls even.', 'Nothing between them. ' + own + ' all.');
    if (result.scored && own === other + 1 && other > 0)
      return say('lead', winner + ' edges ahead.', score + '. Advantage ' + winner + '.', winner + ' noses in front!');
    // The umpire banner already reports faults. Save the commentary for
    // combinations and turning points that add information to the score.
    if (now - this.lastLineAt < 8000) return;
    if (!result.reason.toLowerCase().includes('bounced twice')) return;
    if (shot === 'smash' && this.penultimate === 'lob')
      return say('shortlob', winner + ' reads the lob and puts it away.',
        'That lob gave ' + winner + ' room for the overhead.');
    if (shot === 'drop' && this.penultimate === 'drive')
      return say('touch', winner + ' takes all the pace off that drive.',
        'A full drive comes back as a drop. Two bounces.');
    if (shot === 'lob') return say('lobwin', winner + ' finds the space behind.',
      'The lob lands. No way back for the return.');
    if (shot === 'serve') return say('ace', 'An ace for ' + winner + '.', winner + ' wins it on the serve.');
    if (this.lastSpeed >= 50 && shots > 2)
      return say('finishSpeed', winner + ' ends it with a ' + this.lastSpeed + ' km/h ' + shot + '.',
        shots + ' shots. A ' + this.lastSpeed + ' km/h finish from ' + winner + '.');
  }
}
