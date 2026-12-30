import { TUTORIAL_LESSONS } from '../shared/tutorials.js';
import { renderPhoneMotionSvg } from '../screen/tutorialGraphic.js';
import '../ui/shotMotion.css';

const touchCues = {
  two_bounce:'Wait for the bounce, then tap in the center.',
  serve:'Tap in the center to serve diagonally.',
  forehand_backhand:'Tap on the left or right side of the pad to aim.',
  dink:'After the bounce, slide up a little, slowly, then release.',
  drop:'Use a short, slow upward swipe from the back court.',
  drive:'Tap to drive. The point you release at sets your aim.',
  topspin:'Flick up quickly about a thumb’s width.',
  slice:'Swipe down a short distance at medium speed.',
  volley:'Tap before the ball bounces, behind the kitchen line.',
  lob:'Slide up about half the pad at medium speed.',
  bandeja:'On a high ball, use a short, steady downward swipe.',
  smash:'On a high ball, flick down quickly.',
};

export function lessonCard(index:number,motion:boolean,complete=false) {
  const lesson=TUTORIAL_LESSONS[index];
  if(!lesson) return '';
  return `<div class="stroke-lesson">
    <div class="lesson-count">${complete?'Completed':'Lesson'} · ${index+1} / ${TUTORIAL_LESSONS.length}</div>
    <h2>${lesson.title}</h2>
    ${renderPhoneMotionSvg(lesson.id,lesson.color)}
    <p>${motion?lesson.phoneCue:touchCues[lesson.id]}</p>
  </div>`;
}

export function bindGuide(panel:HTMLElement, motion:boolean) {
  let index=0;
  const content=panel.querySelector<HTMLElement>('.guide-page')!;
  const previous=panel.querySelector<HTMLButtonElement>('.guide-prev')!;
  const next=panel.querySelector<HTMLButtonElement>('.guide-next')!;
  function show(i:number) {
    index=i;
    content.innerHTML=lessonCard(index,motion);
    previous.disabled=index===0;
    next.disabled=index===TUTORIAL_LESSONS.length-1;
  }
  previous.onclick=()=>show(index-1);
  next.onclick=()=>show(index+1);
  panel.ontoggle=()=>{if(panel.hasAttribute('open')) show(index);};
}

export const paddleIcon=`<svg class="stroke-art" viewBox="0 0 200 154" fill="none" aria-hidden="true">
  <path d="M17 108Q63 21 175 32M29 120Q69 59 169 47" stroke="currentColor" stroke-width="2" stroke-dasharray="5 7" opacity=".42"/>
  <g transform="rotate(32 100 78)" stroke="currentColor" stroke-width="4">
    <path d="M92 89v47q8 5 16 0V89" fill="#153948"/>
    <rect x="66" y="12" width="68" height="86" rx="24" fill="#0d2736"/>
    <path d="M69 63l61-31M70 76l62-31M93 112l13-6m-13 17 13-6" stroke-width="3"/>
  </g>
  <circle cx="156" cy="79" r="17" fill="#e5fc67" stroke="#0b2832" stroke-width="2"/>
  <path stroke="#61732e" stroke-width="4" stroke-linecap="round" d="M151 70h.1m10 3h.1m-12 9h.1m11 4h.1"/>
</svg>`;
