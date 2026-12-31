import { imageUrl } from '../media.js';
import { GAME_CONFIG } from '../shared/config.js';
import { coinReward, courtPrices, premiumCourts, mastery, level, unlockXP, available, finishes, defaultGear, type Gear, type Profile, type MatchSetup } from '../shared/progression.js';

export async function api<T>(path: string, data?: object, controller?:string): Promise<T> {
  const response = await fetch('/api/account/' + path, {
    signal: AbortSignal.timeout(15000),
    headers:{...(data?{'Content-Type':'application/json'}:{}),...(controller?{'X-PP-Controller':controller}:{})},
    credentials:controller?'omit':'same-origin',
    ...(data ? {method:'POST',body:JSON.stringify(data)} : {}),
  });
  const body = await response.json();
  if (!response.ok) throw Object.assign(Error(body.error || 'Connection failed'),{
    practice:body.practice===true,status:response.status
  });
  return body as T;
}

export let profile: Profile | null = null;
export async function refreshProfile() {
  if(profile) profile=await api<Profile>('me');
}
export const xp = () => profile?.xp ?? 0;
export const accountLabel = () => profile
  ? profile.name + ' · Level ' + level(profile.xp) + ' · ' + profile.xp + ' XP · History'
  : 'Practice · XP and history off · Retry connection';

export async function boot(start: () => void) {
  const root = document.createElement('div');
  root.className = 'account-gate';
  root.textContent = 'Opening PhonePadel…';
  document.body.append(root);
  const enter = () => { root.remove(); start(); };
  window.dispatchEvent(new Event('pp-accounts'));
  const panel=document.getElementById('pp-warm') ?? root;
  const message=panel.querySelector('p') ?? root;
  const retry=panel.querySelector('button') ?? document.createElement('button');
  const ready=()=>window.dispatchEvent(new Event('pp-ready'));
  let attempts=0;
  // Retry only the read-only session lookup. Never replay logins or score writes.
  while(true) {
    try {
      profile=await api<Profile|null>('me');
      break;
    } catch(err) {
      const failure=err as {practice?:boolean;status?:number};
      if(failure.practice) {ready();enter();return;}
      const automatic=attempts<8 && (!failure.status || failure.status>=500);
      const seconds=Math.min(15,2**Math.min(++attempts,4));
      message.textContent=automatic ? 'Connecting to player accounts. Retrying in '+seconds+' seconds.'
        : 'Player accounts are unavailable. Please try again.';
      retry.textContent='Retry now';
      retry.hidden=retry.disabled=false;
      if(!retry.isConnected) panel.append(retry);
      await new Promise<void>(resolve=>{
        const resume=()=>{
          clearTimeout(timer);
          window.removeEventListener('online',resume);
          retry.disabled=true;
          retry.onclick=null;
          resolve();
        };
        const timer=automatic ? window.setTimeout(resume,seconds*1000) : undefined;
        if(automatic) window.addEventListener('online',resume);
        retry.onclick=()=>{attempts=0;resume();};
      });
      message.textContent='Reconnecting to player accounts…';
    }
  }
  ready();
  if (profile) { enter(); return; }
  let signup = new URLSearchParams(location.search).get('signup')==='1';
  const draw = () => {
    root.innerHTML = `<form class="account-box">
      <div class="section-label">PhonePadel &nbsp; / &nbsp; Player profile</div>
      <h1>${signup ? 'Create your player' : 'Welcome back'}</h1>
      <p>Earn XP in AI and online matches. Unlock characters and track your record.</p>
      <label>Username<input name="player" autocomplete="username" required placeholder="3–20 letters, numbers or _" pattern="[A-Za-z0-9_]{3,20}"></label>
      <label>Password<input type="password" name="password" autocomplete="${signup ? 'new-password' : 'current-password'}" placeholder="At least 10 characters" required minlength="10" maxlength="128"></label>
      ${signup ? '<label>Confirm password<input type="password" name="confirm" autocomplete="new-password" required></label>' : ''}
      <div role="alert"></div>
      <button class="btn btn-primary">${signup ? 'Create account' : 'Log in'}</button>
      <button class="btn btn-outline" type="button">${signup ? 'Already registered? Log in' : 'New player? Sign up'}</button>
      <a href="/" style="color:#b5d5e6;text-align:center">← Back to home</a>
    </form>`;
    const form = root.querySelector('form')!;
    form.querySelector<HTMLButtonElement>('[type=button]')!.onclick = () => { signup = !signup; draw(); };
    form.onsubmit = async event => {
      event.preventDefault();
      const data = new FormData(form);
      const password = data.get('password');
      const error = form.querySelector('[role=alert]')!;
      if (signup && data.get('confirm') !== password) { error.textContent = 'Passwords do not match.'; return; }
      form.querySelectorAll('button').forEach(b=>b.disabled=true);
      try {
        await api(signup ? 'signup' : 'login', {name:data.get('player'),password});
        profile = await api<Profile>('me');
        if (!profile) throw Error('Session unavailable. Check browser cookies.');
      } catch (e) {
        error.textContent = (e as Error).message;
        form.querySelectorAll('button').forEach(b=>b.disabled=false);
        return;
      }
      enter();
    };
  };
  draw();
}

