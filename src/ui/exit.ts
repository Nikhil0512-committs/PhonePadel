import type { GamePhase } from '../shared/types.js';

let dialog: HTMLDialogElement | undefined;
export function confirmingExit() { return !!dialog?.open; }

export function syncExit(phase:GamePhase) {
  if (!['match','wall_rally','paused'].includes(phase)) dialog?.close();
}

export function requestExit(phase:GamePhase, leave:()=>void) {
  if (confirmingExit()) return;
  if (!['match','wall_rally','paused'].includes(phase)) return leave();
  const modal = dialog = document.createElement('dialog');
  modal.className = 'exit-dialog';
  modal.setAttribute('aria-labelledby','exit-title');
  modal.innerHTML = `<h2 id="exit-title">Leave this match?</h2>
    <p>You’ll return to the lobby. This game can’t be resumed.</p>
    <form method="dialog"><button autofocus value="stay">Cancel</button>
    <button value="leave">Exit match</button></form>`;
  modal.addEventListener('close',()=>{
    modal.remove();
    if (modal === dialog) dialog = undefined;
  },{once:true});
  modal.querySelector('form')!.onsubmit = event => {
    event.preventDefault();
    modal.close();
    if ((event.submitter as HTMLButtonElement)?.value === 'leave') leave();
  };
  document.body.append(modal);
  modal.showModal();
}
