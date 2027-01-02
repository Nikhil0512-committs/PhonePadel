import '@fontsource/anton/latin-400.css';
import { paintSkyline } from './skyline.js';
import { imageUrl } from '../media.js';
import './home.css';
import './stadium.css';
import { GAME_CONFIG } from '../shared/config.js';
import { unlockXP, reward } from '../shared/progression.js';
import { capacity, passives } from '../shared/stamina.js';

const courts = ['tokyo','royal','volcano','sakura','fjord','orbit','coastline','skyline','baseline'] as const;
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
  <nav><a href="#how">How to play</a><a href="#modes">Modes</a><a href="#players">Players</a><a href="#arenas">Arenas</a><a href="#faq">FAQ</a></nav>
  <a class="login" href="/play">Log in</a>${play}
</header>
<main>
  <section class="wrap hero">
    <div class="skyline" aria-hidden="true"></div>
    <div class="pitch">
      <div class="kicker"><i></i> Motion pickleball</div>
      <h1><span>Your phone.</span><br><em>Your paddle.</em></h1>
      <p>Pair your phone with your big screen. Swing to serve, slice and smash in a live game of pickleball.</p>
      <div class="actions">${play}<a href="#how">How to play ↓</a></div>
      <div class="hero-meta"><small>No app needed &nbsp; / &nbsp; 1–4 players</small>
      <button class="intro-control" hidden>Skip intro →</button></div>
    </div>
    <figure>
      <div class="court"><img class="view" crossorigin="anonymous" src="${imageUrl(`/courts/tokyo.webp`)}" alt="Neon Tokyo pickleball court in PhonePadel" fetchpriority="high" width="1920" height="1320">
      <div class="journey"><div class="cosmos" aria-hidden="true"></div></div>
      <div class="chapters" hidden>
        <a href="#how">Setup</a><a href="#modes">Modes</a><a href="#players">Players</a><a href="#arenas">Arenas</a><a href="#faq">FAQ</a><a href="#finish">Play</a>
        <button aria-label="Pause rally">Ⅱ</button>
      </div>
      <button class="launch">Smash ↗</button>
      <button class="fly" aria-pressed="false"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5"/><circle cx="12" cy="12" r="4"/></svg><span>Courtside</span></button>
      <button class="freeze" aria-label="Pause rally">Ⅱ</button>
      <span class="spin-hint"><svg aria-hidden="true" width="22" height="18" viewBox="0 0 24 18" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M8 14C-3 12 0 4 12 4s15 8 5 10M19 10l-3 4 5 2"/></svg>Drag to orbit</span></div>
      <figcaption><div aria-live="polite"><small>Arena <span id="number">01 / 09</span></small><strong id="court-name">Neon Tokyo</strong></div>
        <button aria-label="Previous court" data-step="-1">←</button><button aria-label="Next court" data-step="1">→</button>
      </figcaption>
    </figure>
  </section>
  <div class="paper">
    <section class="wrap block" id="how">
      <div class="kicker">01 &nbsp; / &nbsp; How to play</div>
      <h2>From sofa to first serve.</h2>
      <button class="demo motion-only">Swing the phone ↗</button>
      <div class="steps">
        <article><span>01</span><h3>Open the court</h3><p>Launch the game on a computer or connect it to a TV. Sign in to save XP and leave the pairing code on screen.</p></article>
        <article><span>02</span><h3>Pair your phone</h3><p>Scan the lobby QR code with your camera. Allow motion and calibrate your grip, or choose touch controls. Each online player pairs with their own screen.</p></article>
        <article><span>03</span><h3>Start from your phone</h3><p>Pick a mode, player and court on your phone. Tap Start match, then watch the glowing arrow on the big screen to see whose turn it is.</p></article>
      </div>
      <aside><b>Give yourself room to swing.</b> Clear the space around you, use a wrist strap and keep a firm grip on your phone.</aside>
    </section>
  </div>
  <section class="wrap block split" id="modes">
    <div><div class="kicker">02 &nbsp; / &nbsp; Game modes</div><h2>Who's playing?</h2>
    <p>Train solo or bring up to three friends. Explore nine courts, from Neon Tokyo to Volcanic Island.</p>
    </div>
    <div class="modes">${modes.map(([count,title,copy])=>`<article><small>${count}</small><h3>${title}</h3><p>${copy}</p></article>`).join('')}</div>
  </section>
  <section class="wrap block" id="players">
    <div class="kicker">03 &nbsp; / &nbsp; Player roster</div><h2>Find your play style.</h2>
    <p>Start with Jake or Maya. Earn XP to unlock ten more players, including three Legends. Select a portrait to compare abilities.</p>
    <div class="roster">${roster.map((c,i)=>`<button data-index="${i}" aria-pressed="${!i}"><img loading="lazy" crossorigin="anonymous" src="${imageUrl(`/portraits/${c.id}.webp`)}" alt="">${c.name}</button>`).join('')}</div>
    <div class="bio" aria-live="polite"></div>
    <button class="preview motion-only">Preview signature shot ↗</button>
  </section>
  <section class="wrap block" id="arenas">
    <div class="kicker">04 &nbsp; / &nbsp; Arenas</div>
    <h2>Nine worlds.<br>One court.</h2>
    <p>Choose a world to explore its court.</p>
    <div class="tiles">${courts.map((key,i)=>`<button data-world="${i}" aria-pressed="${!i}"><img loading="lazy" alt="" crossorigin="anonymous" src="${imageUrl(`/courts/${key}.webp`)}">${GAME_CONFIG.themes[key].label}</button>`).join('')}</div>
    <strong class="world-name" aria-live="polite">Neon Tokyo</strong>
  </section>
  <div class="paper">
    <section class="wrap block split" id="faq">
      <div><div class="kicker">05 &nbsp; / &nbsp; FAQ</div><h2>Before you serve.</h2></div>
      <div>
        <details open><summary>What’s the difference between Auto and Assisted?</summary><p>Auto handles both sideways and front-to-back movement. You aim and time your shots. Assisted keeps sideways tracking on and lets you move forward or back with your phone buttons or W and S. Change it in Match settings on your phone or while paused.</p></details>
        <details><summary>Can I play without motion sensors?</summary><p>Yes. Choose the touch pad on your phone. Tap to drive, swipe to change the shot and release toward your target. On a keyboard, use Space to hit and A or D to aim.</p></details>
        <details><summary>How do energy and super shots work?</summary><p>Chasing the ball and swinging use energy. Tired players move more slowly. Time contact in the sweet spot to save energy. In singles, fill the super meter and arm your special shot before swinging.</p></details>
        <details><summary>How do I earn XP?</summary><p>A completed AI match earns ${reward(false,true)} XP for a win or ${reward(false,false)} for a loss. Online singles award ${reward(true,true)} for a win or ${reward(true,false)} for a loss. Sign in to save results, unlock players and compare rivalry records with friends.</p></details>
        <details><summary>Where can I learn the rules?</summary><p>Open Rulebook in the lobby for scoring, serves, the two-bounce rule and kitchen faults. After a match, open Match analysis to see where your shots landed.</p></details>
      </div>
    </section>
  </div>
  <section class="wrap block" id="finish">
    <div class="kicker">Match point</div><h2>Ready to<br><em>smash?</em></h2>
    <div class="actions">${play}<button class="replay motion-only">Replay smash ↻</button></div>
  </section>
