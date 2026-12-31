import { imageUrl } from '../media.js';
import { GAME_CONFIG } from '../shared/config.js';
import { available, courtPrices, finishes, premiumCourts, type Gear } from '../shared/progression.js';
import type { StateMessage } from '../shared/protocol.js';
import type { CourtTheme } from '../shared/types.js';
import './shop.css';

type Page='Courts'|'Finishes'|'Locker';
const slots={paddle:'Paddle',trail:'Trail',impact:'Bounce ring'} as const;
const palette=(color:string)=>`<i style="--paint:${color||'#a4b9c7'}"></i>`;
const poster=(id:CourtTheme)=>`<img crossorigin="anonymous" src="${imageUrl('/courts/'+id+'.webp')}" alt="">`;

// The screen keeps the account session. The controller only receives public
// inventory and a receipt for its last request, never a session cookie.
export class PhoneShop {
  private pin=new URLSearchParams(location.hash.slice(1)).get('shop')??'';
  private dialog?:HTMLDialogElement;
  private receive?:(state:StateMessage)=>void;

  update(state:StateMessage){
    if(!state.setup?.store || (state.phase!=='lobby'&&state.phase!=='setup') || state.doubles)
      this.dialog?.close();
    else this.receive?.(state);
  }

  open(state:StateMessage,page:Page,send:(command:string)=>void,choose:(court:CourtTheme)=>void){
    if(!state.setup?.store || this.dialog?.open)return;
    let store=state.setup.store,coins=state.setup.coins??0;
    let gear={...store.gear},slot:keyof Gear='paddle';
    const dialog=document.createElement('dialog');
    this.dialog=dialog;
    dialog.className='phone-shop';
    dialog.setAttribute('aria-label','Court Shop');
    document.body.append(dialog);
    let pending='',timer=0;
    dialog.onclose=()=>{
      clearTimeout(timer);dialog.remove();this.receive=undefined;
    };
    const bind=(selector:string,fn:(b:HTMLButtonElement)=>void)=>{
      dialog.querySelectorAll<HTMLButtonElement>(selector).forEach(b=>b.onclick=()=>fn(b));
    };
    const header=()=>`<header><strong>Court Shop</strong><b>${coins} coins</b><button data-close aria-label="Close">×</button></header>`;
    dialog.oncancel=e=>{if(pending)e.preventDefault();};
    const mount=(content:string)=>{
      dialog.innerHTML=header()+content;
      bind('[data-close]',()=>dialog.close());
      dialog.scrollTop=0;
    };
    const commit=(key:string,title:string,preview:string,cost:number)=>{
      const needsPin=!/^[0-9]{6}$/.test(this.pin);
      mount(`<section class="buy-preview">${preview}<h2>${title}</h2>
        <p>${cost?'Permanent unlock · '+(coins-cost)+' coins left after purchase':'Apply these colors to your player'}</p>
        ${needsPin?'<label>Enter the shop PIN on your TV<input inputmode="numeric" maxlength="6" autocomplete="off" placeholder="6 digits"></label>':''}
        <button class="checkout">${cost?'Unlock for '+cost+' coins':'Save and equip'}</button>
        <button data-cancel>Cancel</button><p role="alert"></p></section>`);
      bind('[data-cancel]',()=>draw());
      bind('.checkout',button=>{
        const pin=dialog.querySelector('input')?.value??this.pin;
        const alert=dialog.querySelector('[role=alert]')!;
        if(!/^[0-9]{6}$/.test(pin)){alert.textContent='Enter all six digits.';return;}
        pending=String(10000000+crypto.getRandomValues(new Uint32Array(1))[0]!%90000000);
        dialog.querySelector<HTMLButtonElement>('[data-close]')!.disabled=true;
        button.disabled=true;
        button.textContent='Saving…';
        dialog.querySelector<HTMLButtonElement>('[data-cancel]')!.disabled=true;
        const fail=(reason:string)=>{
          this.receive=undefined;pending='';this.pin='';
          draw(reason);
        };
        timer=window.setTimeout(()=>fail('No confirmation. Check your balance before retrying.'),18000);
        this.receive=next=>{
          const updated=next.setup?.store;
          if(!updated?.receipt.startsWith(pending+':'))return;
          clearTimeout(timer);this.receive=undefined;
          store=updated;coins=next.setup?.coins??coins;
          const msg=updated.receipt.slice(9);
          if(msg!=='ok'){fail(msg);return;}
          this.pin=pin;
          if(cost&&page==='Finishes'){
            page='Locker';gear.paddle=finishes.findIndex(f=>f.key===key);slot='paddle';
          }
          draw(cost?title+' unlocked.':'Colors equipped.');
        };
        send('store:'+pin+':'+pending+':'+key);
      });
      if(!cost&&!needsPin)dialog.querySelector<HTMLButtonElement>('.checkout')!.click();
    };
    const paint=()=>`<div class="gear-sample">${(Object.keys(slots) as (keyof Gear)[]).map(k=>
      `<button data-slot="${k}" aria-pressed="${k===slot}">${palette(finishes[gear[k]]?.color??'')}${slots[k]}</button>`).join('')}</div>`;
    const draw=(notice='')=>{
      const price=(key:string,n:number)=>store.owned.includes(key)?'Owned':coins<n?'Need '+(n-coins)+' more':n+' coins';
      const courts=premiumCourts.map(id=>{
        const owned=store.owned.includes(id),cost=courtPrices[id];
        return `<button data-court="${id}" ${owned?state.guestScreen?'disabled':'':coins<cost?'disabled':''}>
          ${poster(id)}<span>${GAME_CONFIG.themes[id].label}<small>${owned?state.guestScreen?'Host selects court':'Play here →':coins<cost?cost+' coins':'Permanent unlock'}</small></span>
          <b>${price(id,cost)}</b></button>`;
      }).join('');
      const colors=finishes.map((f,i)=>f.key?`<button data-color="${i}" ${coins<f.price&&!store.owned.includes(f.key)?'disabled':''}>
        ${palette(f.color)}<span>${f.name}<small>${coins<f.price&&!store.owned.includes(f.key)?f.price+' coins':'All three slots'}</small></span><b>${price(f.key,f.price)}</b></button>`:'').join('');
      const locker=paint()+`<div class="paints">${finishes.map((f,i)=>{
        const ok=available(i,state.xp??0,store.solar,store.owned);
        return `<button data-paint="${i}" aria-pressed="${gear[slot]===i}" ${ok?'':'disabled'}>${palette(f.color)}${f.name}
          ${ok?'':`<small>${f.price?f.price+' coins':f.challenge?'Co-op':f.xp+' XP'}</small>`}</button>`;
      }).join('')}</div><button class="checkout">Equip colors</button>`;
      mount(`<nav>${['Courts','Finishes','Locker'].map(t=>`<button data-tab="${t}" aria-pressed="${page===t}">${t}</button>`).join('')}</nav>
        <p role="status"></p>
        ${page==='Locker'?locker:`<p>Saved matches · +50 per win · +20 per loss</p><div class="goods">${page==='Courts'?courts:colors}</div>
        <p>${page==='Courts'?'Only the host needs to own a court.':'One unlock covers paddle, trail and bounce ring.'}</p>`}`);
      dialog.querySelector('[role=status]')!.textContent=notice;
      bind('[data-tab]',b=>{page=b.dataset.tab as Page;draw();});
      bind('[data-court]',b=>{
        const id=b.dataset.court as keyof typeof courtPrices;
        if(store.owned.includes(id)){choose(id);dialog.close();return;}
        commit(id,GAME_CONFIG.themes[id].label,poster(id),courtPrices[id]);
      });
      bind('[data-color]',b=>{
        const f=finishes[Number(b.dataset.color)]!;
        if(!f.key)return;
        if(store.owned.includes(f.key)){page='Locker';gear[slot]=Number(b.dataset.color);draw();return;}
        commit(f.key,f.name,palette(f.color),f.price);
      });
      bind('[data-slot]',b=>{slot=b.dataset.slot as keyof Gear;draw();});
      bind('[data-paint]',b=>{gear[slot]=Number(b.dataset.paint);draw();});
      bind('.checkout',()=>commit(''+gear.paddle+gear.trail+gear.impact,'Equip colors',paint(),0));
    };
    draw();dialog.showModal();
  }
}