export function showProfile(controller?:string,signOut?:()=>void) {
  if (!profile && !controller) { location.reload(); return; }
  const dialog = document.createElement('dialog');
  dialog.className = 'account-box history';
  document.body.append(dialog);
  dialog.onclose = () => dialog.remove();
  dialog.showModal();
  const page = async (offset: number) => {
    dialog.textContent = 'Loading record…';
    const data = await api<Profile>('me?offset=' + offset,undefined,controller).catch(()=>null);
    if (!data) {
      dialog.innerHTML = '<p>Unable to load history.</p><button class="btn">Close</button>';
      dialog.querySelector('button')!.onclick = () => dialog.close();
      return;
    }
    if (!dialog.open)return;
    dialog.scrollTop=0;
    if (!controller && offset === 0) profile = data;
    const next = GAME_CONFIG.characters.filter(c=>unlockXP[c.id]>data.xp)
      .sort((a,b)=>unlockXP[a.id]-unlockXP[b.id])[0];
    dialog.innerHTML = `<div class="lobby-head"><h2>${data.name}</h2><button class="chip-btn" id="close-history">Close</button></div>
      <strong>Level ${level(data.xp)} · ${data.xp} XP · ${data.wins} ${data.wins===1?'win':'wins'} / ${data.losses} ${data.losses===1?'loss':'losses'}</strong>
      <progress max="100" value="${data.xp%100}"></progress>
      <p>${next ? next.name + ' unlocks in ' + (unlockXP[next.id]-data.xp) + ' XP' : 'All characters unlocked'}</p>
      <p>${data.coins??0} Court Coins · ${Math.round(100*data.wins/Math.max(1,data.wins+data.losses))}% wins</p>
      <details class="mastery-book"><summary>Character mastery · ${ Object.values(data.mastery??{}).filter(n=>n>=10).length} / ${GAME_CONFIG.characters.length} legends</summary>
        <p>Win with each player to unlock their title and victory gear. Celebrate from your phone after a win.</p>
        ${GAME_CONFIG.characters.map(c=>{
          const wins=data.mastery?.[c.id]??0,m=mastery(wins);
          return `<article><strong>${c.name} · ${m.title}</strong> · ${wins} wins
            <progress max="10" value="${Math.min(10,wins)}"></progress>${m.next}</article>`;
        }).join('')}
      </details>
      <div class="section-label">Match history · ${data.wins+data.losses}</div>
      ${data.history.map(h=>`<article><details><summary><strong>${h.mine>h.theirs?'Win':'Loss'} · ${h.mine}–${h.theirs} vs ${h.rival} · +${h.xp} XP · +${coinReward(h.mine>h.theirs)} coins</strong></summary>
        <p>${new Date(h.played).toLocaleString()} · ${h.king?'King of the Court':h.stage!==undefined?'Challenge '+(h.stage+1)+(h.cleared?' cleared':' attempted'):h.doubles?'2v2 with '+h.doubles.partner:h.online?'1v1':h.difficulty} · ${GAME_CONFIG.themes[h.theme]?.label ?? ({indoor:'Indoor',beach:'Beach',rooftop:'Rooftop'} as Record<string,string>)[h.theme] ?? 'Legacy court'}</p>
        <p>${h.player} vs ${h.opponent} · ${h.hits} hits · ${h.perfect} perfect · Longest rally ${h.rally} · Fastest shot ${h.speed} km/h</p></details></article>`).join('') || '<p>Finish a match to start your record.</p>'}
      ${offset || data.wins+data.losses>20?`<div class="row-2"><button id="newer" class="chip-btn" ${offset===0?'disabled':''}>Newer</button>
      <button id="older" class="chip-btn" ${offset+20>=data.wins+data.losses?'disabled':''}>Older</button></div>`:''}
      <button class="btn btn-outline" id="logout">Log out</button>`;
    dialog.querySelector('#close-history')!.addEventListener('click',()=>dialog.close());
    dialog.querySelector('#older')?.addEventListener('click',()=>void page(offset+20));
    dialog.querySelector('#newer')?.addEventListener('click',()=>void page(offset-20));
    dialog.querySelector('#logout')!.addEventListener('click',async()=>{
      if(signOut){if(confirm('Sign out on the game screen?')){dialog.close();signOut();}return;}
      try { await api('logout',{}); location.assign('/'); } catch { dialog.querySelector('#logout')!.textContent='Retry logout'; }
    });
  };
  void page(0);
}

