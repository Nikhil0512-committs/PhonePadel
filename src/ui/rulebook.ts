import './rulebook.css';
import { GAME_CONFIG } from '../shared/config.js';
import { reward } from '../shared/progression.js';

const { rules, wallRally } = GAME_CONFIG;
type Chapter = { title: string; entries: [string,string][] };
export const chapters: Chapter[] = [
  {title:'Basics',entries:[
    ['Win the rally','Send the ball over the net into the opposite court. Return it before it bounces twice. A fault ends the rally.'],
    ['Win the game',`Only the serving side scores. Medium AI games start at 5. Standard Classic games go to ${rules.pointsToWin}. You can also choose ${rules.targetScoreOptions.filter(n=>n!==rules.pointsToWin).join(', ')}. Always lead by ${rules.winBy} to win. At 10–10 in a game to 11, the next possible win is 12–10.`],
    ['First three shots','Serve diagonally. Let the serve bounce before returning it. Let that return bounce before hitting the third shot. After that, either side may volley from outside the kitchen.'],
    ['Read the court','The kitchen is the seven-foot strip on either side of the net. The arrow shows a right-side serve to the opposite right service box. Left and right are from each player’s perspective.'],
  ]},
  {title:'Serving',entries:[
    ['Start behind the baseline','Face the net. Serve from between the extensions of the centerline and sideline. Touching the baseline or stepping outside the correct service area is a foot fault. The game positions your avatar for you.'],
    ['Serve once',`In Classic, serve within ${rules.serveSeconds} seconds of the score call. Use an upward underhand swing or press Space. The game models a volley serve and uses swing lift to check the underhand motion. A downward serve or expired clock is a fault. There is no second attempt.`],
    ['Aim diagonally','Land in the opposite service box beyond the kitchen line. The centerline, sideline and baseline are in. A serve touching the kitchen line is short. A serve that clips the net and lands legally stays live.'],
    ['Singles scoring','The server’s score comes first. Serve from the right at an even score, including zero, and from the left at an odd score. Win on serve to score one point and switch sides. Lose on serve and the opponent serves next. This is a side out.'],
  ]},
  {title:'Rallies',entries:[
    ['Two-bounce rule','Each team must let its first incoming shot bounce. An early input may queue a stroke, but the game waits for the required bounce. During the rest of the rally, you may return the ball on the fly or after one bounce.'],
    ['Kitchen and volleys','A volley means hitting before the bounce. Keep both feet outside the non-volley zone, including its line. If your forward momentum carries you in after a volley, you fault. Step fully out before volleying again.'],
    ['Short balls','You may enter the kitchen to play a ball that has bounced. A dink or drop can land in the kitchen during a rally. Only the serve must land beyond it.'],
    ['In, out and net','The first bounce must be on the opponent’s side, on or inside the lines. Where the ball touches the ground decides the call. A net clip that crosses stays live. A ball stopped by the net, a shot landing out or a second bounce ends the rally.'],
    ['Who gets the point?','The serving side gets a point if the receivers fault. If the servers fault, the serve changes hands without a point. Once a legal first bounce lands, the receiver must return it even if it runs outside the court.'],
  ]},
  {title:'Doubles',entries:[
    ['Join a team','Choose 2v2 & King. Use a six-digit game code or invite link on each screen. A1 and A2 play B1 and B2. Take an open seat, then mark yourself ready. The host starts the game. Each phone pairs with its own screen.'],
    ['Read 0–0–2','The three numbers are the serving team’s score, receiving team’s score and server number. At the start only one partner serves, so the opening call ends in 2. Losing that first service turn gives the opponents the serve.'],
    ['Rotate the serve','After each side out, the player on the right serves first. Win a point and the same server changes sides with their partner and serves again. Lose the rally and the partner serves from their current side. Lose on server 2 and the other team takes over.'],
    ['Receive and cover','Only the diagonal receiver returns the serve. Receiving partners keep their sides until they score on their own serve. After the return, either partner can play the next incoming ball. Only one hit per team is allowed before the ball goes back.'],
    ['An example','At 4–3–1, win the rally to serve again at 5–3–1 from the other side. Lose the next rally and your partner serves at 5–3–2. Another loss makes the other team serve at 3–5–1.'],
  ]},
  {title:'Modes',entries:[
    ['Classic','Play singles against the AI or a friend in Online 1v1. Online 2v2 uses Classic rules for four friends or two friends against two bots. Easy favors central returns. Hard covers more court and attacks wider.'],
    ['Glass walls','This singles variation adds glass rebounds. The ball must bounce in the correct court before hitting glass. Hitting glass on the fly is a fault. After a legal bounce, play the rebound before a second bounce. The Classic serve clock is off and downward serves get a warning.'],
    ['Wall Rally',`Practice alone and build a streak of returns. The ball must hit the wall before bouncing. Return it after the rebound with up to ${wallRally.bounceAllowedBeforeHit} floor bounces. A miss resets the streak. There are no service turns or match points.`],
    ['Sweet spot','Perfectly timed returns earn a gold flash, a chime and up to 0.6 energy saved. Serves do not qualify. Each character also has an automatic passive shown in the roster.'],
    ['Energy','Running and striking the ball cost energy. Harder hits and longer runs cost more. Below 85% energy, movement slows. At 0%, you move at one fifth of your normal speed during rallies. Aim and shot power stay the same. Short rests restore some energy between rallies. Each game starts fresh. Characters with larger reserves can run longer.'],
    ['Power and control','Above 94% power, flat swings can sail past the baseline. A wide diagonal swing aims near the sideline. Brush up for topspin or ease off. On keyboard, use R for a power drive and Space for a regular shot. A well-timed power drive can land just inside the line.'],
    ['Online series','In Online 1v1 or four-friend doubles, select Best of 3 to race to two wins or Best of 5 to race to three. The opening side alternates each game. Finish a series to start a new one. Leaving the room ends the series.'],
    ['King of the Court','Gather four players under 2v2 & King. Two play singles to 5 while two watch. The winner gains a crown and stays on. The loser goes to the back of the queue. Ready up for the next challenger to serve. First to three crowns wins. Only the two active players earn XP.'],
    ['Co-op challenges','Pair up against bots in games to 5. Win on Easy, beat Medium with a rally of at least four hits, then beat Hard with both partners hitting the ball. Retry missed objectives in the room. Signed-in teammates unlock Solar Flare by clearing the final stage.'],
    ['Friends and rivalries','Open Friends, enter an exact username, then send a request. Accept requests to share online status and challenge friends. The player with more wins this week holds the crown. Your fastest smash is tracked from new matches.'],
    ['Rivals and cosmetics','The Rivalries tab tracks singles and King games between signed-in opponents. Customize your paddle, ball trail and bounce ring from the lobby. Signed-in players keep their choices across devices.'],
    ['Rematch series','Choose Quick · 5 for a shorter online singles game. The guest marks ready before the host starts. Both players must accept the next game. Rematch keeps a running win tally and alternates the opening server. Starting again from the lobby resets the series.'],
    ['Rally meter',`The scoreboard in singles and doubles tracks consecutive hits, including the serve. Reach ${GAME_CONFIG.juices.onFireThreshold} for On Fire and ${GAME_CONFIG.juices.blazingThreshold} for Blazing. These milestones celebrate the rally without changing the score.`],
    ['Super shots','In AI games and Online 1v1, hits and rally wins build your meter. At 100%, arm your character’s special shot with F or the Super button. Your next successful rally hit uses it. Court boundaries, bounce and kitchen rules still apply.'],
    ['XP and unlocks',`Completed AI and co-op games award ${reward(false,true)} XP for a win or ${reward(false,false)} for a loss. Against friends, earn ${reward(true,true)} or ${reward(true,false)} respectively. Use separate signed-in accounts for multiplayer rewards. Practice, tutorials and Wall Rally give no XP. Locked characters show the level you need.`],
  ]},
  {title:'Controls',entries:[
    ['Phone controller','Scan your screen’s QR code or enter its four-letter code on the controller. Calibrate with the phone in your playing hand. Swing toward your target. The game reads speed, direction and contact height. In touch mode, tap to drive or swipe up or down. Release toward the side you want to aim at.'],
    ['Movement','Auto is the default and handles movement in all directions. Assisted tracks sideways while you control depth with the phone rocker or W and S. In doubles, follow your ring and the coverage prompt. In Assisted, hold forward or back to override automatic positioning.'],
    ['Keyboard','Space swings. Hold A or D to aim left or right. W moves forward and S moves back. Press P or Escape to pause or resume.'],
    ['Keyboard shortcuts','Use Z for topspin, X for slice, C for drop, V for volley, B for bandeja, E for lob and Q for smash. Shift + Space plays a soft dink near the net or a drop farther back. A smash works best on a high ball.'],
    ['Play with friends','For Online 1v1, share the host’s invite link or enter the four-letter host code. Doubles uses a separate six-digit game code. Disconnected players have 10 minutes to reconnect. Rejoin with your previous browser or the same account and game code. Completed rounds survive seat changes. King spectators can drop out without pausing play.'],
  ]},
];

