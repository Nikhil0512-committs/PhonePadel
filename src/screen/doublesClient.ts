import { imageUrl } from '../media.js';
import { hideLineup, showLineup } from './lineup.js';
import { MatchAnalysis, showAnalysis } from './matchAnalysis.js';
import { EnergyDisplay, energyBar } from '../ui/energy.js';
import { PacketTiming, contacts } from './playback.js';
import { defaultGear } from '../shared/progression.js';
import { rallyStatus } from '../ui/matchDisplay.js';
import { closeRulebook, ruleButton } from '../ui/rulebook.js';
import { challenges, formatOf, seriesWon, seatLabel, team, type Frame, type Lobby, type Options } from '../shared/doubles.js';
import type { StateMessage } from '../shared/protocol.js';
import type { MovementMode, CharacterId, Handedness, SwingEvent, Vec3 } from '../shared/types.js';
import { isInBounds } from '../shared/rules.js';
import type { CourtScene } from './courtScene.js';
import type { GameAudio } from './audio.js';
import { coinReward, reward } from '../shared/progression.js';
import { profile, refreshProfile } from './profile.js';

interface Settings extends Omit<Options,'bots'> { character: CharacterId; hand: Handedness }
const storageKey='phonepadel.doubles';
const button=(action:string,label:string,disabled=false)=>`<button data-action="${action}" ${disabled?'disabled':''}>${label}</button>`;
const mix=(a:Vec3,b:Vec3,k:number)=>({x:a.x+(b.x-a.x)*k,y:a.y+(b.y-a.y)*k,z:a.z+(b.z-a.z)*k});

export class DoublesClient {
  private ws?: WebSocket;
  private lobby?: Lobby;
  private current?: Frame;
  private frames: Frame[]=[];
  private renderTime=0;
  private analysis=new MatchAnalysis();
  private readonly energyDisplay=new EnergyDisplay();
  private timing=new PacketTiming();
  private cadence=.033;
  private lastArrival=0;
  private depthPreview=0;
  get networkStats() {
    return {jitter:this.timing.jitter, age:this.lastArrival?performance.now()-this.lastArrival:0,
      buffer:Math.max(0,(this.current?.time??0)-this.renderTime)};
  }
  get showMenu(){return !this.current || this.current.paused || !!this.current.rules.winner;}
  phoneDisconnected(){
    if(!this.showMenu && this.lobby && !(this.lobby.king && this.lobby.me%2))this.action('pause');
  }
  get inRally() {
    return !!this.current && !this.current.rules.awaitingServe && !this.current.rules.winner;
  }
  get localEnergy() {
    return this.lobby && this.current?.energy?.[this.lobby.me];
  }
  private pending:ReturnType<typeof contacts>=[];
  private previousContact?: {time:number; pos:Vec3};
  private lastDir=0;
  private status='';
  private introEnd=0;
  private closed=false;
  private viewKey='';
  private qr='';
  private phone='';
  private paired=false;
  private sceneReady=false;
  private lastPhone='';

  constructor(private scene:CourtScene,private audio:GameAudio,private root:HTMLElement,
    private settings:Settings, private movement:MovementMode, private changeMovement:(mode:MovementMode)=>void,
    private broadcast:()=>void,private exit:()=>void) {}

  setMovement(mode:MovementMode) {
    this.movement=mode;
    this.draw();
    this.broadcast();
  }

