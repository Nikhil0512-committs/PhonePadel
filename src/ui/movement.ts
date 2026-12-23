import type { MovementMode } from '../shared/types.js';
import './movement.css';

export function movementPicker(selected:MovementMode, surface:'tv'|'phone'|'pause'='tv') {
  const prefix=surface==='pause'?'p-move-':'move-';
  const controls=surface==='phone'?'hold Forward or Back':'use W/S or the phone buttons';
  const options=[
    ['auto','Auto','Your player moves in every direction. You aim and swing.'],
    ['assisted','Assisted',`Sideways movement is automatic. To approach the net or retreat, ${controls}.`],
  ] as const;
  return `<div class="move-picker" role="group" aria-label="Player movement">
    ${options.map(([mode,name,help])=>`<button type="button" id="${prefix+mode}" aria-pressed="${selected===mode}"
      title="${mode==='auto'?'Auto covers the whole court. Focus on shot timing.':'Assisted lets you rush the net or stay deep while sideways tracking stays on.'}" aria-describedby="${prefix+mode}-help"  class="${selected===mode?'selected':''}">
      <b>${name}</b><span id="${prefix+mode}-help">${help}</span></button>`).join('')}
  </div>`;
}
