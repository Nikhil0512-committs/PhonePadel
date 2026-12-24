export function energyBar(index:number,label='') {
  return '<span class="energy-bar" data-energy="'+index+'" role="meter" aria-label="'+
    (label ? label+' ' : '')+'Energy" aria-valuemin="0" aria-valuemax="100">'+
    '<small>'+(label ? label+' · ' : '')+'Energy</small><i></i><b></b></span>';
}

// Cache the nodes between HUD renders. Only change a bar when its whole
// percentage changes, without rebuilding the scoreboard or sending messages.
export class EnergyDisplay {
  private bars:HTMLElement[]=[];
  bind(root:HTMLElement) {
    this.bars=Array.from(root.querySelectorAll<HTMLElement>('[data-energy]'));
  }
  update(values:readonly number[]) {
    for(const bar of this.bars) {
      const value=values[Number(bar.dataset.energy)] ?? 100;
      if(bar.getAttribute('aria-valuenow')===String(value)) continue;
      bar.setAttribute('aria-valuenow',String(value));
      bar.style.setProperty('--remaining',String(value/100));
      bar.style.setProperty('--fuel',value<=30?'#ff8075':value<=55?'#ffd15c':'#54ebbb');
      bar.lastElementChild!.textContent=value+'%';
    }
  }
}
