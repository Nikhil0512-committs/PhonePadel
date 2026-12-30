import { imageUrl } from '../media.js';
import './home.css';
import { GAME_CONFIG } from '../shared/config.js';
import { unlockXP, reward } from '../shared/progression.js';
import { capacity, passives } from '../shared/stamina.js';

const courts = ['tokyo','royal','volcano'] as const;
const roster = [...GAME_CONFIG.characters].sort((a,b)=>unlockXP[a.id]-unlockXP[b.id]);
const modes = [
  ['Solo','Vs AI','Choose Easy, Medium or Hard. Practise a return in Wall Rally, then play for points against an AI rival.'],
  ['2 players','Online singles','Send a friend your invite link. Play one game or settle the rivalry with a best-of-three or best-of-five series.'],
  ['4 players','Online doubles','Bring four screens and split into teams. Follow your player ring, call the ball and cover your partner.'],
  ['2 players','Co-op','Team up against two bots or tackle three challenge stages together. Clear all three while signed in to unlock Solar Flare.'],
  ['4 players','King of the Court','Two play while the others watch. Win to stay on court, take on the next challenger and race to three crowns.'],
];
const logo = '<a href="/" class="brand"><img src="/paddle.svg" width="39" height="39" alt="">PhonePadel</a>';
const play = '<a class="primary" href="/play?signup=1">Play free <span aria-hidden="true">↗</span></a>';
const app = document.querySelector<HTMLElement>('#app')!;
app.innerHTML = `
<header class="wrap">${logo}
  <nav><a href="#how">How to play</a><a href="#modes">Modes</a><a href="#players">Players</a><a href="#faq">FAQ</a></nav>
  <a class="login" href="/play">Log in</a>${play}
</header>
<main>
  <section class="wrap hero">
    <div class="pitch">
      <div class="kicker"><i></i> 3D pickleball · In your browser</div>
      <h1>Your phone.<br><em>Your paddle.</em></h1>
      <p>Put the court on your big screen. Swing your phone to serve, slice and smash against friends or the AI.</p>
      <div class="actions">${play}<a href="#how">How to play ↓</a></div>
      <small>No app download · Phone required to start</small>
    </div>
    <figure>
      <div class="court"><img class="view" crossorigin="anonymous" src="${imageUrl(`/courts/tokyo.webp`)}" alt="Neon Tokyo pickleball court in PhonePadel" fetchpriority="high" width="1920" height="1320">
      <span class="in-game">In-game view</span></div>
      <figcaption><div aria-live="polite"><small>Featured court <span id="number">01 / 03</span></small><strong id="court-name">Neon Tokyo</strong></div>
        <button aria-label="Previous court" data-step="-1">←</button><button aria-label="Next court" data-step="1">→</button>
      </figcaption>
    </figure>
  </section>
  <div class="paper">
    <section class="wrap block" id="how">
      <div class="kicker">How to play</div>
      <h2>From sofa to first serve.</h2>
      <div class="steps">
        <article><span>01</span><h3>Open the court</h3><p>Launch the game on a computer or connect it to a TV. Sign in to save XP and leave the pairing code on screen.</p></article>
        <article><span>02</span><h3>Pair your phone</h3><p>Scan the lobby QR code with your camera. Allow motion and calibrate your grip, or choose touch controls. Each online player pairs with their own screen.</p></article>
        <article><span>03</span><h3>Start from your phone</h3><p>Pick a mode, player and court on your phone. Tap Start match, then watch the glowing arrow on the big screen to see whose turn it is.</p></article>
      </div>
      <aside><b>Give yourself room to swing.</b> Clear the space around you, use a wrist strap and keep a firm grip on your phone.</aside>
    </section>
  </div>
  <section class="wrap block split" id="modes">
    <div><div class="kicker">Game modes</div><h2>Who's playing?</h2>
    <p>Train solo or bring up to three friends. Explore nine courts, from Neon Tokyo to Volcanic Island.</p>
    <div class="tiles">${(['tokyo','royal','volcano','sakura','fjord','orbit','coastline','skyline','baseline'] as const).map(key=>`<div><img loading="lazy" alt="" crossorigin="anonymous" src="${imageUrl(`/courts/${key}.webp`)}">${GAME_CONFIG.themes[key].label}</div>`).join('')}</div></div>
    <div class="modes">${modes.map(([count,title,copy])=>`<article><small>${count}</small><h3>${title}</h3><p>${copy}</p></article>`).join('')}</div>
  </section>
  <section class="wrap block" id="players">
    <div class="kicker">Player roster</div><h2>Find your play style.</h2>
    <p>Start with Jake or Maya. Earn XP to unlock ten more players, including three Legends. Select a portrait to compare abilities.</p>
    <div class="roster">${roster.map((c,i)=>`<button data-index="${i}" aria-pressed="${!i}"><img loading="lazy" crossorigin="anonymous" src="${imageUrl(`/portraits/${c.id}.webp`)}" alt="">${c.name}</button>`).join('')}</div>
    <div class="bio" aria-live="polite"></div>
  </section>
  <div class="paper">
    <section class="wrap block split" id="faq">
      <div><div class="kicker">FAQ</div><h2>Before you serve.</h2></div>
      <div>
        <details open><summary>What’s the difference between Auto and Assisted?</summary><p>Auto handles both sideways and front-to-back movement. You aim and time your shots. Assisted keeps sideways tracking on and lets you move forward or back with your phone buttons or W and S. Change it in Match settings on your phone or while paused.</p></details>
        <details><summary>Can I play without motion sensors?</summary><p>Yes. Choose the touch pad on your phone. Tap to drive, swipe to change the shot and release toward your target. On a keyboard, use Space to hit and A or D to aim.</p></details>
        <details><summary>How do energy and super shots work?</summary><p>Chasing the ball and swinging use energy. Tired players move more slowly. Time contact in the sweet spot to save energy. In singles, fill the super meter and arm your special shot before swinging.</p></details>
        <details><summary>How do I earn XP?</summary><p>A completed AI match earns ${reward(false,true)} XP for a win or ${reward(false,false)} for a loss. Online singles award ${reward(true,true)} for a win or ${reward(true,false)} for a loss. Sign in to save results, unlock players and compare rivalry records with friends.</p></details>
        <details><summary>Where can I learn the rules?</summary><p>Open Rulebook in the lobby for scoring, serves, the two-bounce rule and kitchen faults. After a match, open Match analysis to see where your shots landed.</p></details>
      </div>
    </section>
  </div>
</main>
<footer class="wrap">${logo}${play}</footer>`;