export const ruleButton = '<button type="button" class="book-open" data-rulebook>Rulebook</button>';
const diagram = `<svg class="book-court" viewBox="0 0 300 220" role="img" aria-label="Serve from the near right baseline across the kitchen to the far left box as seen from above">
  <rect x="82" y="10" width="136" height="188" fill="#15516b"/>
  <rect x="82" y="74" width="136" height="60" fill="#227765"/>
  <rect x="82" y="10" width="68" height="64" fill="#3adba5" opacity=".48"/>
  <path fill="none" stroke="white" stroke-width="1.5" d="M82 10H218V198H82ZM150 10V74M150 134V198M82 74H218M82 134H218M76 104H224"/>
  <path fill="none" stroke="#ffd34e" stroke-width="3" stroke-dasharray="6 4" d="M184 208L116 42"/>
  <path fill="#ffd34e" d="M113 35l-1 17 13-6Z"/><circle cx="184" cy="208" r="6" fill="#ffd34e"/>
  <g fill="white" font-size="12" font-weight="600"><text x="16" y="45">Target</text><text x="230" y="108">Net</text><text x="10" y="93">Kitchen</text><text x="200" y="215">Serve</text></g>
  <path stroke="white" d="M61 41H96M61 89H96"/>
</svg>`;

export function closeRulebook() {
  document.querySelector<HTMLDialogElement>('dialog.game-book')?.close();
}