  open(code:string) {
    this.root.onclick=e=>{
      const id=(e.target as HTMLElement).closest('button')?.id;
      if(id==='move-auto'||id==='move-assisted') this.changeMovement(id==='move-auto'?'auto':'assisted');
      const el=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-action]');
      if (el) this.action(el.dataset.action!);
    };
    this.scene.setMode('match');
    this.scene.setRuleset('classic');
    this.scene.setFireLevel(0);
    this.scene.clearTrail();
    const saved=sessionStorage.getItem(storageKey)?.split(':');
    if (saved?.[0] && (!code || code===saved[0])) this.connect({type:'join',code:saved[0],token:saved[1]});
    else if (/^\d{6}$/.test(code)) this.connect({type:'join',code});
    this.draw();
  }
  private send(data:object) {
    if(this.ws?.readyState===1) this.ws.send(JSON.stringify(data));
  }
  private connect(request:object) {
    this.status='Connecting…';
    this.draw();
    const ws=this.ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws?doubles');
    ws.onopen=()=>this.send({...this.settings,name:profile?.name,...request});
    ws.onmessage=e=>{
      if(this.closed || this.ws!==ws) return;
      const data=JSON.parse(e.data);
      if(data.error) {
        sessionStorage.removeItem(storageKey);
        this.lobby=undefined;
        this.current=undefined;
        this.ws=undefined;
        ws.close();
        this.status=data.error;
      } else if(data.seats) {
        const l:Lobby=data;
        this.status='';
        if(l.reward && !this.lobby?.reward) void refreshProfile().then(()=>{if(!this.closed)this.broadcast();}).catch(()=>{});
        if(l.round!==this.lobby?.round) {
          this.analysis=new MatchAnalysis();
          document.querySelector<HTMLDialogElement>('dialog.analysis')?.close();
          this.current=undefined;this.frames=[];this.sceneReady=false;
          this.lastDir=0;this.lastPhone='';
        }
        this.lobby=l;
        if(l.playing && this.sceneReady) l.seats.forEach((s,i)=>{if(!l.king || !(i%2)) this.scene.setAvatarHand(this.rig(i),s!.hand);});
        sessionStorage.setItem(storageKey,l.code+':'+l.token);
        if(!l.playing) {hideLineup();this.current=undefined;this.frames=[];this.sceneReady=false;}
        if(l.playing && !this.sceneReady) {
          const teamFaces=(offset:number)=>(l.king?[offset]:[offset,offset+1]).map(i=>l.seats[i]!.character);
          this.introEnd=showLineup(teamFaces(0),teamFaces(2),l.introMs??0);
          this.scene.setTheme(l.theme);
          this.scene.setDoubles(!l.king);
          this.scene.setViewPlayer(l.king && l.me%2 ? 1 : team(l.me));
          l.seats.forEach((s,i)=>{
            if(l.king && i%2) return;
            this.scene.setGear(s!.gear??defaultGear,this.rig(i));
            this.scene.setCharacter(this.rig(i),s!.character);
            this.scene.setAvatarHand(this.rig(i),s!.hand);
          });
          this.sceneReady=true;
        }
      } else this.frame(data);
      // A round can return directly to the lobby without another render.
      if(!this.current)this.scene.endCelebration();
      this.draw();
    };
    ws.onclose=()=>{
      if(this.closed || this.ws!==ws) return;
      const l=this.lobby;
      this.status=l?'Reconnecting…':'Connection lost. Try again.';
      this.draw();
      if(l) setTimeout(()=>{if(!this.closed && this.ws===ws) this.connect({type:'join',code:l.code,token:l.token});},900);
    };
  }
  get localRig() {
    const l=this.lobby;
    if(!l || !this.current || this.current.paused || (l.king && l.me%2)) return;
    return this.rig(l.me);
  }
  private rig(i:number) {
    // Local avatar is always the primary rig for the camera's end.
    if(this.lobby?.king) return team(i);
    return ([1,3,2,4] as const)[i^(this.lobby!.me%2)]!;
  }
  private frame(f:Frame) {
    this.lastArrival=performance.now();
    const old=this.current;
    this.analysis.doubles(old,f);
    if(!old || f.time<old.time || f.rules.awaitingServe!==old.rules.awaitingServe) this.scene.clearTrail();
    // Interpolate on the server timeline. Packet arrival intervals fluctuate,
    // so restarting a tween on each message can skip or repeat part of a shot.
    const gap=old ? f.time-old.time : 0;
    const reset=!old || f.paused || old.paused || gap<0 || gap>.25;
    if(reset || f.rules.awaitingServe || old?.rules.awaitingServe) {
      this.depthPreview=0;
      this.frames=[f];
      this.renderTime=f.time;
      this.previousContact=undefined;
      this.pending=[];
      if(reset) {this.timing=new PacketTiming();this.cadence=.033;}
    } else if(gap===0) {
      this.frames[this.frames.length-1]=f;
    } else {
      this.timing.sample(gap);
      this.cadence+=.12*(Math.min(.07,gap)-this.cadence);
      this.frames.push(f);
      if(this.frames.length>16) this.frames.shift();
    }
    this.current=f;
    if(old && !reset) this.pending.push(...contacts(old,f));
    if(f.notice && old && (f.rules.p1>old.rules.p1 || f.rules.p2>old.rules.p2)) {
      this.audio.playPoint(team(this.lobby!.me)===1 ? f.rules.p1>(old?.rules.p1??0) : f.rules.p2>(old?.rules.p2??0));
      this.scene.triggerCrowdCheer(.6);
    }
    if(!old || old.rules.p1!==f.rules.p1 || old.rules.p2!==f.rules.p2)
      this.scene.setArenaScoreboard(this.lobby?.king?this.lobby.seats[0]!.name:'Team A',f.rules.p1,
        this.lobby?.king?this.lobby.seats[2]!.name:'Team B',f.rules.p2,this.lobby?.king?'KING':'DOUBLES');
  }
  hand(hand:Handedness) {
    this.settings.hand=hand;
    this.send({type:'hand',hand});
  }
  swing(swing:SwingEvent) { if(performance.now()>=this.introEnd && this.current && !this.current.paused) this.send({...swing,type:'swing'}); }
  remote(command:string) {
    const l=this.lobby;
    if(command==='celebrate'){
      if(l && (!l.king || !(l.me%2)) && this.current?.rules.winner===team(l.me) &&
         this.scene.celebrate(profile?.mastery?.[l.seats[l.me]!.character]??0)) this.audio.playCrowdCheer();
      return;
    }
    if(command==='leave')return this.action('leave');
    if(!l && !this.status.endsWith('…') && /^(friends|king|bots|challenge|easy|medium|hard|to5|to7|to11|best[135]|join[0-9]{6})$/.test(command))
      return this.action(command);
    if(!l || (this.current && !this.current.rules.winner))return;
    if(command==='start' && l.me===l.host && l.seats.every(s=>s?.online && s.ready))this.action(command);
    if(command==='ready' && l.me!==l.host)this.action(command);
    if(/^seat[0-3]$/.test(command) && !this.current && !l.seats[Number(command.slice(4))])this.action(command);
  }
  action(type:string) {
    this.audio.unlock();
    const l=this.lobby;
    if(type==='analysis' && l && this.current?.rules.winner) {
      const players=(l.king?[0,2]:[l.me,...[0,1,2,3].filter(i=>i!==l.me)]).map(i=>({
        label:(i===l.me?'You':seatLabel(i))+' · '+(l.seats[i]?.name??'Player'),seats:[i]
      }));
      showAnalysis(this.analysis,l.king?players:[...players,{label:'Team A',seats:[0,1]},{label:'Team B',seats:[2,3]}]);
      return;
    }
    if(type==='leave' || type==='quit') {
      hideLineup();
      this.closed=true;
      this.send({type:'leave'});
      this.ws?.close();
      this.root.onclick=null;
      sessionStorage.removeItem(storageKey);
      this.scene.endCelebration();
      this.scene.setDoubles(false);
      this.scene.clearTrail();
      this.exit();
    } else if(type==='easy'||type==='medium'||type==='hard') {
      this.settings.difficulty=type;
      this.draw();
    } else if(type==='to5'||type==='to7'||type==='to11'){
      this.settings.target=Number(type.slice(2));this.draw();
    } else if(type.startsWith('best')) {
      this.settings.bestOf=formatOf(Number(type.slice(4)));this.draw();
    } else if(['friends','bots','king','challenge'].includes(type)) {
      this.connect({type:'create',bots:type==='bots',king:type==='king',challenge:type==='challenge'});
    }
    else if(/^join[0-9]{6}$/.test(type)) {this.connect({type:'join',code:type.slice(4)});
    } else if(type.startsWith('seat')) this.send({type:'seat',seat:Number(type.slice(4))});
    else if(type==='pause'||type==='resume') this.send({type:'pause'});
    else if(type==='start'||type==='ready') this.send({type});
  }
  private prompt() {
    const f=this.current,l=this.lobby;
    if(!f || !l) return '2v2 · Ready up on your phone';
    if(l.king) {
      if(f.rules.winner) return l.seats[f.rules.winner===1?0:2]!.name+' wins';
      if(f.paused) return 'Paused';
      if(f.notice) return f.notice;
      if(l.me%2) return 'Watching · '+(l.me===1?'You’re next':'2nd in line');
      if(f.rules.awaitingServe) return (l.me===f.server?'Serve upward':'Receive')+' · '+f.serveSeconds+'s';
      return f.cover!==l.me?'Opponent receiving':f.rules.shotCountInRally<=2 && !f.rules.bouncesSinceLastHit?'Let it bounce':'Your ball';
    }
    if(f.rules.winner) return team(l.me)===f.rules.winner?'Victory':'Defeat';
    if(f.paused) return 'Paused';
    if(f.notice) return f.notice;
    if(f.rules.awaitingServe) {
      const score=f.rules.server===1?[f.rules.p1,f.rules.p2]:[f.rules.p2,f.rules.p1];
      return score.join('–')+'–'+(f.second?2:1)+' · '+(f.server===l.me?'Serve upward':seatLabel(f.server)+' serves')+
        ' → '+(f.receiver===l.me?'You':seatLabel(f.receiver))+' · '+f.serveSeconds+'s';
    }
    if(team(f.cover)!==team(l.me)) return 'Opponents receiving';
    if(f.cover!==l.me) return 'Partner covers';
    return f.rules.shotCountInRally<=2 && !f.rules.bouncesSinceLastHit ? 'Yours · Let it bounce' : 'Your ball';
  }
  phoneState(msg:StateMessage) {
    const f=this.current;
    msg.doubles=true;
    const l=this.lobby;
    msg.king=l?.king;
    if(msg.setup){
      msg.targetScore=l?.target??this.settings.target;
      msg.difficulty=l?.difficulty??this.settings.difficulty;
      msg.setup={...msg.setup,code:l?.code??'',best:l?.bestOf??this.settings.bestOf??1,
        status:this.status,host:!!l && l.me===l.host,ready:l?.seats[l.me]?.ready,
        busy:this.status.endsWith('…'),full:!!l && l.seats.every(s=>s?.online && s.ready),
        seats:l?.seats.map((s,i)=>!s?'-':i===l.me?'M':s.ready?'R':'W').join('')};
    }
    if(l && f){
      if(!l.king || !(l.me%2)) msg.myTeam=team(l.me);
      msg.energyPct=f.energy?.[l.me];
      msg.character=l.seats[l.me]?.character??msg.character;
      if(f.hit?.seat===l.me && !f.rules.awaitingServe)
        msg.impact={power:f.hit.power,timing:f.hit.timing,id:f.hit.id,shot:f.hit.shot,sweet:!!f.hit.sweet};
    }
    msg.competition=l?.king?'King':l?.stage!==undefined?'Stage '+(l.stage+1)+'/3':
      l?.bestOf && l.bestOf>1?'BO'+l.bestOf+' · '+l.series?.join('–'):undefined;
    msg.phase=!f?'lobby':f.rules.winner?'result':f.paused?'paused':'match';
    msg.mode='online_1v1';
    msg.movementMode=this.movement;
    msg.ruleset='classic';
    msg.banner=this.prompt();
    if(f) {
      msg.score={p1:f.rules.p1,p2:f.rules.p2};
      msg.whoServes=f.rules.server;
      msg.serveSide=f.right?'right':'left';
      msg.winner=f.rules.winner;
      msg.rallyCount=f.rules.rallyCount;
      msg.longestRally=f.rules.longestRally;
      msg.targetScore=f.rules.pointsToWin;
    }
  }
  private draw() {
    const l=this.lobby,f=this.current,prompt=this.prompt();
    const king=l?.king;
    const stage=l?.stage===undefined?undefined:challenges[l.stage];
    const best=l?.bestOf??1;
    const series=l?.series??[0,0];
    const done=seriesWon(best,...series);
    const won=!!f?.rules.winner;
    const crownDone=king && Math.max(...(l?.crowns??[]))>=3;
    const title=king?'King of the Court':stage?stage.name:best>1?'Best of '+best:'Doubles';
    const objective=stage ? 'Stage '+(l!.stage!+1)+' / 3 · '+stage.goal+
      (l?.stage===1?' · '+(f?.rules.longestRally??0)+'/4':l?.stage===2 && f?.bothHit?' ✓':'')
      :king?f?'Crowns · '+l.crowns![0]+' – '+l.crowns![2]+' · First to 3':'First to 3 crowns':best>1?'Best of '+best+' · '+series.join(' – '):'';
    const score=king && f ? l.seats[0]!.name+' '+f.rules.p1+' – '+f.rules.p2+' '+l.seats[2]!.name : f?`Team A &nbsp;${f.rules.p1} &nbsp;–&nbsp; ${f.rules.p2}&nbsp; Team B`:'';

    const key=prompt+score+f?.rules.rallyCount+objective+l?.round+Boolean(f?.paused)+(f?.hit?.id??'');

    const live=l && f && !f.paused && !f.rules.winner && !this.status;
    const view=this.movement+key+this.settings.target+this.settings.bestOf+this.settings.difficulty+this.status+(live?'':JSON.stringify(l)+this.phone+this.paired+!!this.qr);
    const phoneKey=live?key:view;
    if(phoneKey!==this.lastPhone) {this.lastPhone=phoneKey;this.broadcast();}
    if(this.viewKey===view) {
      if(live && f.energy) this.energyDisplay.update(f.energy);
      return;
    }
    this.viewKey=view;
    if(live) {
      const rally=rallyStatus(f.rules,f.rules.server,l.target??11,f.rules.rallyCount,!!f.rules.winner);

      closeRulebook();
      this.root.innerHTML=`<div class="duo-hud"><b>${score}</b><div>${king?(l.me%2?'Spectator':l.seats[l.me]!.name):seatLabel(l.me)+' · You'} &nbsp; / &nbsp; To ${l.target} &nbsp; / &nbsp; ${prompt}</div>
          ${objective?'<small class="objective">'+objective+'</small>':''}
          <span class="duo-rally ${rally.matchPoint?'clutch':''}">${rally.label ? rally.label+' · ' : ''}Rally ${f.rules.rallyCount}</span>
          ${rally.meter}
          <section class="duo-energy">${(king?[0,2]:[0,2,1,3]).map(i=>
            `<img class="duo-face" alt="" crossorigin="anonymous" src="${imageUrl(`/portraits/${l.seats[i]!.character}.webp`)}">`+energyBar(i,king?(i===0?'A':'B'):seatLabel(i))).join('')}</section></div>
        `;
      this.energyDisplay.bind(this.root);
      this.energyDisplay.update(f.energy ?? []);
      return;
    }

    const pairing=this.paired?'Choose your next action on your phone.':
      `<div class="duo-pair"><img width="150" src="${this.qr}" alt="Pair phone">Scan to connect · ${this.phone}</div>`;
    const seats=l?.seats.map((s,i)=>`<div class="duo-seat ${i===l.me?'mine':''}">
      <b>${king?['Court A','Next','Court B','Queue 2'][i]:seatLabel(i)} · ${s?.name??'Open'}</b>
      <div>${!s?'Waiting':!s.online?'Reconnecting':i===l.host?'Host':s.ready?'Ready':'Choosing'}</div></div>`).join('')??'';
    const body=`<h2>${f?prompt:l?'Game '+l.code:'Play with friends'}</h2>
      ${score} ${objective} ${done?'Series complete':crownDone?'Tournament complete':''}
      ${l?`<p>${l.bots?'Co-op':'Friends'} · To ${l.target} · ${l.reward?'+'+l.reward+' XP · +'+coinReward(l.reward===reward(!l.bots,true))+' coins':l.ranked?'Ranked':'Practice'}</p>`:''}
      <div class="duo-grid">${seats}</div>
      ${won?button('analysis','Match analysis &amp; heatmaps'):''}`;
    this.root.innerHTML=`<div class="duo-bg"><section class="duo-panel"><div class="lobby-head"><strong>${title}</strong>${ruleButton}</div>
      ${body}<div role="status">${this.status}</div>${pairing}</section></div>`;
  }
  update(dt:number,dir:number,qr:string,phone:string,paired:boolean,_invite:string) {

    if(this.qr!==qr || this.phone!==phone || this.paired!==paired) {
      this.qr=qr;this.phone=phone;this.paired=paired;this.draw();
    }
    const l=this.lobby,latest=this.current;
    if(!l || !latest || !this.frames.length) return;
    const previousTime=this.renderTime;
    this.renderTime=this.timing.advance(this.renderTime,latest.time,dt,this.cadence);
    // Align the timeline itself at contact so sound, ball and animation
    // agree. The next frame resumes here instead of skipping over travel.
    const first=this.pending[0];
    if(first && first.time>previousTime && first.time<=this.renderTime &&
       this.renderTime-first.time<=Math.min(dt*.5,1/120)) this.renderTime=first.time;
    let impact:Vec3|undefined;

    while(this.pending.length && this.pending[0]!.time<=this.renderTime) {
      const c=this.pending.shift()!;
      this.previousContact=c;
      if(latest.time-c.time>.25) continue;
      if(this.renderTime===c.time && !latest.rules.awaitingServe) impact=c.pos;
      if(c.kind==='hit') {
        const hit=c.event, slot=this.rig(hit.seat);
        this.scene.triggerSwingAnim(slot,hit.side,hit.shot,hit.pos);
        this.scene.setShotColor(hit.shot,slot);
        const power = hit.shot==='dink' ? .3 : hit.shot==='drop' ? .5 : hit.shot==='drive' ? .85 : .68;
        this.audio.playPaddleHit(hit.power??power,hit.shot,team(hit.seat)!==team(l.me),!!hit.sweet);
        if(hit.sweet) {this.scene.sweetSpot(hit.pos);}
      } else {
        this.scene.spawnBounceRipple(c.pos,isInBounds(c.pos.x,c.pos.z)?'#ffe938':'#ff4f64');
        this.audio.playBounce(9);
      }
    }
    while(this.frames.length>2 && this.frames[1]!.time<=this.renderTime) this.frames.shift();
    const a=this.frames[0]!,f=this.frames[1]??a;
    if(performance.now()<this.introEnd) dir=0;
    if(dir!==this.lastDir || f.paused) {
      if(!f.paused) this.send({type:'move',dir});
      this.lastDir=f.paused?0:dir;
    }
    const span=Math.max(.01,f.time-a.time);
    const t=Math.max(0,Math.min(1,(this.renderTime-a.time)/span));
    const avatars=f.positions.map((p,i)=>{
      const old=a.positions[i]!;
      return {pos:mix(old,p,t),speed:Math.hypot(p.x-old.x,p.z-old.z)/span,vx:(p.x-old.x)/span};
    });
    // Immediately acknowledge assisted depth on this screen only. Never
    // change the positions used by the server for reach or shot legality.
    const canMove=!latest.paused && !latest.rules.awaitingServe && !latest.rules.winner &&
      !(l.king && l.me%2) && performance.now()-this.lastArrival<150;
    const intent=canMove ? dir*(team(l.me)===1?1:-1) : 0;
    this.depthPreview+=(intent*.24-this.depthPreview)*(1-Math.exp(-30*dt));
    const local=avatars[l.me]!.pos;
    if(this.depthPreview) local.z=Math.sign(local.z)*Math.max(.85,Math.min(7.45,Math.abs(local.z+this.depthPreview)));
    const j=l.king?0:l.me%2,one=avatars[j]!,two=avatars[j+2]!;
    const prev=this.previousContact, next=this.pending[0];
    const start=prev && prev.time>a.time ? prev : {time:a.time,pos:a.ball};
    const end=next && next.time<f.time ? next : {time:f.time,pos:f.ball};
    const ball=impact ?? mix(start.pos,end.pos,Math.max(0,Math.min(1,
      (this.renderTime-start.time)/Math.max(.0001,end.time-start.time))));
    const me=avatars[l.me]!.pos;
    const near=Math.hypot(me.x-ball.x,me.z-ball.z)<1.9;
    this.scene.update({dt:Math.min(dt,.06),result:!!latest.rules.winner,paused:f.paused,ballActive:true,ballPos:ball,ballTrailEnabled:!f.rules.awaitingServe,
      landingPos:f.landing,landingInBounds:!!f.landing && isInBounds(f.landing.x,f.landing.z),
      timingRingState:l.king && l.me%2?'hidden':f.cover!==l.me?'approaching':near?'perfect':'window',timingRingProgress:1,
      turnPosition:f.paused || f.rules.winner || f.notice ? undefined :
        avatars[f.rules.awaitingServe ? f.server : f.cover]?.pos,
      serveHighlight:f.rules.awaitingServe?{server:f.rules.server,side:f.right?'right':'left'}:null,
      p1Pos:one.pos,p2Pos:two.pos,p1Speed:one.speed,p2Speed:two.speed,p1VelX:one.vx,p2VelX:two.vx,
      partners:l.king?undefined:[avatars[1-j]!,avatars[3-j]!],focusX:ball.x*.25});
  }
}