let courtIndex=0;
app.querySelectorAll<HTMLButtonElement>('[data-step]').forEach(button=>{
  button.onclick=()=>{
    courtIndex=(courtIndex+Number(button.dataset.step)+courts.length)%courts.length;
    const key=courts[courtIndex]!;
    const name=GAME_CONFIG.themes[key].label;
    const view=app.querySelector<HTMLImageElement>('.view')!;
    view.crossOrigin='anonymous'; view.src=imageUrl(`/courts/${key}.webp`);
    view.alt=name+' pickleball court in PhonePadel';
    app.querySelector('#court-name')!.textContent=name;
    app.querySelector('#number')!.textContent=`0${courtIndex+1} / 03`;
  };
});
const players=app.querySelectorAll<HTMLButtonElement>('[data-index]');
function selectPlayer(index:number){
  const c=roster[index]!;
  players.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(index===i)));
  app.querySelector('.bio')!.innerHTML=`<div><small>${unlockXP[c.id]?unlockXP[c.id]+' XP':'Starter'}</small><h3>${c.name} · ${c.styleTag}</h3></div>
    <div><small>Energy</small>${capacity[c.id]}</div><div><small>Super shot</small>${c.superName}</div><div><small>Passive</small>${passives[c.id]}</div>`;
}
players.forEach((btn,i)=>btn.onclick=()=>selectPlayer(i));
selectPlayer(0);
if(location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