export function openRulebook() {
  if(document.querySelector('dialog[open]')) return;
  const modal=document.createElement('dialog');
  modal.className='game-book';
  modal.setAttribute('aria-labelledby','book-title');
  modal.innerHTML=`<header><h2 id="book-title">Rulebook</h2><button type="button" aria-label="Close rulebook">Close</button></header>
    <input type="search" placeholder="Search all rules" aria-label="Search all rules" />
    <nav aria-label="Rulebook topics">${chapters.map(c=>`<button type="button">${c.title}</button>`).join('')}</nav>
    <div class="book-body" tabindex="0"></div>`;
  document.body.append(modal);
  const field=modal.querySelector('input')!;
  const body=modal.querySelector<HTMLElement>('.book-body')!;
  const buttons=modal.querySelectorAll('nav button');
  let selected=0;
  function draw(){
    const terms=field.value.trim().toLowerCase().replace(/\b2[ -]bounce/, 'two bounce').split(/\s+/).filter(Boolean);
    const search=terms.length>0;
    buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(!search && i===selected)));
    body.innerHTML=chapters.map((c,i)=>{
      if(!search && i!==selected) return '';
      const rows=c.entries.filter(([heading,copy])=>terms.every(t=>(c.title+' '+heading+' '+copy).toLowerCase().includes(t)));
      if(!rows.length) return '';
      return (search?`<div class="book-topic">${c.title}</div>`:'')+
        rows.map(([h,p])=>`<article><h3>${h}</h3><p>${p}</p>${h==='Read the court'?diagram:''}</article>`).join('');
    }).join('') || '<p>No matching rules. Try “serve”, “kitchen” or “doubles”.</p>';
    body.scrollTop=0;
  }
  buttons.forEach((b,i)=>b.addEventListener('click',()=>{selected=i;field.value='';draw();}));
  modal.querySelector('header button')!.addEventListener('click',()=>modal.close());
  modal.addEventListener('close',()=>modal.remove(),{once:true});
  field.addEventListener('input',draw);
  draw();
  modal.showModal();
}