</main>
<footer class="wrap">${logo}${play}</footer>`;

paintSkyline(app.querySelector<HTMLElement>('.skyline')!);
let courtIndex=0;
const stage=app.querySelector<HTMLElement>('.court')!;
let selectCourt:((index:number)=>void)|undefined;
// Keep navigation and the image carousel usable if WebGL is unavailable.
void import('./court.js').then(({mountCourt})=>{
  selectCourt=mountCourt(stage,courtIndex);
}).catch(()=>stage.classList.remove('live'));
const worlds=app.querySelectorAll<HTMLButtonElement>('[data-world]');
function chooseWorld(i:number){
    courtIndex=(i+ courts.length)%courts.length;
    worlds.forEach((btn,k)=>btn.setAttribute('aria-pressed',String(k===courtIndex)));
    const key=courts[courtIndex]!;
    const name=GAME_CONFIG.themes[key].label;
    stage.dataset.arena=key;
    app.querySelector<HTMLElement>('.skyline')!.style.setProperty('--hue',[0,43,65,-22,-109,-55,144,26,113][courtIndex]+'deg');
    selectCourt?.(courtIndex);
    const view=app.querySelector<HTMLImageElement>('.view')!;
    view.crossOrigin='anonymous'; view.src=imageUrl(`/courts/${key}.webp`);
    view.alt=name+' pickleball court in PhonePadel';
    app.querySelector('#court-name')!.textContent=name;
    app.querySelector('#number')!.textContent=`0${courtIndex+1} / 09`;
    app.querySelector('.world-name')!.textContent=name;
}
worlds.forEach((btn,i)=>btn.onclick=()=>chooseWorld(i));
app.querySelectorAll<HTMLButtonElement>('[data-step]').forEach(btn=>{
  btn.onclick=()=>chooseWorld(courtIndex+Number(btn.dataset.step));
});
const players=app.querySelectorAll<HTMLButtonElement>('[data-index]');
function selectPlayer(index:number){
  const c=roster[index]!;
  stage.dataset.player=c.id;
  players.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(index===i)));
  app.querySelector('.bio')!.innerHTML=`<div><small>${unlockXP[c.id]?unlockXP[c.id]+' XP':'Starter'}</small><h3>${c.name} · ${c.styleTag}</h3></div>
    <div><small>Energy</small>${capacity[c.id]}</div><div><small>Super shot</small>${c.superName}</div><div><small>Passive</small>${passives[c.id]}</div>`;
}
players.forEach((btn,i)=>btn.onclick=()=>selectPlayer(i));
selectPlayer(0);
if(matchMedia('(hover:hover) and (prefers-reduced-motion:no-preference)').matches){
  app.querySelectorAll<HTMLElement>('.primary').forEach(button=>{
    button.onpointermove=event=>{
      const rect=button.getBoundingClientRect();
      button.style.translate=(event.clientX-rect.left-rect.width/2)*.1+'px '+(event.clientY-rect.top-rect.height/2)*.15+'px';
    };
    button.onpointerleave=()=>{button.style.translate='';};
  });
}
if(location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