export class MatchRecord {
  message = '';
  id = '';
  private start?: Promise<string>;
  private lastGuest = '';
  begin(setup: Omit<MatchSetup,'id'> & {room:string;screenToken:string}) {
    this.id = '';
    this.message = '';
    this.start = undefined;
    if (!profile) return;
    this.id = crypto.randomUUID();
    this.start = api('begin',{...setup,id:this.id}).then(()=>'',e=>String(e.message));
  }

  async save(stats: object, refresh: () => void) {
    const id = this.id;
    if (!this.start) { this.message='Practice only · no XP'; return; }
    this.message = 'Saving match…';
    try {
      const problem = await this.start;
      if (problem) throw Error(problem);
      await api('finish',{id,...stats});
      if (!await this.loadReward(id)) this.message = 'Check match history for your reward.';
    } catch (err) {
      if (this.id === id) this.message = 'Save failed. ' + (err as Error).message;
    }
    refresh();
  }

  async guest(id:string, refresh:()=>void) {
    if (!profile || !id || this.lastGuest === id) return;
    this.id = this.lastGuest = id;
    this.message = 'Checking match result…';
    for (const ms of [600,1500,3000,5000]) {
      await new Promise(resolve=>setTimeout(resolve,ms));
      if (this.id !== id) return;
      if (await this.loadReward(id).catch(()=>false)) { refresh(); return; }
    }
    this.message = 'Not confirmed. Check match history.';
    refresh();
  }

  private async loadReward(id:string) {
    const data = await api<Profile>('me');
    const match = data.history.find(h=>h.id===id);
    if (!match) return false;
    profile = data;
    const unlocked = GAME_CONFIG.characters.filter(c=>unlockXP[c.id] > data.xp-match.xp && unlockXP[c.id]<=data.xp);
    if (this.id === id) this.message = '+' + match.xp + ' XP · +' + coinReward(match.mine>match.theirs) + ' coins · Level ' + level(data.xp) + ' · ' + data.xp + ' XP' +
      unlocked.map(c=>' · ' + c.name + ' unlocked!').join('');
    return true;
  }
}

interface Rival {
  speed:number;smash:number|null;closest:string|null;weekly_wins:number;weekly_losses:number;
  name:string; avatar:string; wins:number; losses:number; streak:number;
  margin:number; rally:number; mine:number; theirs:number; form:string;
}
// Only associate a rival with a rematch through a saved result for this room.
export async function previousRival(id:string) {
  const match=profile?.history.find(h=>h.id===id && h.online && !h.doubles && !h.king);
  if(!match) return;
  return (await api<Rival[]>('rivals')).find(r=>r.name===match.rival);
}
export function previousCpu(opponent:MatchSetup['opponent'],difficulty:MatchSetup['difficulty']) {
  return profile?.history.find(h=>!h.online && !h.doubles && !h.king &&
    h.opponent===opponent && h.difficulty===difficulty);
}

function playerDialog(title:string) {
  const dialog=document.createElement('dialog');
  dialog.className='account-box history player-tools';
  dialog.innerHTML=`<div class="lobby-head"><h2>${title}</h2><button class="chip-btn">Close</button></div><section></section>`;
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.querySelector('button')!.onclick=()=>dialog.close();
  dialog.showModal();
  return dialog;
}
interface Friend {name:string;status:'incoming'|'outgoing'|'friend';online:boolean;invite?:string;sent:boolean}
let notices=0;
export function friendsLabel(){return notices?'Friends · '+notices:'Friends';}
function countNotices(list:Friend[]) {
  notices=list.filter(f=>f.status==='incoming'||f.invite).length;
  const button=document.querySelector('[data-rivals]');
  if(button) button.textContent=friendsLabel();
}
export function watchFriends() {
  if(!profile)return;
  const check=()=>{
    if(!document.hidden && document.querySelector('[data-rivals]') && !document.querySelector('dialog[open]'))
      void api<Friend[]>('friends').then(countNotices).catch(()=>{});
  };
  window.setTimeout(check,1500);
  window.setInterval(check,20000);
}
function rivalCard(r:Rival) {
  const leader=r.weekly_wins===r.weekly_losses?'Tied':r.weekly_wins>r.weekly_losses?'♛ You':'♛ '+r.name;
  return `<article class="rival-card">
    <div class="rival-top"><img crossorigin="anonymous" src="${imageUrl(`/portraits/${r.avatar}.webp`)}" alt=""><div><small>HEAD TO HEAD</small><h2>${r.weekly_losses>r.weekly_wins?'♛ ':''}${r.name}</h2></div>
    <b>${r.wins} – ${r.losses}<small>WINS / LOSSES</small></b></div>
    <div class="rival-bar"><i style="width:${100*r.wins/(r.wins+r.losses)}%"></i></div>
    <div class="lobby-head"><strong>${Math.abs(r.streak)} ${r.streak>0?'win':'loss'} streak</strong>
      <span class="form-line" aria-label="Recent results, newest last">${[...r.form].reverse().map(v=>`<b class="${v}">${v}</b>`).join('')}</span></div>
    <div class="week-crown">This week · ${r.weekly_wins}–${r.weekly_losses} · ${leader}</div>
    <div class="rival-stats">${[['Last game',r.mine+'–'+r.theirs],['Closest win',r.closest??'—'],['Best win',r.margin?'+'+r.margin:'—'],['Best rally',r.rally],['Fastest shot',r.speed+' km/h'],['Your smash',r.smash?r.smash+' km/h':'—']].map(([k,v])=>`<span>${k}<b>${v}</b></span>`).join('')}</div>
  </article>`;
}
export function showRivals(room:string,screenToken:string,host:()=>void,join:(code:string)=>void,occupied:boolean,controller?:string) {
  const dialog=playerDialog('Friends & rivals'), root=dialog.querySelector('section')!;
  if(!profile&&!controller){root.textContent='Sign in to add friends and track your head-to-head record.';return;}
  root.innerHTML=`<form class="friend-add"><input required pattern="[a-zA-Z0-9_]{3,20}" maxlength="20" aria-label="Exact username" placeholder="Exact username" autocomplete="off"><button class="chip-btn">Add friend</button></form>
    <div role="status" aria-live="polite"></div>
    <div class="friend-tabs"><button data-tab="friend"></button><button data-tab="requests"></button><button data-tab="rivals">Rivalries</button></div>
    <div class="friend-list">Loading…</div><small>Challenges expire after 2 minutes. Weekly crowns reset Monday at 00:00 UTC.</small>`;
  const list=root.querySelector<HTMLElement>('.friend-list')!, notice=root.querySelector<HTMLElement>('[role=status]')!;
  let tab='friend', friends:Friend[]=[], rivals:Rival[]=[], busy=false, version=0;
  const btn=(name:string,action:string,label:string)=>`<button class="chip-btn" data-peer="${name}" data-do="${action}">${label}</button>`;
  const actions=(f:Friend)=> f.status==='incoming'?btn(f.name,'accept','Accept')+btn(f.name,'decline','Decline'):
    f.status==='outgoing'?btn(f.name,'cancel','Cancel request'):
    (occupied?'<small>Room occupied</small>':f.invite?btn(f.name,'join','Join 1v1')+btn(f.name,'dismiss','Decline'):
    f.sent?btn(f.name,'withdraw','Cancel invite'):btn(f.name,'invite','Challenge'))+btn(f.name,'remove','Remove');
  const draw=()=>{
    const accepted=friends.filter(f=>f.status==='friend');
    root.querySelector('[data-tab=friend]')!.textContent='Friends · '+accepted.length;
    root.querySelector('[data-tab=requests]')!.textContent='Requests · '+(friends.length-accepted.length);
    root.querySelectorAll<HTMLElement>('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(tab===b.dataset.tab)));
    const markup=tab==='rivals'?rivals.map(r=>{
      const f=friends.find(p=>p.name===r.name);
      return rivalCard(r)+'<div class="friend-actions">'+(f?actions(f):btn(r.name,'request','Add friend'))+'</div>';
    }).join(''):friends.filter(f=>tab==='friend'?f.status==='friend':f.status!=='friend').map(f=>{
      const card=rivals.find(r=>r.name===f.name);
      return `<div class="friend-item"><div class="friend-line"><strong>${f.name}</strong><span class="${f.online?'online':''}">${f.status==='incoming'?'Received':f.status==='outgoing'?'Sent':f.invite?'Invited you':f.online?'● Online':'Offline'}</span></div>
        <div class="friend-actions">${actions(f)}</div>
        ${card && f.status==='friend'?(controller?`<details><summary>Head to head · ${card.wins}–${card.losses}</summary>${rivalCard(card)}</details>`:rivalCard(card)):''}</div>`;
    }).join('');
    list.innerHTML=markup||'<p>'+(tab==='friend'?'Add a friend by username or find someone in Rivalries.':tab==='requests'?'No pending requests.':'Finish an online singles or King game to start a rivalry.')+'</p>';
  };
  async function refresh(all=false) {
    const stamp=++version;
    try {
      const [next,records]=await Promise.all([api<Friend[]>('friends',undefined,controller),all?api<Rival[]>('rivals',undefined,controller):Promise.resolve(rivals)]);
      if(!dialog.open || stamp!==version) return;
      const changed=all || JSON.stringify(next)!==JSON.stringify(friends);
      if(!friends.length && next.some(f=>f.status==='incoming') && !next.some(f=>f.status==='friend')) tab='requests';
      friends=next;rivals=records;countNotices(next);
      if(changed) draw();
    }catch{notice.textContent='Could not refresh friends. Check your connection.';}
  }
  async function act(action:string,name:string){
    if(busy)return;
    if(action==='remove'&&!window.confirm('Remove '+name+' from friends? Your match history will remain.'))return;
    if(action==='join'){
      const code=friends.find(f=>f.name===name)?.invite;
      if(code){dialog.close();join(code);}
      return;
    }
    busy=true;version++;
    try{
      await api('friends',{action,name,...(action==='invite'&&!controller?{room,screenToken}:{})},controller);
      if(action==='invite'){host();if(controller){dialog.close();return;}}
      if(action==='accept'||action==='invite') tab='friend';
      if(action==='request'){tab='requests';root.querySelector('input')!.value='';}
      notice.textContent=action==='invite'?'Challenge sent. Keep your room open.':action==='request'?'Friend request sent.':'';
      await refresh(true);
    }catch(e){notice.textContent=(e as Error).message;}
    finally{busy=false;}
  }
  root.querySelector('form')!.onsubmit=e=>{e.preventDefault();void act('request',root.querySelector('input')!.value.trim());};
  root.onclick=e=>{
    const b=(e.target as HTMLElement).closest('button');
    if(b?.dataset.tab){tab=b.dataset.tab;draw();}
    if(b?.dataset.do && b.dataset.peer) void act(b.dataset.do,b.dataset.peer);
  };
  void refresh(true);
  const ticker=window.setInterval(()=>{if(!busy && !document.hidden)void refresh();},6000);
  dialog.addEventListener('close',()=>clearInterval(ticker));
}

let practiceGear={...defaultGear};
export const equipped=()=>profile ? profile.gear??defaultGear : practiceGear;
export function customize(apply:(g:Gear)=>void) {
  const dialog=playerDialog('Customize');
  const root=dialog.querySelector('section')!;
  const original=equipped();
  const gear={...original};
  const slots=['paddle','trail','impact'] as const;
  const preview=(key:keyof Gear,base:string)=>finishes[gear[key]]?.color || base;
  const draw=()=>{
    root.innerHTML=`<div class="gear-preview" style="--blade:${preview('paddle','#ea904a')};--trace:${preview('trail','#77daff')};--spark:${preview('impact','#ffe938')}">
      <i></i><b></b><span>✦</span></div>
      ${slots.map(key=>`<div class="gear-row"><div class="lobby-head"><strong>${key==='impact'?'Bounce ring':key==='paddle'?'Paddle':'Ball trail'}</strong>
      <span>${finishes[gear[key]]!.name}</span></div><div class="swatches">
      ${finishes.map((c,i)=>`<button style="--swatch:${c.color||'#889cac'}" data-slot="${key}" data-id="${i}"
      aria-label="${key} · ${c.name}" title="${c.name}" aria-pressed="${gear[key]===i}" ${available(i,xp(),!!profile?.solar,profile?.owned)?'':'disabled'}>
      <i></i>${available(i,xp(),!!profile?.solar,profile?.owned)?c.name:c.key?c.price+' coins':c.challenge?'Co-op':c.xp+' XP'}</button>`).join('')}</div></div>`).join('')}
      <p>${profile?.solar?'Solar Flare unlocked!':'Clear the co-op challenges to unlock Solar Flare.'} Your opponents see your colors online.</p>
      <button class="btn btn-primary" data-save>Equip${profile?'':' for this session'}</button><div role="alert"></div>`;
    root.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach(b=>b.onclick=()=>{
      gear[b.dataset.slot as keyof Gear]=Number(b.dataset.id);draw();
    });
    const save=root.querySelector<HTMLButtonElement>('[data-save]')!;
    save.onclick=async()=>{
      root.querySelectorAll('button').forEach(b=>b.disabled=true);
      try {
        if(profile){await api('gear',gear);profile.gear=gear;}
        else practiceGear=gear;
        apply(gear);dialog.close();
      } catch { draw();root.querySelector('[role=alert]')!.textContent='Unable to save. Retry when connected.'; }
    };
  };
  draw();
}

export async function buyItem(item:string){
  if(!profile) throw Error('Sign in to shop.');
  const result=await api<{coins:number;owned:string[]}>('purchase',{item});
  if(profile) Object.assign(profile,result);
}

export async function saveFinish(gear:Gear){
  if(!profile) throw Error('Sign in to customize.');
  await api('gear',gear);
  if(profile) profile.gear=gear;
}

export async function showShop(sync:()=>void) {
  if(!profile) return;
  const dialog=playerDialog('Court Shop');
  dialog.classList.add('court-shop');
  const root=dialog.querySelector('section')!;
  const courts=premiumCourts.map(id=>({
    id,price:courtPrices[id],name:GAME_CONFIG.themes[id].label,
    art:`<img crossorigin="anonymous" src="${imageUrl('/courts/'+id+'.webp')}" alt="">`,
    hint:'Choose this court on your phone. Friends can join for free.'
  }));
  const colors=finishes.flatMap(f=>f.key?[{
    id:f.key,name:f.name,price:f.price,
    art:`<div class="gear-preview" style="--blade:${f.color};--trace:${f.color};--spark:${f.color}"><i></i><b></b><span>✦</span></div>`,
    hint:'Open Customize to equip this color on your paddle, ball trail or bounce ring.'
  }]:[]);
  type Item=typeof colors[number];
  const draw=(notice='')=>{
    const coins=profile?.coins??0;
    const cards=(items:Item[])=>items.map(item=>{
      const owned=profile?.owned?.includes(item.id);
      return `<button data-buy="${item.id}" ${owned||coins<item.price?'disabled':''}>
        ${item.art}<strong>${item.name}</strong>
        <span>${owned?'✓ Owned':item.price+' coins'}</span>
        ${!owned&&coins<item.price?'<small>Earn '+(item.price-coins)+' more</small>':''}</button>`;
    }).join('');
    root.innerHTML=`<div class="shop-wallet"><strong>${coins} Court Coins</strong><small>Saved matches · Win +50 · Loss +20</small></div>
      <div role="status"></div>
      <strong>Courts · Only the host needs to own one</strong>
      <div class="shop-grid">${cards(courts)}</div>
      <strong>Finishes · Paddle, trail and bounce ring</strong>
      <div class="shop-grid">${cards(colors)}</div>`;
    root.querySelector('[role=status]')!.textContent=notice;
    root.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach(btn=>btn.onclick=()=>{
      const item=[...courts,...colors].find(i=>i.id===btn.dataset.buy)!;
      root.innerHTML=`<div class="shop-detail">${item.art}</div><h2>${item.name}</h2>
        <p>Permanent unlock · ${coins} → ${coins-item.price} Court Coins</p>
        <p>${item.hint}</p><div role="alert"></div>
        <button class="btn btn-primary" data-confirm>Unlock for ${item.price} coins</button>
        <button class="chip-btn" data-back>Cancel</button>`;
      const confirm=root.querySelector<HTMLButtonElement>('[data-confirm]')!;
      const back=root.querySelector<HTMLButtonElement>('[data-back]')!;
      back.onclick=()=>draw();
      back.focus();
      confirm.onclick=async()=>{
        confirm.disabled=back.disabled=true;
        confirm.textContent='Unlocking…';
        try{
          await buyItem(item.id);
          sync();
          draw(item.name+' unlocked. '+item.hint);
        }catch(error){
          root.querySelector('[role=alert]')!.textContent=(error as Error).message;
          back.disabled=false;
          confirm.textContent='Reopen shop to check balance';
        }
      };
    });
  };
  root.textContent='Checking balance…';
  try{
    await refreshProfile();
    if(!profile) throw Error('Sign in again to open the shop.');
    sync();
    draw();
  }catch(error){root.textContent=(error as Error).message;}
}
