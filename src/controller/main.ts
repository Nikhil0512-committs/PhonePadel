import './account.css';
import { PhoneShop } from './shop.js';
import { imageUrl } from '../media.js';
import { loadSavedCalibration, saveCalibration } from './calibrationStore.js';
import { bindRoomCode, rememberCode } from '../ui/roomCode.js';
import { movementPicker } from '../ui/movement.js';
import { Haptics } from './haptics.js';
import { capacity, passives } from '../shared/stamina.js';
import { WristTracker } from '../shared/paddlePose.js';
import { motionTime } from './motionClock.js';
import { PaddleView } from './paddleView.js';
import { SwingProfile } from './swingProfile.js';
import '../ui/matchDisplay.css';
import { requestExit, syncExit, confirmingExit } from '../ui/exit.js';
import { rallyStatus, unlockHint } from '../ui/matchDisplay.js';
import { closeRulebook, ruleButton, openRulebook } from '../ui/rulebook.js';
import { courtAvailable, courtPrices, mastery, unlockXP } from '../shared/progression.js';
import { bindStrokePad, touchStroke } from './touchStroke.js';
import { bindGuide, lessonCard, paddleIcon } from './learn.js';
import './style.css';
import { GAME_CONFIG } from '../shared/config.js';
import {
  swingEventToMessage,
  type ClientToServerMessage,
  type FeedbackMessage,
  type ServerToClientMessage,
  type StateMessage,
} from '../shared/protocol.js';
import { ControllerRtcLink } from '../shared/rtcPeer.js';
import {
  SwingDetector, SwingPhase, type ResponseMode,
  buildDirectionalCalibration,
  computeNeutralCalibration,
  createDefaultCalibration,
  validateNeutralSamples,
} from '../shared/swingDetector.js';
import { WebSocketTransport } from '../shared/wsTransport.js';
import type {
  CalibrationData,
  CharacterId,
  CourtRuleset,
  CourtTheme,
  DeviceInfoSnapshot,
  Difficulty,
  GameMode,
  Handedness,
  MenuActionType,
  MotionSample,
  MoveDir,
  MovementMode,
  PlatformKind,
  PlayerSlot,
  SwingEvent,
} from '../shared/types.js';
import { SensorDebugView } from './debugView.js';

type ControllerStep = 'safety' | 'connect' | 'motion' | 'calibrate' | 'ready';

type CalStage =
  | 'choose_hand'
  | 'hold_still'
  | 'cal_left'
  | 'cal_right'
  | 'cal_up'
  | 'cal_down'
  | 'done';

const STORAGE_TOKEN_KEY = 'phonepadel.playerToken';

const STORAGE_SENS_KEY = 'phonepadel.sensitivity';

type SensitivityPreset = 'light' | 'normal' | 'firm';
const SENSITIVITY_MULT: Record<SensitivityPreset, number> = {
  light: 0.72,
  normal: 1.0,
  firm: 1.35,
};

function getOrCreatePlayerToken(): string {
  let existing:string|null=null;
  try { existing=localStorage.getItem(STORAGE_TOKEN_KEY); } catch { /* session only */ }
  if (existing && existing.length >= 8) return existing;
  const fresh =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `p-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  try { localStorage.setItem(STORAGE_TOKEN_KEY, fresh); } catch { /* session only */ }
  return fresh;
}



function getScreenAngleDeg(): number {
  const angle = window.screen?.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0;
  return Number.isFinite(angle) ? Number(angle) : 0;
}

function detectPlatform(): PlatformKind {
  const ua = navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  if (/android/.test(ua)) return 'android';
  return 'desktop';
}

class ControllerApp {
  private readonly haptics=new Haptics();
  private readonly appEl: HTMLElement;
  private readonly flashEl: HTMLElement;
  private readonly transport = new WebSocketTransport();
  private readonly rtc: ControllerRtcLink;
  private readonly platform = detectPlatform();
  private readonly playerToken = getOrCreatePlayerToken();
  private readonly paddleView=new PaddleView();
  private readonly swingProfile = new SwingProfile();
  private readonly detector: SwingDetector;
  private readonly debugView: SensorDebugView;

  private step: ControllerStep = 'safety';
  private roomCode = '';
  private playerNumber: PlayerSlot | null = null;
  private joined = false;
  private joinError = '';
  private motionStatus: 'idle' | 'active' | 'denied' | 'unsupported' | 'insecure' = 'idle';
  private motionHelp = '';
  private motionListenerBound = false;
  private orientationListenerBound = false;
  private lastOrientation: { alpha?: number; beta?: number; gamma?: number } = {};
  private wakeLock: WakeLockSentinel | null = null;
  private wrist=new WristTracker();
  private forceStreamSensors = false;
  private lastTelemetrySentMs = 0;

  private hand: Handedness = 'right';
  private advancedGrip=false;
  private calStage: CalStage = 'choose_hand';
  private calHoldStartMs = 0;
  private calHoldSamples: MotionSample[] = [];
  private calNeutral: ReturnType<typeof computeNeutralCalibration> | null = null;
  private calLeftSwings: SwingEvent[] = [];
  private calRightSwings: SwingEvent[] = [];
  private calUpSwings: SwingEvent[] = [];
  private calDownSwings: SwingEvent[] = [];
  private calFeedbackMsg = '';
  private calFeedbackOk = true;
  private calibrated = false;
  private calTimer: number | null = null;

  private gameState: StateMessage | null = null;
  private lastContact='';
  private lastTiming='';
  private feedbackText = 'Follow the arrow on the court';
  private feedbackClass = '';
  private feedbackTimer: number | null = null;
  private flashTimer: number | null = null;
  private toolsOpen = false;
  private touchOnly = false;
  private showMotionOptions = false;
  private readonly shop=new PhoneShop();
  private accountAuth='';
  private async checkInvites(){
    if(document.hidden||!this.joined||this.playerNumber!==1||!this.gameState?.setup?.store||!this.shop.pin||
        document.querySelector('dialog[open]')||!document.querySelector('[data-social]'))return;
    try{
      const {api}=await import('../screen/profile.js');
      const auth=JSON.stringify({room:this.roomCode,token:this.playerToken,pin:this.shop.pin});
      const list=await api<{status:string;invite?:string}[]>('friends',undefined,auth);
      const count=list.filter(f=>f.status==='incoming'||f.invite).length;
      const button=document.querySelector('[data-social]');
      if(button)button.textContent=count?'Friends · '+count:'Friends';
    }catch(error){if((error as {status?:number}).status===403){this.shop.pin='';this.accountAuth='';}}
  }
  private accountBusy=false;
  private closeAccount(){
    document.querySelectorAll<HTMLDialogElement>('dialog.account-box,dialog.tv-pin').forEach(d=>d.close());
    this.accountAuth='';
  }

  private async openAccount(friends:boolean){
    if(this.accountBusy || !this.joined || this.playerNumber!==1 || !this.gameState?.setup?.store)return;
    this.accountBusy=true;
    const dialog=document.createElement('dialog');
    dialog.className='tv-pin';
    document.body.append(dialog);
    dialog.onclose=()=>{dialog.remove();this.accountBusy=false;};
    dialog.showModal();
    const send=(command:string)=>this.sendGameMsg({type:'menu_action',action:'remote',command});
    const open=async(pin:string)=>{
      dialog.innerHTML='<p>Connecting…</p><button>Cancel</button>';
      dialog.querySelector('button')!.onclick=()=>dialog.close();
      try{
        const {api,showProfile,showRivals}=await import('../screen/profile.js');
        if(!dialog.open)return;
        const auth=JSON.stringify({room:this.roomCode,token:this.playerToken,pin});
        if(auth!==this.accountAuth)await api('paired',undefined,auth);
        if(!dialog.open || !this.joined)return;
        this.accountAuth=auth;
        this.shop.pin=pin;
        dialog.close();
        if(friends)showRivals(this.roomCode,'',()=>this.sendMenuAction('set_mode',{mode:'online_1v1'}),
          code=>send('challengeJoin'+code),!!(this.gameState?.guestScreen||this.gameState?.setup?.busy),auth);
        else showProfile(auth,()=>send('signout'+pin));
      }catch(error){
        this.accountAuth='';this.shop.pin='';
        if(dialog.open)promptPin((error as Error).message);
      }
    };
    const promptPin=(error='')=>{
      dialog.innerHTML=`<form><h2>Enter TV PIN</h2><p>Use the six digits shown on your game screen.</p>
        <input required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" aria-label="TV PIN" autocomplete="off">
        <p role="alert"></p><button class="chip-btn">Continue</button><button type="button">Cancel</button></form>`;
      dialog.querySelector('[role=alert]')!.textContent=error;
      dialog.querySelector('form')!.onsubmit=e=>{e.preventDefault();void open(dialog.querySelector('input')!.value);};
      dialog.querySelector<HTMLButtonElement>('[type=button]')!.onclick=()=>dialog.close();
      dialog.querySelector('input')!.focus();
    };
    if(/^[0-9]{6}$/.test(this.shop.pin))await open(this.shop.pin);else promptPin();
  }
  private showMatchOptions = false;
  private touchHand?: 'left'|'right';
  private fallbackSeq = 9000;
  private responseMode:ResponseMode='balanced';
  private sensitivity: SensitivityPreset = 'normal';
  private lastMotionEventAt = 0;
  private lastLiveAccel = 0;
  private lastLiveRot = 0;
  private lastBarUpdateMs = 0;
  private liveAccelFillEl: HTMLElement | null = null;
  private liveRotFillEl: HTMLElement | null = null;
  private lastSwingSummary = 'No swing detected yet';
  private activeMoveDir: MoveDir = 0;
  private activeMovePointerId: number | null = null;
  private lastReadyLayoutKey = '';

  private topbarEl!: HTMLElement;
  private mainCardEl!: HTMLElement;

  constructor() {
    const app = document.getElementById('app');
    if (!app) throw new Error('Missing #app root');
    this.appEl = app;

    this.flashEl = document.createElement('div');
    this.flashEl.className = 'feedback-flash';
    document.body.appendChild(this.flashEl);

    const savedCal = loadSavedCalibration();
    if (savedCal) {
      this.hand = savedCal.hand;
      this.detector = new SwingDetector(savedCal);
      this.swingProfile.restore(savedCal);
      this.calibrated = true;
    } else {
      this.detector = new SwingDetector(createDefaultCalibration('right'));
    }

    try {
      const mode=localStorage.getItem('phonepadel.response');
      if(mode==='relaxed' || mode==='competitive') this.responseMode=mode;
      const noise=JSON.parse(localStorage.getItem('phonepadel.noise')??'null');
      if(savedCal && noise?.at===savedCal.calibratedAt) this.detector.restoreNoise(noise.value);
    } catch { /* Defaults also work without persistent storage. */ }
    let savedSens:SensitivityPreset|null=null;
    try { savedSens=localStorage.getItem(STORAGE_SENS_KEY) as SensitivityPreset|null; } catch { /* optional */ }
    if (savedSens && savedSens in SENSITIVITY_MULT) {
      this.sensitivity = savedSens;
    }
    this.detector.setSensitivityMultiplier(SENSITIVITY_MULT[this.sensitivity]);

    this.rtc = new ControllerRtcLink({
      sendSignal: (msg) => this.transport.send(msg),
      onMessage: (msg) => this.handleServerMessage(msg),
      onState: () => {
        this.transport.setPingIntervalMs(
          this.rtc.isOpen()
            ? GAME_CONFIG.server.pingIntervalP2pActiveMs
            : 1500,
        );
        this.renderTopbar();
      },
      onRtt: () => this.renderTopbar(),
    });

    this.debugView = new SensorDebugView(this.detector, {
      onInjectReplaySwing: (swing) => {
        if (this.joined && this.gameState?.phase === 'test_lab') {
          this.sendGameMsg(swingEventToMessage({ ...swing, source: 'replay' }));
          this.showFeedback({
            type: 'feedback',
            kind: 'hit',
            reason: `Injected replay ${swing.side} (aimX=${(swing.aimX ?? swing.faceAngle).toFixed(2)})`,
          });
        } else {
          this.showFeedback({
            type: 'feedback',
            kind: 'miss',
            reason: 'Open Sensor Lab to inject replay swings',
          });
        }
      },
      onForceStreamChange: (enabled) => {
        this.forceStreamSensors = enabled;
      },
      getDeviceInfo: (): DeviceInfoSnapshot => {
        const avail = this.detector.getDiagnostics().availability;
        return {
          platform: this.platform,
          userAgent: navigator.userAgent,
          screenAngleDeg: getScreenAngleDeg(),
          hasLinearAccel: avail.hasLinearAccel,
          hasGravity: avail.hasGravity,
          hasGyro: avail.hasGyro,
          hasOrientation: avail.hasOrientation,
          sampleRateHz: avail.sampleRateHz,
          orientationMode: avail.orientationMode,
        };
      },
    });

    const params = new URLSearchParams(window.location.search);
    const paramRoom = params.get('room')?.trim().toUpperCase() ?? '';
    if (/^[A-Z]{4}$/.test(paramRoom)) {
      this.roomCode = paramRoom;
    }

    window.setInterval(()=>void this.checkInvites(),20000);
    this.setupLayout();
    this.bindTransport();
    this.bindVisibilityWakeLock();
    this.bindKeyboardFallback();
    this.transport.connect();
    this.render();
  }

  private setupLayout(): void {
    this.topbarEl = document.createElement('header');
    this.topbarEl.className = 'topbar';

    this.mainCardEl = document.createElement('main');
    this.mainCardEl.addEventListener('click',e=>{
      if ((e.target as HTMLElement).closest('[data-rulebook]')) openRulebook();
    });
    this.mainCardEl.className = 'card';

    this.appEl.append(this.topbarEl, this.mainCardEl, this.debugView.root);
  }

  private bindTransport(): void {
    this.transport.onStatus((status) => {
      if (status === 'connected' && this.roomCode && !this.joined && this.step !== 'safety') {
        this.sendJoin();
      }
      if (status === 'reconnecting' || status === 'disconnected') {
        this.joined = false;
        this.closeAccount();
        this.sendMoveDir(0);
        this.activeMovePointerId = null;
        this.rtc.close();
      }
      this.renderTopbar();
    });

    this.transport.onRtt(() => {
      this.renderTopbar();
    });

    this.transport.onMessage((msg) => {
      this.handleServerMessage(msg);
    });
  }

  private handleServerMessage(msg: ServerToClientMessage): void {
    switch (msg.type) {
      case 'rtc_offer':
        void this.rtc.handleOffer(msg.sdp,msg.retry && this.joined
          ? {roomCode:this.roomCode.toUpperCase(),playerToken:this.playerToken} : undefined);
        break;

      case 'rtc_ice':
        void this.rtc.handleIce(msg.candidate);
        break;

      case 'joined':
        this.joined = true;
        this.joinError = '';
        this.playerNumber = msg.playerNumber;
        if (this.step === 'connect') {
          this.step = this.motionStatus === 'active' ? (this.calibrated ? 'ready' : 'calibrate') : 'motion';
        }
        if (this.step === 'ready') {
          this.sendReady(true);
        }
        this.render();
        break;

      case 'state': {
        if (this.gameState?.phase !== msg.phase) {
          if(msg.phase==='result'||msg.phase==='paused'||msg.phase==='lobby') this.swingProfile.save();
          if(msg.phase==='lobby'||msg.phase==='result') this.lastContact=this.lastTiming='';
          this.showMatchOptions=false;
          window.scrollTo(0,0);
          this.toolsOpen=false;
          closeRulebook();
        }
        if(this.step==='ready')this.haptics.state(this.gameState,msg);
        if(msg.phase==='match' && msg.doubles && msg.impact && msg.impact.id!==this.gameState?.impact?.id) {
          this.showFeedback({type:'feedback',kind:'hit',...msg.impact},false);
        }
        syncExit(msg.phase);
        this.gameState = msg;
        if(!msg.setup?.store && (this.accountAuth||this.accountBusy))this.closeAccount();
        this.shop.update(msg);
        // Do not clobber safety/connect/motion/calibration UI while the player is setting up.
        if (this.step === 'ready') {
          const nextKey = this.computeReadyLayoutKey();
          const phaseNow = msg.phase;
          if (
            this.lastReadyLayoutKey === nextKey &&
            (phaseNow === 'match' || phaseNow === 'wall_rally' || phaseNow==='lobby' || phaseNow==='setup')
          ) {
            this.updateReadyDynamicFields();
          } else {
            this.render();
          }
        }
        break;
      }

      case 'feedback':
        this.showFeedback(msg);
        break;

      case 'error':
        this.joinError = msg.message;
        if (this.step === 'ready' || this.step === 'motion') {
          this.step = 'connect';
        }
        this.render();
        break;
    }
  }

  private sendGameMsg(msg: ClientToServerMessage): void {
    if (!this.rtc.send(msg)) {
      this.transport.send(msg);
    }
  }

  private bindVisibilityWakeLock(): void {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.motionStatus === 'active') {
        this.detector.reset();
        void this.requestWakeLock();
      } else if (document.visibilityState === 'hidden') {
        this.swingProfile.save();
        try {
          localStorage.setItem('phonepadel.noise',JSON.stringify({
            at:this.detector.getCalibration().calibratedAt,value:this.detector.noiseFloor
          }));
        } catch { /* Optional local tuning. */ }
        this.haptics.stop();
        this.activeMovePointerId = null;
        this.sendMoveDir(0);
      }
    });
    window.addEventListener('blur', () => {
      this.activeMovePointerId = null;
      this.sendMoveDir(0);
    });
    window.addEventListener('pointerup', (ev) => {
      if (this.activeMovePointerId !== null && ev.pointerId === this.activeMovePointerId) {
        this.activeMovePointerId = null;
        this.sendMoveDir(0);
      }
    });
    window.addEventListener('pointercancel', (ev) => {
      if (this.activeMovePointerId !== null && ev.pointerId === this.activeMovePointerId) {
        this.activeMovePointerId = null;
        this.sendMoveDir(0);
      }
    });
  }

  private bindKeyboardFallback(): void {
    window.addEventListener('keydown', (ev) => {
      if (document.querySelector('dialog[open]')) return;
      if (ev.code === 'Space' && !this.toolsOpen && this.step === 'ready' && (this.touchOnly || this.motionStatus !== 'active')) {
        ev.preventDefault();
        if (!ev.repeat) this.triggerFallbackSwing();
      }
    });
  }

  private sendJoin(): void {
    const code = this.roomCode.trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(code)) {
      this.joinError = 'Enter the 4-letter room code shown on the screen.';
      this.render();
      return;
    }
    this.joinError = '';
    this.transport.send({
      type: 'join',
      roomCode: code,
      playerToken: this.playerToken,
    });
  }

  private sendReady(ready: boolean): void {
    this.sendGameMsg({
      type: 'ready',
      ready,
      hand: this.hand,
      calibrated: this.calibrated,
      calibration: this.detector.getCalibration(),
    });
  }

  private sendMenuAction(
    action: MenuActionType,
    extra?: {
      mode?: GameMode;
      ruleset?: CourtRuleset;
      theme?: CourtTheme;
      movementMode?: MovementMode;
      difficulty?: Difficulty;
      character?: CharacterId;
      targetScore?: number;
    },
  ): void {
    this.sendGameMsg({
      type: 'menu_action',
      action,
      ...extra,
    });
  }

  private sendMoveDir(dir: MoveDir): void {
    if (this.activeMoveDir === dir) return;
    this.activeMoveDir = dir;
    if (dir !== 0) this.haptics.play(10);
    if (this.joined && (this.rtc.isOpen() || this.transport.status === 'connected')) {
      this.sendGameMsg({ type: 'move_input', dir });
    }
    const fwdBtn = this.mainCardEl.querySelector('#move-fwd');
    const backBtn = this.mainCardEl.querySelector('#move-back');
    if (fwdBtn) fwdBtn.classList.toggle('active', dir === -1);
    if (backBtn) backBtn.classList.toggle('active', dir === 1);
  }

  private computeReadyLayoutKey(): string {
    const st = this.gameState;
    const isHost = this.playerNumber === 1 || !this.playerNumber;
    const phase = st?.phase ?? 'lobby';
    const mode = st?.mode ?? 'match';
    const movement = st?.movementMode ?? 'auto';
    const tutKey = st?.tutorial
      ? `${st.tutorial.index}:${st.tutorial.practicing}:${st.tutorial.completed}`
      : '';
    return [
      isHost ? 1 : 0, Boolean(st?.doubles),st?.guestScreen,st?.winner,st?.myTeam,st?.myReady,st?.rivalReady,
      phase,
      mode,
      movement,
      st?.ruleset ?? 'classic',
      st?.theme ?? 'sakura',
      st?.difficulty ?? 'medium',
      st?.character ?? 'jake',
      st?.cpuCharacter,st?.xp,JSON.stringify(st?.setup),st?.competition,
      st?.targetScore ?? GAME_CONFIG.rules.pointsToWin,
      this.motionStatus,
      this.sensitivity,
      tutKey,
    ].join('|');
  }

  private updateRallyDisplay() {
    const st=this.gameState;
    const el=this.mainCardEl.querySelector<HTMLElement>('.phone-rally');
    if (!st || !el) return;
    const r=rallyStatus(st.score,st.whoServes,st.targetScore ?? GAME_CONFIG.rules.pointsToWin,st.rallyCount,!!st.winner);
    const title=(st.competition ? st.competition+' · ':'')+(r.label ? r.label+' · ' : '')+'Rally '+st.rallyCount;
    if(el.dataset.title===title) return;
    el.classList.toggle('clutch',r.matchPoint);
    el.dataset.title=title;
    el.innerHTML=title+r.meter;
  }

  private updateReadyDynamicFields(): void {
    const st = this.gameState;
    if (!st) return;
    const isWall = st.phase === 'wall_rally' || st.mode === 'wall_rally';
    const fuel=this.mainCardEl.querySelector('meter');
    const pct=Math.round(st.energyPct ?? 100);
    if(fuel && fuel.value!==pct) {
      fuel.value=pct;
      this.mainCardEl.querySelector('#fuel-label')!.textContent=pct+'%';
    }
    const p1El = this.mainCardEl.querySelector('#score-p1');
    const p2El = this.mainCardEl.querySelector('#score-p2');
    const l1El = this.mainCardEl.querySelector('#score-l1');
    const l2El = this.mainCardEl.querySelector('#score-l2');
    const srvEl = this.mainCardEl.querySelector('#score-server');
    const phaseEl = this.mainCardEl.querySelector('#score-phase');
    if (l1El) l1El.textContent = isWall ? 'Rally' : st?.king ? 'Court A' : st?.doubles ? 'Team A' : st?.mode === 'online_1v1' ? 'P1' : 'You (P1)';
    if (l2El) l2El.textContent = isWall ? 'Best' : st?.king ? 'Court B' : st?.doubles ? 'Team B' : st?.mode === 'online_1v1' ? 'P2' : 'AI';
    if (p1El) p1El.textContent = String(isWall ? st.rallyCount : st.score.p1);
    if (p2El) p2El.textContent = String(isWall ? st.bestWallRally : st.score.p2);
    if (phaseEl) phaseEl.textContent = st.phase.replace('_', ' ');
    if (srvEl) {
      srvEl.textContent = st.doubles ? st.banner ?? 'Doubles' : isWall
        ? 'Practice wall'
        : `${st.whoServes === 1 ? 'P1' : st.mode === 'online_1v1' ? 'P2' : 'AI'} serves (${st.serveSide.toUpperCase()})`;
    }
    this.updateRallyDisplay();
    const superBtn = this.mainCardEl.querySelector('#arm-super-btn') as HTMLButtonElement | null;
    if (superBtn) {
      const superCharge = st.superCharge ?? 0;
      const superArmed = Boolean(st.superArmed);
      const superReady = superCharge >= GAME_CONFIG.superShot.maxCharge;
      superBtn.disabled = !superReady;
      superBtn.style.setProperty('--charge',superCharge+'%');
      superBtn.className = `btn ${superArmed ? 'btn-sun' : superReady ? 'btn-primary' : 'btn-outline'} btn-sm`;
      superBtn.textContent = superArmed
        ? 'Super ready · Hit now'
        : superReady
          ? 'Tap to arm super shot'
          : `Super · ${superCharge}%`;
    }
  }

  private async requestWakeLock(): Promise<void> {
    try {
      const wl = (navigator as Navigator & { wakeLock?: WakeLock }).wakeLock;
      if (wl) {
        if (this.wakeLock && !this.wakeLock.released) return;
        this.wakeLock = await wl.request('screen');
      }
    } catch {
      // Optional enhancement; ignore unsupported/denied
    }
  }

  private async enableMotionSensors(): Promise<void> {
    if (!window.isSecureContext) {
      this.motionStatus = 'insecure';
      this.motionHelp =
        'Open the game over HTTPS to swing, or use the touch pad.';
      this.render();
      return;
    }

    if (typeof DeviceMotionEvent === 'undefined') {
      this.motionStatus = 'unsupported';
      this.motionHelp =
        'Motion is unavailable in this browser. Use the touch pad instead.';
      this.render();
      return;
    }

    const dm = DeviceMotionEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };

    if (typeof dm.requestPermission === 'function') {
      try {
        const result = await dm.requestPermission();
        if (result !== 'granted') {
          this.motionStatus = 'denied';
          this.motionHelp =
            'Motion permission was denied. On iPhone: Settings → Safari → Motion & Orientation Access, then reload and try again.';
          this.render();
          return;
        }
      } catch {
        this.motionStatus = 'denied';
        this.motionHelp =
          'Could not request motion permission. Reload this page and tap Enable Motion again.';
        this.render();
        return;
      }
    }

    // Request optional DeviceOrientation permission (iOS 13+) for full quaternion heading tracking.
    const doe = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<'granted' | 'denied'> } }).DeviceOrientationEvent;
    if (doe && typeof doe.requestPermission === 'function') {
      try {
        await doe.requestPermission();
      } catch {
        // Degraded gyro+gravity mode handles missing DeviceOrientation gracefully.
      }
    }

    this.touchOnly=false;
    this.bindMotionListener();
    this.motionStatus = 'active';
    this.motionHelp = '';
    void this.requestWakeLock();
    if(this.calibrated) {
      this.detector.beginMotionSession();
      this.step='ready';
      this.sendReady(true);
      this.render();
    } else this.startCalibrationFlow();
  }

  private bindMotionListener(): void {
    if (!this.orientationListenerBound && typeof window.DeviceOrientationEvent !== 'undefined') {
      this.orientationListenerBound = true;
      window.addEventListener('deviceorientation', (ev) => {
        this.lastOrientation = {
          alpha: typeof ev.alpha === 'number' && Number.isFinite(ev.alpha) ? ev.alpha : undefined,
          beta: typeof ev.beta === 'number' && Number.isFinite(ev.beta) ? ev.beta : undefined,
          gamma: typeof ev.gamma === 'number' && Number.isFinite(ev.gamma) ? ev.gamma : undefined,
        };
      });
    }

    if (this.motionListenerBound) return;
    this.motionListenerBound = true;

    window.addEventListener('devicemotion', (ev) => {
      const captured=motionTime(ev.timeStamp,performance.now(),performance.timeOrigin);
      if(captured===null) return;
      const accel = ev.acceleration;
      const accelG = ev.accelerationIncludingGravity;
      const rot = ev.rotationRate;

      const hasLinearAccel = Boolean(
        accel &&
          (typeof accel.x === 'number' || typeof accel.y === 'number' || typeof accel.z === 'number'),
      );
      const hasGravity = Boolean(
        accelG &&
          (typeof accelG.x === 'number' || typeof accelG.y === 'number' || typeof accelG.z === 'number'),
      );
      const hasGyro = Boolean(
        rot &&
          (typeof rot.alpha === 'number' || typeof rot.beta === 'number' || typeof rot.gamma === 'number'),
      );

      // Keep unavailable sensors explicitly flagged so SensorProcessor can run orientation-aware gravity
      // compensation (accelWithG - estimatedCurrentGravity) without subtracting stale neutral gravity.
      const sample: MotionSample = {
        t: captured,
        ax: typeof accel?.x === 'number' ? accel.x : 0,
        ay: typeof accel?.y === 'number' ? accel.y : 0,
        az: typeof accel?.z === 'number' ? accel.z : 0,
        gx: typeof accelG?.x === 'number' ? accelG.x : 0,
        gy: typeof accelG?.y === 'number' ? accelG.y : 0,
        gz: typeof accelG?.z === 'number' ? accelG.z : 0,
        ra: typeof rot?.alpha === 'number' ? rot.alpha : 0,
        rb: typeof rot?.beta === 'number' ? rot.beta : 0,
        rg: typeof rot?.gamma === 'number' ? rot.gamma : 0,
        hasLinearAccel,
        hasGravity,
        hasGyro,
        orientAlpha: this.lastOrientation.alpha,
        orientBeta: this.lastOrientation.beta,
        orientGamma: this.lastOrientation.gamma,
        screenAngleDeg: getScreenAngleDeg(),
        platform: this.platform,
      };

      // Handle calibration hold-still capture
      if (this.step === 'ready' && (this.touchOnly || confirmingExit())) return;
      if (this.step === 'calibrate' && this.calStage === 'hold_still') {
        if(sample.t>=this.calHoldStartMs && (hasLinearAccel || hasGravity))
          this.calHoldSamples.push(sample);
        this.lastMotionEventAt = sample.t;
        return;
      }

      this.detector.setResponseMode(this.step==='ready' ? this.responseMode : 'balanced');
      const state=this.gameState;
      this.detector.setSoftTouchEnabled(this.step==='ready' && this.joined && !this.toolsOpen &&
        (state?.phase==='wall_rally' || state?.phase==='test_lab' ||
          (state?.phase==='tutorial' && !!state.tutorial?.practicing &&
            (state.tutorial.shotHint==='dink'||state.tutorial.shotHint==='drop')) ||
          (state?.phase==='match' && state.rallyCount>0)));
      const previousPhase=this.detector.getPhase();
      const { processed, swing:raw } = this.detector.processSampleWithDiagnostics(sample);
      const swing=raw && this.responseMode==='balanced' && this.step==='ready' && this.joined &&
        !this.toolsOpen && (state?.phase==='wall_rally' || (state?.phase==='match' && state.rallyCount>0))
        ? this.swingProfile.apply(raw,this.detector.getCalibration()) : raw;
      // Get the swing onto the wire before debug logging, meters and feedback.
      if (swing && this.step === 'ready' && this.joined && !this.toolsOpen &&
          (state?.phase==='match' || state?.phase==='wall_rally' || state?.phase==='tutorial' || state?.phase==='test_lab')) {
        const message=swingEventToMessage({ ...swing, shotHint: 'auto', source: 'sensor' });
        // Include browser queue delay in the existing contact compensation.
        message.emitTime=performance.now();
        message.sensorHz=this.detector.getDiagnostics().availability.sampleRateHz;
        this.sendGameMsg(message);
      }
      if(this.step==='ready' && this.joined && !this.toolsOpen && this.rtc.isOpen() &&
          (state?.phase==='match' || state?.phase==='wall_rally' || state?.phase==='tutorial' || state?.phase==='test_lab')) {
        const starting=previousPhase!==SwingPhase.FORWARD_SWING &&
          this.detector.getPhase()===SwingPhase.FORWARD_SWING;
        const packet=this.wrist.sample(processed,starting);
        if(packet) this.rtc.sendPose(packet);
      }
      if(!this.toolsOpen && this.step==='ready' && !document.hidden)
        this.paddleView.update(processed,this.detector.getCalibration());
      if(this.debugView.capturing)
        this.debugView.pushProcessedSample(processed, this.detector.getDiagnostics().liveVelocity);
      this.maybeStreamTelemetry(sample);
      this.lastMotionEventAt = sample.t;
      this.lastLiveAccel = Math.hypot(processed.linearPlayer.x, processed.linearPlayer.y, processed.linearPlayer.z);
      this.lastLiveRot = Math.hypot(processed.gyroPlayer.x, processed.gyroPlayer.y, processed.gyroPlayer.z);
      if(this.toolsOpen || this.step!=='ready') this.updateLiveMotionBar();

      if (swing) {
        this.debugView.recordSwingDetected(swing);
        const pwrPct = Math.round(swing.power * 100);
        const liftArrow = swing.lift > 0.25 ? '↗' : swing.lift < -0.25 ? '↘' : '→';
        const aim = swing.aimX ?? swing.faceAngle;
        const dir = aim < -0.08 ? '←L' : aim > 0.08 ? 'R→' : '↑C';
        this.lastSwingSummary = `${swing.side.toUpperCase()} · ${pwrPct}% · ${liftArrow} ${dir} (${aim.toFixed(2)}) · conf=${Math.round((swing.aimConfidence ?? 0) * 100)}%`;
        const sumEl = this.mainCardEl.querySelector('#last-swing-summary');
        if (sumEl) sumEl.textContent = this.lastSwingSummary;

        if (this.step === 'calibrate' && this.calStage.startsWith('cal_')) {
          this.handleDirectionalCalSwing(swing);
          return;
        }
      }
    });
  }

  private maybeStreamTelemetry(sample: MotionSample): void {
    if (!this.joined) return;
    const phase = this.gameState?.phase ?? 'lobby';
    const shouldStream =
      this.forceStreamSensors || phase === 'lobby' || phase === 'setup';
    if (!shouldStream) return;

    const minIntervalMs = 1000 / GAME_CONFIG.swingDetection.telemetryHz;
    if (sample.t - this.lastTelemetrySentMs < minIntervalMs) return;
    this.lastTelemetrySentMs = sample.t;
    this.sendGameMsg({ type: 'sensor_sample', sample });
  }

  private rememberCalibration(data:CalibrationData) {
    if(!saveCalibration(data)) this.feedbackText='Calibration active for this session only · Storage unavailable';
  }

  private startCalibrationFlow(): void {
    this.calibrated=false;
    this.touchOnly = false;
    this.step = 'calibrate';
    this.calNeutral=null;
    this.calStage = 'choose_hand';
    this.calLeftSwings = [];
    this.calRightSwings = [];
    this.calUpSwings = [];
    this.calDownSwings = [];
    this.calHoldSamples = [];
    this.calFeedbackMsg = '';
    this.calFeedbackOk = true;
    this.clearCalTimer();
    this.render();
  }

  private useGrip():void {
    const data={...createDefaultCalibration(this.hand),...this.calNeutral,calibratedAt:Date.now()};
    this.detector.setCalibration(data);
    this.rememberCalibration(data);
    this.calibrated=true;
    this.step='ready';
    this.haptics.play(30);
    this.sendReady(true);
    this.render();
  }

  private startHoldStill(): void {
    this.calNeutral=null;
    this.calStage = 'hold_still';
    this.calHoldSamples = [];
    this.calFeedbackMsg = '';
    // Ignore the tap and give the player time to settle into their grip.
    this.calHoldStartMs = performance.now()+450;
    this.detector.setHandedness(this.hand);
    this.render();

    this.clearCalTimer();
    this.calTimer = window.setInterval(() => {
      const elapsed = performance.now() - this.calHoldStartMs;
      if(elapsed<0) return;
      const fill = this.mainCardEl.querySelector('.progress-fill') as HTMLElement | null;
      const label = this.mainCardEl.querySelector('#hold-label');
      const pct = Math.min(100, (elapsed / GAME_CONFIG.calibration.neutralHoldMs) * 100);
      if (fill) fill.style.width = `${pct}%`;
      if (label) {
        const remain = Math.max(0, (GAME_CONFIG.calibration.neutralHoldMs - elapsed) / 1000);
        label.textContent = `Hold steady: ${remain.toFixed(1)}s`;
      }
      if (elapsed >= GAME_CONFIG.calibration.neutralHoldMs) {
        const now=performance.now();
        const samples=this.calHoldSamples=this.calHoldSamples.filter(s=>s.t>=now-GAME_CONFIG.calibration.neutralHoldMs-100);
        if(this.step!=='calibrate' || this.calStage!=='hold_still') {
          this.clearCalTimer();
          return;
        }
        const check=validateNeutralSamples(samples,this.hand);
        const fresh=samples.length>0 && now-samples.at(-1)!.t<350 &&
          samples.at(-1)!.t-samples[0]!.t>=GAME_CONFIG.calibration.neutralHoldMs*.8;
        if(!check.ok || !check.neutral || !fresh) {
          if(elapsed<6500) {
            if(label) label.textContent=fresh?'Keep still a little longer…':'Waiting for motion data…';
            if(fill) fill.style.width='0%';
            return;
          }
          this.clearCalTimer();
          this.calFeedbackOk = false;
          this.calFeedbackMsg = fresh ? 'Hold steady for two seconds and try again.' :
            'No steady sensor signal. Check motion access in your browser, or play by tapping.';
          this.calStage = 'choose_hand';
          this.haptics.play([80, 40, 80]);
          this.render();
          return;
        }
        this.clearCalTimer();
        this.calNeutral = check.neutral;
        if(!this.advancedGrip) {
          this.useGrip();
          return;
        }
        this.detector.setCalibration({
          ...createDefaultCalibration(this.hand),
          ...this.calNeutral,
        });
        this.calLeftSwings = [];
        this.calRightSwings = [];
        this.calUpSwings = [];
        this.calDownSwings = [];
        this.calFeedbackOk = true;
        this.calFeedbackMsg = 'Grip measured. Swing left twice.';
        this.calStage = 'cal_left';
        this.haptics.play([30, 40, 30]);
        this.render();
      }
    }, 60);
  }

  private handleDirectionalCalSwing(swing: SwingEvent): void {
    const aim = swing.aimX ?? swing.faceAngle;
    const lift = swing.lift;

    if (this.calStage === 'cal_left') {
      if (aim >= -GAME_CONFIG.calibration.minLeftRightSeparation/2) {
        this.calFeedbackOk = false;
        this.calFeedbackMsg = `Try again. Swing forward and a little more to your left.`;
        this.haptics.play([60, 40, 60]);
        this.render();
        return;
      }
      this.calLeftSwings.push(swing);
      this.calFeedbackOk = true;
      this.calFeedbackMsg = `✓ Left swing ${this.calLeftSwings.length} recorded`;
      this.haptics.play(30);
      if (this.calLeftSwings.length >= 2) this.calStage = 'cal_right';
      this.render();
      return;
    }

    if (this.calStage === 'cal_right') {
      if (aim <= GAME_CONFIG.calibration.minLeftRightSeparation/2) {
        this.calFeedbackOk = false;
        this.calFeedbackMsg = `Try again. Swing forward and a little more to your right.`;
        this.haptics.play([60, 40, 60]);
        this.render();
        return;
      }
      this.calRightSwings.push(swing);
      this.calFeedbackOk = true;
      this.calFeedbackMsg = `✓ Right swing ${this.calRightSwings.length} recorded`;
      this.haptics.play(30);
      if (this.calRightSwings.length >= 2) this.calStage = 'cal_up';
      this.render();
      return;
    }

    if (this.calStage === 'cal_up') {
      if (lift <= 0.08) {
        this.calFeedbackOk = false;
        this.calFeedbackMsg = `Try again with a gentle upward swing.`;
        this.haptics.play([60, 40, 60]);
        this.render();
        return;
      }
      this.calUpSwings.push(swing);
      this.calFeedbackOk = true;
      this.calFeedbackMsg = `✓ Upward swing recorded`;
      this.haptics.play(30);
      this.calStage = 'cal_down';
      this.render();
      return;
    }

    if (this.calStage === 'cal_down') {
      if (lift >= -0.06) {
        this.calFeedbackOk = false;
        this.calFeedbackMsg = `Try again with a gentle downward swing.`;
        this.haptics.play([60, 40, 60]);
        this.render();
        return;
      }
      this.calDownSwings.push(swing);
      const neutral = this.calNeutral ?? computeNeutralCalibration([], this.hand);
      const res = buildDirectionalCalibration({
        neutral,
        leftSwings: this.calLeftSwings,
        rightSwings: this.calRightSwings,
        upSwings: this.calUpSwings,
        downSwings: this.calDownSwings,
      });
      if (!res.ok || !res.calibration) {
        this.calFeedbackOk = false;
        this.calFeedbackMsg = res.reason ?? 'Calibration consistency check failed. Retry Left/Right swings.';
        this.calLeftSwings = [];
        this.calRightSwings = [];
        this.calUpSwings = [];
        this.calDownSwings = [];
        this.calStage = 'cal_left';
        this.haptics.play([80, 40, 80]);
        this.render();
        return;
      }
      this.detector.setCalibration(res.calibration);
      this.rememberCalibration(res.calibration);
      this.calibrated = true;
      this.calFeedbackOk = true;
      this.calFeedbackMsg = 'Directional calibration verified!';
      this.calStage = 'done';
      this.sendReady(true);
      this.render();
      window.setTimeout(() => {
        if (this.step === 'calibrate' && this.calStage === 'done') {
          this.step = 'ready';
          this.render();
        }
      }, 700);
    }
  }

  private clearCalTimer(): void {
    if (this.calTimer !== null) {
      window.clearInterval(this.calTimer);
      this.calTimer = null;
    }
  }

  private showFeedback(msg: FeedbackMessage, vibrate=true): void {
    if(msg.kind==='hit') {
      const readout=this.mainCardEl.querySelector<HTMLElement>('.stroke-readout');
      if(readout) {
        readout.textContent=this.lastContact=[msg.shot?.toUpperCase(),msg.power!==undefined?Math.round(msg.power*100)+'% power':'',msg.timing].filter(Boolean).join(' · ');
        readout.dataset.timing=this.lastTiming=msg.timing??'';
      }
    }
    const parts: string[] = [];
    if (msg.timing) parts.push(msg.timing);
    if (msg.shot) parts.push(msg.shot.toUpperCase());
    if (msg.kind === 'hit' && msg.power !== undefined) parts.push(Math.round(msg.power * 100) + '%');
    if(msg.kind==='hit' && this.lastContact) {
      parts.length=0;
      if(!msg.reason)parts.push(msg.superShot?'Super shot':msg.timing==='PERFECT'&&msg.shot!=='serve'?'Sweet spot':'In play');
    }
    if (msg.reason) parts.push(msg.reason);
    this.feedbackText = parts.length > 0 ? parts.join(' · ') : msg.kind.toUpperCase();
    this.feedbackClass = msg.kind;

    if(vibrate) this.haptics.feedback(msg);

    this.flashEl.className = `feedback-flash ${msg.kind}`;
    if (this.flashTimer !== null) window.clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => {
      this.flashEl.className = 'feedback-flash';
    }, 260);

    if (this.feedbackTimer !== null) window.clearTimeout(this.feedbackTimer);
    this.feedbackTimer = window.setTimeout(() => {
      this.feedbackClass = '';
      this.feedbackText = 'Follow the arrow on the court';
      const banner = this.mainCardEl.querySelector('#feedback-banner');
      if (banner) {
        banner.className = 'feedback-banner';
        banner.textContent = this.feedbackText;
      }
    }, 1500);

    const banner = this.mainCardEl.querySelector('#feedback-banner');
    if (banner) {
      banner.className = `feedback-banner ${this.feedbackClass}`;
      banner.textContent = this.feedbackText;
    }
  }

  private triggerFallbackSwing(stroke=touchStroke()): void {
    this.fallbackSeq += 1;
    const now = performance.now();
    const swing: SwingEvent = {
      seq: this.fallbackSeq,
      time: now,
      strikeTime: now,
      emitTime: now,
      ...stroke,
      faceYaw: 0,
      spinIntent: 0,
      aimConfidence: 1,
      shotHint: 'auto',
      source: 'touch',
    };
    this.debugView.recordSwingDetected(swing);
    if (this.joined) {
      this.sendGameMsg(swingEventToMessage(swing));
    }

  }

  private updateLiveMotionBar(): void {
    const now = performance.now();
    if (now - this.lastBarUpdateMs < 50) return; // cap DOM writes to ~20 Hz to prevent phone frame jank
    this.lastBarUpdateMs = now;
    if (this.liveAccelFillEl) {
      this.liveAccelFillEl.style.width = `${Math.min(100, (this.lastLiveAccel / 24) * 100)}%`;
    }
    if (this.liveRotFillEl) {
      this.liveRotFillEl.style.width = `${Math.min(100, (this.lastLiveRot / 420) * 100)}%`;
    }
  }

  private renderTopbar(): void {
    const status = this.transport.status;
    const p2pOpen = this.rtc.isOpen();
    const p2pState = this.rtc.getState();
    const rtt = p2pOpen ? this.rtc.getRttMs() : this.transport.rttMs;
    const jitter = p2pOpen ? this.rtc.getJitterMs() : this.transport.jitterMs;
    const p2pKind = this.rtc.getCandidateKind() || 'P2P';
    const playerBadge = this.playerNumber ? `P${this.playerNumber}` : 'Guest';
    const jitterSuffix = jitter >= 12 ? ` ±${jitter}` : '';

    let statusCls = 'err';
    let rttText: string = status;
    if (p2pOpen) {
      statusCls = rtt === 0 || rtt < 60 ? 'ok' : 'warn';
      rttText = rtt > 0 ? `${p2pKind} · ${rtt}ms${jitterSuffix}` : `${p2pKind} · Live`;
    } else if (status === 'connected') {
      statusCls = rtt > 0 && rtt < 70 ? 'ok' : 'warn';
      const suffix = p2pState === 'connecting' ? ' · P2P…' : '';
      rttText = rtt > 0 ? `WS · ${rtt}ms${jitterSuffix}${suffix}` : `WS · Live${suffix}`;
    } else if (status === 'reconnecting' || status === 'connecting') {
      statusCls = 'warn';
    }

    this.topbarEl.innerHTML = `
      <div class="brand"><span class="brand-dot"></span> PhonePadel</div>
      <div class="status-pills">
        <span class="pill">${playerBadge}${this.roomCode ? ` · ${this.roomCode}` : ''}</span>
        <span class="pill ${statusCls}">${rttText}</span>
      </div>
    `;
  }

  private render(): void {
    if(this.step!=='ready') this.toolsOpen=false;
    this.debugView.root.hidden=this.step!=='ready';
    if(this.debugView.root.parentElement!==this.appEl) this.appEl.append(this.debugView.root);
    this.mainCardEl.classList.remove('playing','remote','menu-view','learning');
    this.renderTopbar();
    if (this.activeMoveDir !== 0) {
      this.activeMovePointerId = null;
      this.sendMoveDir(0);
    }
    const restore=rememberCode(this.mainCardEl.querySelector<HTMLInputElement>('#room-input'));
    this.mainCardEl.innerHTML = '';

    switch (this.step) {
      case 'safety':
        this.renderSafety();
        break;
      case 'connect':
        this.renderConnect();
        restore(this.mainCardEl.querySelector<HTMLInputElement>('#room-input'));
        break;
      case 'motion':
        this.renderMotion();
        break;
      case 'calibrate':
        this.renderCalibrate();
        break;
      case 'ready':
        this.renderReady();
        break;
    }
    this.liveAccelFillEl = this.mainCardEl.querySelector('#live-accel-fill');
    this.liveRotFillEl = this.mainCardEl.querySelector('#live-rot-fill');
  }

  private renderSafety(): void {
    this.mainCardEl.innerHTML = `
      <h1>Your phone is the paddle</h1>
      <p class="muted">Watch the game on the big screen. Swing your phone gently to hit the ball.</p>
      <ul class="safety-list">
        <li><span class="safety-icon">✋</span><span>Hold your phone firmly — don't throw your serve.</span></li>
        <li><span class="safety-icon">🎗️</span><span>Use a wrist strap if you have one.</span></li>
        <li><span class="safety-icon">↔️</span><span>Clear arm's reach around you before swinging.</span></li>
      </ul>
      <button type="button" class="btn btn-primary" id="safety-ok">${this.roomCode?'Connect to '+this.roomCode:'Enter screen code'}</button>
    `;
    this.mainCardEl.querySelector('#safety-ok')?.addEventListener('click', () => {
      if (this.roomCode && this.transport.status === 'connected') {
        this.step = 'connect';
        this.sendJoin();
      } else {
        this.step = 'connect';
      }
      this.render();
    });
  }

  private renderConnect(): void {
    this.mainCardEl.innerHTML = `
      <h1>Connect to screen</h1>
      <p class="muted">Use the four letters under the QR code on your own screen.</p>
      <input class="room-input" id="room-input" maxlength="4" value="${this.roomCode}" placeholder="ABCD" autocomplete="off" autocapitalize="characters" />
      ${this.joinError ? `<div class="alert">${this.joinError}</div>` : ''}
      <button type="button" class="btn btn-primary" id="join-btn">Join Room</button>
    `;
    const input = this.mainCardEl.querySelector('#room-input') as HTMLInputElement;
    bindRoomCode(input,false,code=>{this.roomCode=code;});
    input.onkeydown=event=>{if(event.key==='Enter') this.sendJoin();};
    this.mainCardEl.querySelector('#join-btn')?.addEventListener('click', () => {
      this.roomCode = input.value.trim().toUpperCase();
      this.sendJoin();
    });
  }

  private renderMotion(): void {
    const showAlert = this.motionStatus === 'denied' || this.motionStatus === 'insecure' || this.motionStatus === 'unsupported';
    this.mainCardEl.innerHTML = `
      <div class="motion-welcome">
        <span>Room ${this.roomCode} · Player ${this.playerNumber}</span>
        ${paddleIcon}
        <h1>Play with your swing</h1>
        <p>Hold your phone firmly like a paddle. A gentle lift drops the ball short. A level swing drives it deep.</p>
      </div>
      ${showAlert ? `<div class="alert">${this.motionHelp}</div>` : ''}
      ${this.platform === 'android' ? `<div class="alert info">Android Chrome detected — keep the screen awake and hold steady during calibration.</div>` : ''}
      <button type="button" class="btn btn-primary" id="enable-motion">${this.calibrated?'Enable motion · Use saved calibration':'Enable Motion'}</button>
      <button type="button" class="btn btn-outline btn-sm" id="skip-motion">Use the touch pad instead</button>
    `;
    this.mainCardEl.querySelector('#enable-motion')?.addEventListener('click', () => {
      void this.enableMotionSensors();
    });
    this.mainCardEl.querySelector('#skip-motion')?.addEventListener('click', () => {
      this.touchOnly = true;
      this.step = 'ready';
      this.sendReady(true);
      this.render();
    });
  }

  private renderCalibrate(): void {
    const fbHtml = this.calFeedbackMsg
      ? `<div class="alert ${this.calFeedbackOk ? 'info' : ''}">${this.calFeedbackMsg}</div>`
      : '';

    if (this.calStage === 'choose_hand') {
      this.mainCardEl.innerHTML = `
        <h2>Set up your grip</h2>
        <p class="muted">Choose your playing hand. Face the court and hold your phone still for two seconds.</p>
        ${fbHtml}
        <div class="btn-row">
          <button type="button" class="btn ${this.hand === 'left' ? 'selected' : ''}" id="hand-left">Left Hand</button>
          <button type="button" class="btn ${this.hand === 'right' ? 'selected' : ''}" id="hand-right">Right Hand</button>
        </div>
        <button type="button" class="btn btn-primary" id="cal-next">Calibrate my grip · 2s</button>
        <button type="button" class="btn btn-outline btn-sm" id="cal-advanced">Fine-tune direction · 6 swings</button>
        <button type="button" class="btn btn-outline btn-sm" id="cal-skip">Use standard grip</button>
        <button type="button" class="btn btn-outline btn-sm" id="cal-touch">Use the touch pad instead</button>
      `;
      this.mainCardEl.querySelector('#hand-left')?.addEventListener('click', () => {
        this.hand = 'left';
        this.render();
      });
      this.mainCardEl.querySelector('#hand-right')?.addEventListener('click', () => {
        this.hand = 'right';
        this.render();
      });
      this.mainCardEl.querySelector('#cal-touch')?.addEventListener('click',()=>{
        this.touchOnly=true;
        this.step='ready';
        this.sendReady(true);
        this.render();
      });
      this.mainCardEl.querySelector('#cal-advanced')?.addEventListener('click',()=>{
        this.advancedGrip=true;
        this.startHoldStill();
      });
      this.mainCardEl.querySelector('#cal-next')?.addEventListener('click', () => {
        this.advancedGrip=false;
        this.startHoldStill();
      });
      this.mainCardEl.querySelector('#cal-skip')?.addEventListener('click', () => {
        this.useGrip();
      });
      return;
    }

    if (this.calStage === 'hold_still') {
      this.mainCardEl.innerHTML = `
        <h2>${this.advancedGrip?'Step 1/5 · ':''}Hold still</h2>
        <p class="muted">Face the screen and hold your phone still in your playing grip for 2 seconds.</p>
        <div class="hold-ring-wrap">
          <strong id="hold-label">Hold steady: 2.0s</strong>
          <div class="progress-bar"><div class="progress-fill" style="width:0%"></div></div>
        </div>
      `;
      return;
    }

    const stageMeta: Record<'cal_left' | 'cal_right' | 'cal_up' | 'cal_down', { title: string; cue: string; count: number; need: number }> = {
      cal_left: { title: 'Step 2/5 · Swing LEFT', cue: 'Swing forward toward the LEFT side of the court (2×).', count: this.calLeftSwings.length, need: 2 },
      cal_right: { title: 'Step 3/5 · Swing RIGHT', cue: 'Swing forward toward the RIGHT side of the court (2×).', count: this.calRightSwings.length, need: 2 },
      cal_up: { title: 'Step 4/5 · Swing UP', cue: 'Make one upward brushing swing (lob/topspin).', count: this.calUpSwings.length, need: 1 },
      cal_down: { title: 'Step 5/5 · Swing DOWN', cue: 'Make one downward chopping slice swing.', count: this.calDownSwings.length, need: 1 },
    };

    if (this.calStage in stageMeta) {
      const m = stageMeta[this.calStage as keyof typeof stageMeta];
      this.mainCardEl.innerHTML = `
        <h2>${m.title}</h2>
        <p class="muted">${m.cue}</p>
        ${fbHtml}
        <div class="hold-ring-wrap">
          <div class="score-num">${m.count} / ${m.need}</div>
          <div class="progress-bar"><div class="progress-fill" style="width:${(m.count / m.need) * 100}%"></div></div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-outline btn-sm" id="cal-retry">Restart Hold</button>
          <button type="button" class="btn btn-outline btn-sm" id="cal-skip">Use measured grip</button>
        </div>
      `;
      this.mainCardEl.querySelector('#cal-retry')?.addEventListener('click', () => {
        this.startHoldStill();
      });
      this.mainCardEl.querySelector('#cal-skip')?.addEventListener('click', () => {
        this.useGrip();
      });
      return;
    }

    this.mainCardEl.innerHTML = `
      <h2>Directional Calibration OK ✓</h2>
      <p class="muted">Left/Right/Up/Down verified for Player ${this.playerNumber ?? '?'} (${this.hand}-handed).</p>
    `;
  }

  private renderReady(): void {
    const st = this.gameState;
    const isHost = this.playerNumber === 1 || !this.playerNumber;
    const phase = st?.phase ?? 'lobby';
    const mode = st?.mode ?? 'match';
    const diff = st?.difficulty ?? 'medium';
    const p1 = st?.score.p1 ?? 0;
    const p2 = st?.score.p2 ?? 0;
    const serverLabel = st
      ? `${st.whoServes === 1 ? 'P1' : st.mode === 'online_1v1' ? 'P2' : 'AI'} serves (${st.serveSide.toUpperCase()})`
      : 'Waiting for match';

    const activeChar: CharacterId = st?.character ?? 'jake';
    const activeTargetScore = st?.targetScore ?? GAME_CONFIG.rules.pointsToWin;
    const activeRuleset: CourtRuleset = st?.ruleset ?? 'classic';
    const activeTheme: CourtTheme = st?.theme ?? 'sakura';
    const activeMovement: MovementMode = st?.movementMode ?? 'auto';
    const inPlay = phase === 'match' || phase === 'wall_rally';
    const showRocker = inPlay && activeMovement === 'assisted';
    if (!showRocker && this.activeMoveDir !== 0) {
      this.sendMoveDir(0);
    }
    this.lastReadyLayoutKey = this.computeReadyLayoutKey();

    const superCharge = st?.superCharge ?? 0;
    const superArmed = Boolean(st?.superArmed);
    const superReady = superCharge >= GAME_CONFIG.superShot.maxCharge;

    const lobby=phase==='lobby'||phase==='setup';
    const settings=st?.setup;
    const wins=settings?.mastery??0;
    const rank=mastery(wins);
    const canCelebrate=phase==='result' && !!st?.winner &&
      st.winner===(st.doubles?st.myTeam:st.guestScreen?2:1);
    const guest=!!st?.guestScreen;
    const duo=!!st?.doubles;
    const online=mode==='online_1v1';
    const opponent=GAME_CONFIG.characters.find(c=>c.id===st?.cpuCharacter)?.name??'AI';
    const hero=GAME_CONFIG.characters.find(c=>c.id===activeChar)!;
    const remote=(command:string,label:string,on=false,disabled=false)=>
      `<button type="button" class="btn btn-sm ${on?'selected':''}" data-remote="${command}" ${disabled?'disabled':''}>${label}</button>`;
    const format=`<div class="choice-title">Series</div><div class="pick-row">
      ${[1,3,5].map(n=>remote('best'+n,n===1?'Single':'Best of '+n,settings?.best===n)).join('')}</div>`;
    const difficulty=`<div class="choice-title">${duo?'Bot difficulty':'Difficulty'}</div><div class="pick-row">
      ${['easy','medium','hard'].map(level=>duo?remote(level,level,level===diff):
        `<button class="btn btn-sm ${level===diff?'selected':''}" id="diff-${level}">${level}</button>`).join('')}</div>`;
    const code=settings?.code??'';
    const invite=`<div class="phone-invite"><div><small>Invite code</small><strong>${code}</strong></div>
      <button class="btn btn-sm" id="share-game">Share invite</button></div>`;
    const join=`<form class="phone-join"><input required maxlength="${duo?6:4}" inputmode="${duo?'numeric':'text'}" autocapitalize="characters" autocomplete="off" aria-label="Friend’s match code" placeholder="${duo?'6-digit':'4-letter'} friend code"><button class="btn btn-sm">Join</button></form>`;
    const displayOptions=`<div class="display-options">
      ${remote('graphics','Graphics · '+(settings?.graphics==='2K'?'2K · 1440p':settings?.graphics??'Auto'))}
      ${remote('sound',settings?.sound?'Sound on':'Sound off')}
    </div>`;
    const modeTabs=guest?'':`<div class="game-tabs">
      ${[['match','Vs AI'],['online_1v1','1v1'],['wall_rally','Wall']].map(([value,label])=>
        `<button class="btn btn-sm ${mode===value?'selected':''}" id="mode-${value==='online_1v1'?'online':value==='match'?'match':'wall'}" ${settings?.busy&&value!=='online_1v1'?'disabled':''}>${label}</button>`).join('')}
      ${remote('duo','2v2 +',false,settings?.busy)}</div>`;
    const duoControls=duo&&!inPlay?`<section class="phone-menu">
      <div class="menu-heading"><h2>${st.king?'King of the Court':code?'Your team':'Play together'}</h2>${remote('leave',code?'Leave':'Back')}</div>
      ${settings?.status?`<p role="status">${settings.status}</p>`:''}
      ${!code?`${join}<div class="duo-picks">
        ${remote('friends','2v2 · Friends',false,settings?.busy)}${remote('bots','2 vs AI',false,settings?.busy)}
        ${remote('king','King of the Court',false,settings?.busy)}${remote('challenge','Co-op challenge',false,settings?.busy)}</div>
        <div class="choice-title">Play to</div><div class="pick-row">${[5,7,11].map(n=>remote('to'+n,String(n),n===activeTargetScore)).join('')}</div>
        ${difficulty}${format}`:`${invite}
        <p class="muted">${st.competition??'Team play'} · ${st.banner??'Waiting for players'}</p>
        <div class="duo-picks">${Array.from(settings?.seats??'').map((seat,i)=>remote('seat'+i,
          (st.king?['Court A','Next','Court B','Queue'][i]:(i<2?'A':'B')+(i%2+1))+' · '+(seat==='M'?'You':seat==='R'?'Ready':seat==='W'?'Waiting':'Take seat'),seat==='M',seat!=='-'||!lobby)).join('')}</div>
        ${phase==='paused'?'':settings?.host?remote('start',settings.full?phase==='result'?'Play next':'Start game':'Waiting for players',true,!settings.full):
          remote('ready',settings?.ready?'Cancel ready':'Ready',true)}`}
      ${movementPicker(activeMovement,'phone')}
      </section>`:'';
    const hostControls=!duo && isHost && lobby ? `<section class="phone-menu">
      <div class="menu-heading"><h2>${guest?'Online 1v1':'Match setup'}</h2><span>${this.touchOnly?'Touch':'Motion'} · ${activeMovement}</span></div>
      ${modeTabs}
      ${settings?.store?`<nav class="mobile-library" aria-label="Player menu"><button data-social>Friends</button><button data-profile>Profile</button><button data-shop="Courts">Shop <b>${settings.coins??0}</b></button><button data-shop="Locker">Locker</button></nav>`:''}
      <button id="change-player" class="player-pick" aria-expanded="${this.showMatchOptions}">
        <img class="venue-bg" src="${imageUrl('/courts/'+activeTheme+'.webp')}" alt="">
        <img class="pick-face" crossorigin="anonymous" src="${imageUrl('/portraits/'+activeChar+'.webp')}" alt="">
        <span><small>${GAME_CONFIG.themes[activeTheme].label}</small><strong>${hero.name}</strong><small>${hero.styleTag}</small></span>
        <b>Change ›</b>
      </button>
      ${mode==='match'?difficulty:online?guest?`<div class="menu-heading"><strong>Room ${code}</strong><button class="btn btn-sm" id="quit-btn">Leave</button></div>`:
        `${invite}${settings?.busy?'<small>Friend connected</small>':join}${format}`:
        '<p class="muted">Solo practice · Keep the ball in play against the wall.</p>'}
      ${settings?.status?`<small role="status">${settings.status}</small>`:''}
      <details class="match-options" ${this.showMatchOptions?'open':''}>
        <summary>Match settings <span>${mode==='wall_rally'?'Practice':(activeRuleset==='classic'?'Classic':'Glass')+' · To '+activeTargetScore}</span></summary>
        <div class="menu-settings">
        ${unlockHint(st?.xp??0)}
        <div class="portrait-grid">${GAME_CONFIG.characters.map(c=>{
          const left=unlockXP[c.id]-(st?.xp??0);
          return `<button data-char="${c.id}" class="btn ${activeChar===c.id?'selected':''}" ${left>0?'disabled':''}>
            <img loading="lazy" crossorigin="anonymous" src="${imageUrl('/portraits/'+c.id+'.webp')}" alt="">${c.name}<small>Energy ${capacity[c.id]}</small>${left>0?`<small>${left} XP left</small>`:''}</button>`;
        }).join('')}</div>
        <small>${passives[activeChar]}</small>
        ${settings?.mastery!==undefined?`<div class="mastery-progress"><strong>${hero.name} · ${rank.title}</strong>
          <span>${wins} wins</span><progress max="10" value="${Math.min(10,wins)}"></progress>
          <small>${rank.next} · Victory gear</small></div>`:''}
        ${mode==='match'?remote('cycle','Opponent · '+opponent+' ↻'):''}
        <div class="choice-title">Movement</div>${movementPicker(activeMovement,'phone')}
        ${guest?'':`<div class="choice-title">Arena</div>
        <small>${st?.setup?.coins===undefined?'Sign in on the game screen to unlock courts.':st.setup.coins+' Court Coins · Unlock in Shop above.'}</small>
        <div class="portrait-grid arenas">
        ${(Object.keys(GAME_CONFIG.themes) as CourtTheme[]).map(th=>{
          const locked=!courtAvailable(th,st?.setup?.courts);
          return `<button ${locked?'disabled':''} class="btn ${activeTheme===th?'selected':''}" data-theme="${th}"><img loading="lazy" crossorigin="anonymous" src="${imageUrl('/courts/'+th+'.webp')}" alt="">${GAME_CONFIG.themes[th].label}${locked?`<small class="court-cost">🔒 ${courtPrices[th as keyof typeof courtPrices]} coins</small>`:''}</button>`;
        }).join('')}</div>
        ${mode==='wall_rally'?'':`<div class="pick-row"><button class="btn ${activeRuleset==='classic'?'selected':''}" id="rule-classic">Classic</button><button class="btn ${activeRuleset==='padel_walls'?'selected':''}" id="rule-glass">Glass walls</button></div>
          <div class="choice-title">Play to · Win by two</div><div class="pick-row">${GAME_CONFIG.rules.targetScoreOptions.map(n=>`<button class="btn ${n===activeTargetScore?'selected':''}" data-score="${n}">${n}</button>`).join('')}</div>`}`}
        ${displayOptions}
        </div></details>
      <div class="launch"><button class="btn btn-primary" id="start-btn" ${!st || (online&&!guest&&!st.rivalReady)?'disabled':''}>
       ${mode==='wall_rally'?'Start practice':!online?'Start match':guest?st?.myReady?'Cancel ready':'Mark ready':st?.rivalReady?'Start 1v1':'Waiting for friend'}</button></div>
      ${online?'':`<div class="pick-row practice-links"><button class="btn btn-outline" id="tut-start-btn">Learn shots →</button><button class="btn btn-outline" id="lab-start-btn">Shot lab</button></div>`}
      </section>`:'';
    const labControls =
      phase === 'test_lab'
        ? `
          <div class="tut-phone-card">
            <strong>🧪 Sensor Test Lab</strong>
            <p>Swing freely toward Left, Center, or Right — or feed a test ball.</p>
            <div class="btn-row">
              <button type="button" class="btn btn-primary btn-sm" id="lab-feed-btn">Feed Test Ball</button>
              <button type="button" class="btn btn-outline btn-sm" id="quit-btn">Exit Lab</button>
            </div>
          </div>
        `
        : '';

    const motion = this.motionStatus === 'active' && !this.touchOnly;
    const tutorialControls =
      phase === 'tutorial' && st?.tutorial
        ? `
          <div class="tut-phone-card">
            ${lessonCard(st.tutorial.index,motion,st.tutorial.completed)}
            <div class="btn-row-3">
              <button type="button" class="btn btn-outline btn-sm" id="tut-prev-btn">← Prev</button>
              <button type="button" class="btn ${st.tutorial.practicing ? 'btn-sun' : 'btn-primary'} btn-sm" id="tut-try-btn">${st.tutorial.practicing ? 'Demo' : 'Try it'}</button>
              <button type="button" class="btn btn-outline btn-sm" id="tut-next-btn">${st.tutorial.index===st.tutorial.total-1?"Play":"Next →"}</button>
            </div>
            <button type="button" class="btn btn-outline btn-sm" id="quit-btn">Exit Tutorial</button>
          </div>
        `
        : '';

    const motionLabel=this.touchOnly?'Use motion':'Recalibrate';
    const pauseControls =
      phase === 'paused' && st?.doubles ? '<button class="btn btn-primary" id="resume-btn">Resume</button>' : phase === 'paused'
        ? `
          ${
            isHost
              ? `<div class="score-label">Movement Mode</div>
                 ${movementPicker(activeMovement,'phone')}`
              : ''
          }
          <div class="btn-row">
            <button type="button" class="btn btn-primary" id="resume-btn">Resume</button>
            <button type="button" class="btn btn-outline" id="recal-btn">${motionLabel}</button>
          </div>
          <div class="btn-row">
            ${mode==='online_1v1'?'':'<button type="button" class="btn btn-sun btn-sm" id="restart-btn">Restart</button>'}
            <button type="button" class="btn btn-danger btn-sm" id="quit-btn">Exit match</button>
          </div>
        `
        : '';

    const resultControls =
      phase === 'result' && !st?.doubles && isHost
        ? `
          <div class="btn-row">
            <button type="button" class="btn btn-primary" id="rematch-btn" ${st?.myReady?'disabled':''}>${st?.myReady?'Waiting for rival':st?.rivalReady?'Accept & play':'Rematch'}</button>
            <button type="button" class="btn btn-outline" id="quit-btn">Lobby</button>
          </div>
        `
        : '';

    const inPlayControls =
      inPlay
        ? `
          <div class="btn-row">
            <button type="button" class="btn btn-outline btn-sm" id="pause-btn">Pause</button>
            <button type="button" class="btn btn-danger btn-sm" id="quit-btn">Exit</button>
            <button type="button" class="btn btn-outline btn-sm" id="recal-btn">${motionLabel}</button>
          </div>
        `
        : `
          <button type="button" class="btn btn-outline btn-sm" id="recal-btn">${motionLabel}</button>
        `;

    const actionArea = showRocker
      ? `
        <div class="rocker-pad" id="rocker-pad">
          <button type="button" class="rocker-zone ${this.activeMoveDir === -1 ? 'active' : ''}" id="move-fwd">
            <span class="rocker-arrow">▲</span>
            <span class="rocker-title">FORWARD · RUSH NET</span>
            <span class="rocker-sub">Hold top half · Left/Right is automatic</span>
          </button>
          ${motion ? `<div class="rocker-center-swing" style="text-align:center"><span class="live-paddle">${paddleIcon}</span>SWING YOUR PHONE</div>` :
            '<button type="button" class="rocker-center-swing" id="tap-swing">TAP OR SWIPE</button>'}
          <button type="button" class="rocker-zone ${this.activeMoveDir === 1 ? 'active' : ''}" id="move-back">
            <span class="rocker-arrow">▼</span>
            <span class="rocker-title">BACK · DEFEND</span>
            <span class="rocker-sub">Hold bottom half to retreat deep</span>
          </button>
        </div>
      `
      : `
        <button type="button" class="swing-pad" ${motion ? 'disabled' : 'id="tap-swing"'}>
          ${motion?`<span class="live-paddle">${paddleIcon}</span>`:paddleIcon}
          <span>${motion ? 'Swing to hit' : 'Tap or swipe'}</span>
          <span class="sub">${motion ? 'Eyes on the court. Swing as the ball arrives.' : 'Tap to drive · Swipe up or down for lift or slice'}</span>
          ${motion?'':'<span class="aim-guide">← Release where you want to aim →</span>'}
        </button>
      `;

    this.mainCardEl.classList.add(inPlay ? 'playing' : 'remote');
    const grip=motion ? this.hand : this.touchHand ?? this.hand;
    this.mainCardEl.dataset.hand=grip;
    const fuel=Math.round(st?.energyPct ?? 100);
    this.mainCardEl.innerHTML = `
      <div class="score-strip">
        <div>
          <div class="score-label" id="score-l1">${phase === 'wall_rally' ? 'Rally' : st?.king ? 'Court A' : st?.doubles ? 'Team A' : st?.mode === 'online_1v1' ? 'P1' : 'You (P1)'}</div>
          <div class="score-num" id="score-p1">${phase === 'wall_rally' ? (st?.rallyCount ?? 0) : p1}</div>
        </div>
        <div>
          <div class="score-label" id="score-phase">${phase.replace('_', ' ')}</div>
          <div id="score-server" style="font-size:0.78rem;color:#ffd34e;font-weight:700;margin-top:4px">${phase === 'wall_rally' ? 'Practice wall' : st?.doubles ? 'Doubles' : serverLabel}</div>
        </div>
        <div>
          <div class="score-label" id="score-l2">${phase === 'wall_rally' ? 'Best' : st?.king ? 'Court B' : st?.doubles ? 'Team B' : st?.mode === 'online_1v1' ? 'P2' : 'AI'}</div>
          <div class="score-num" id="score-p2">${phase === 'wall_rally' ? (st?.bestWallRally ?? 0) : p2}</div>
        </div>
      </div>

      ${phase==='match'?'<div class="phone-rally"></div>':''}
      <div id="feedback-banner" class="feedback-banner ${this.feedbackClass}">${this.feedbackText}</div>

      ${
        phase === 'match' && !st?.doubles
          ? `<button type="button" class="btn ${superArmed ? 'btn-sun' : superReady ? 'btn-primary' : 'btn-outline'} btn-sm" id="arm-super-btn" style="--charge:${superCharge}%" ${superReady ? '' : 'disabled'}>
              ${superArmed ? 'Super ready · Hit now' : superReady ? 'Tap to arm super shot' : `Super · ${superCharge}%`}
            </button>`
          : ''
      }

      ${inPlay && phase==='match' ? `<div class="paddle-status">
        <img crossorigin="anonymous" src="${imageUrl(`/portraits/${activeChar}.webp`)}" alt="">
        <span>${motion?'Motion':'Touch'} · <span id="grip-name">${grip}</span></span>
        <span class="fuel-title">Energy</span><meter aria-label="Energy" min="0" max="100" low="28" high="55" optimum="100" value="${fuel}"></meter>
        <strong id="fuel-label">${fuel}%</strong>
      </div>`:''}
      ${inPlay || phase==='test_lab' || (phase==='tutorial' && st?.tutorial?.practicing && !motion) ? actionArea : ''}
      ${inPlay?`<div class="stroke-info">
        <span class="stroke-readout" aria-live="polite">Last shot · —</span>
        ${motion?'<span class="grip-cue" hidden>Grip shifted · Return to your starting angle</span>':''}
      </div>`:''}
      <dialog class="paddle-settings">
      <button class="btn btn-primary" id="close-tools">Done</button>
      ${this.motionStatus === 'active' ? `<button type="button" id="switch-input" class="btn btn-outline btn-sm">${motion ? 'Use touch controls' : 'Use phone motion'}</button>` : ''}
      ${!motion ? `<button class="btn btn-outline btn-sm" id="mirror-pad">Switch to ${grip==='right'?'left':'right'}-hand layout</button>` : ''}
      <details class="stroke-guide"><summary>Learn shots</summary>
        <div class="guide-page" aria-live="polite"></div>
        <div class="btn-row"><button class="btn btn-sm guide-prev">Previous</button><button class="btn btn-sm guide-next">Next</button></div>
      </details>
      ${!inPlay ? ruleButton : ''}
      <fieldset class="response-picker"><legend>Motion response</legend>
        ${(['relaxed','balanced','competitive'] as const).map(mode=>
          `<button class="btn btn-sm ${this.responseMode===mode?'selected':''}" data-response="${mode}" aria-pressed="${this.responseMode===mode}">${mode}</button>`).join('')}
        <p>${this.responseMode==='relaxed'?'Lighter swings get extra power. Longer recovery helps prevent repeat shots.':
          this.responseMode==='competitive'?'Fast confirmation and quicker volleys. No power assistance.':
          'Adapts to your usual swing strength and filters follow-through.'}</p>
      </fieldset>
      ${this.haptics.panel()}
      <details class="motion-options" ${this.showMotionOptions ? 'open' : ''}>
        <summary>Sensor settings</summary>
      <div class="live-meter-box">
        <div class="live-meter-row">
          <span>Accel</span>
          <div class="progress-bar thin"><div class="progress-fill" id="live-accel-fill" style="width:0%"></div></div>
          <span>Rot</span>
          <div class="progress-bar thin"><div class="progress-fill sun-fill" id="live-rot-fill" style="width:0%"></div></div>
        </div>
        <div class="muted" id="last-swing-summary" style="font-size:0.78rem;text-align:center">${this.lastSwingSummary}</div>
        ${this.motionStatus === 'active' && performance.now() - this.lastMotionEventAt > 3000 ? `<div class="muted" style="color:#ffd34e;font-size:0.76rem;text-align:center">No motion events yet — keep screen unlocked and hold steady.</div>` : ''}
      </div>


      <div class="score-label" style="margin-bottom:-6px">Swing Sensitivity</div>
      <div class="btn-row-3">
        ${(['light', 'normal', 'firm'] as SensitivityPreset[])
          .map(
            (lvl) =>
              `<button type="button" class="btn btn-sm ${this.sensitivity === lvl ? 'selected' : ''}" data-sens="${lvl}">${lvl.toUpperCase()}</button>`,
          )
          .join('')}
      </div>

      </details>
      </dialog>

      ${hostControls}${duoControls}
      ${labControls}
      ${tutorialControls}
      ${pauseControls}${phase==='paused'?displayOptions:''}
      ${canCelebrate?`<div class="victory-action">${remote('celebrate','Celebrate · '+rank.celebration)}</div>`:''}
      ${resultControls}
      ${phase==='result'&&isHost?`<details class="phone-review"><summary>Analysis on TV</summary>
        <div class="pick-row">${remote('reviewall','All')}${remote('reviewserve','Serves')}${remote('reviewreturn','Returns')}</div>
        ${duo?remote('reviewnext','Next player or team'):''}</details>`:''}
      <div class="paddle-tools"><button type="button" class="btn btn-outline btn-sm" id="open-tools">${inPlay?'Settings':'Paddle settings'}</button>${inPlayControls}</div>
    `;

    this.mainCardEl.querySelector('[data-social]')?.addEventListener('click',()=>void this.openAccount(true));
    this.mainCardEl.querySelector('[data-profile]')?.addEventListener('click',()=>void this.openAccount(false));
    const review=this.mainCardEl.querySelector<HTMLDetailsElement>('.phone-review');
    if(review)review.ontoggle=()=>this.sendGameMsg({type:'menu_action',action:'remote',command:review.open?'reviewopen':'reviewclose'});
    this.mainCardEl.querySelectorAll<HTMLButtonElement>('[data-shop]').forEach(b=>b.onclick=()=>{
      if(this.gameState)this.shop.open(this.gameState,b.dataset.shop==='Locker'?'Locker':'Courts',
        command=>this.sendGameMsg({type:'menu_action',action:'remote',command}),
        theme=>this.sendMenuAction('set_theme',{theme}));
    });
    this.mainCardEl.classList.toggle('menu-view',lobby);
    this.mainCardEl.classList.toggle('learning',phase==='tutorial');
    this.mainCardEl.querySelectorAll<HTMLButtonElement>('[data-remote]').forEach(btn=>btn.onclick=()=>{
      const send = () => this.sendGameMsg({type:'menu_action',action:'remote',command:btn.dataset.remote!});
      if (btn.dataset.remote==='leave') requestExit(phase,send);
      else send();
    });
    const form=this.mainCardEl.querySelector<HTMLFormElement>('.phone-join');
    if(form)form.onsubmit=e=>{
      e.preventDefault();
      const input=form.querySelector('input')!;
      const value=input.value.trim().toUpperCase();
      if(!(duo?/^[0-9]{6}$/:/^[A-Z]{4}$/).test(value)||value===this.roomCode){
        input.setCustomValidity('Enter a friend’s '+(duo?'six-digit':'four-letter')+' code.');
        input.reportValidity();
        input.oninput=()=>input.setCustomValidity('');
        return;
      }
      this.sendGameMsg({type:'menu_action',action:'remote',command:'join'+value});
    };
    this.mainCardEl.querySelector('#share-game')?.addEventListener('click',async event=>{
      const btn=event.currentTarget as HTMLButtonElement;
      const url=location.origin+'/?'+(duo?'doubles':'join')+'='+code;
      try{
        if(navigator.share)await navigator.share({title:'PhonePadel',url});
        else {await navigator.clipboard.writeText(url);btn.textContent='Copied';}
      }catch(error){if((error as Error).name!=='AbortError')btn.textContent='Share code '+code;}
    });
    this.mainCardEl.querySelector('#change-player')?.addEventListener('click',()=>{
      const panel=this.mainCardEl.querySelector<HTMLDetailsElement>('.match-options')!;
      panel.open=true;
      panel.scrollIntoView({block:'start'});
    });
    this.updateRallyDisplay();
    this.haptics.bind(this.mainCardEl);
    const motionOptions=this.mainCardEl.querySelector<HTMLDetailsElement>('.motion-options:not(.haptic-settings)');
    const matchOptions=this.mainCardEl.querySelector<HTMLDetailsElement>('.match-options');
    motionOptions?.addEventListener('toggle',()=>{this.showMotionOptions=motionOptions.open;});
    matchOptions?.addEventListener('toggle',()=>{this.showMatchOptions=matchOptions.open;});
    const bindHoldZone = (selector: string, dir: MoveDir) => {
      const el = this.mainCardEl.querySelector(selector) as HTMLElement | null;
      if (!el) return;
      el.addEventListener('contextmenu', (ev) => ev.preventDefault());
      el.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        if (ev.button !== 0 || this.activeMovePointerId !== null) return;
        this.activeMovePointerId = ev.pointerId;
        try {
          el.setPointerCapture(ev.pointerId);
        } catch {
          // ignore if capture unsupported
        }
        this.sendMoveDir(dir);
      });
      const release = (ev: PointerEvent) => {
        if (this.activeMovePointerId === ev.pointerId) {
          this.activeMovePointerId = null;
          this.sendMoveDir(0);
        }
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      el.addEventListener('lostpointercapture', release);
    };
    bindHoldZone('#move-fwd', -1);
    bindHoldZone('#move-back', 1);

    this.mainCardEl.querySelectorAll<HTMLElement>('[data-response]').forEach(btn=>{
      btn.addEventListener('click',()=>{
        const mode=btn.dataset.response;
        if(mode!=='balanced' && mode!=='competitive' && mode!=='relaxed') return;
        this.responseMode=mode;
        this.detector.setResponseMode(mode);
        try { localStorage.setItem('phonepadel.response',mode); } catch { /* Session only. */ }
        this.render();
      });
    });
    this.mainCardEl.querySelectorAll('[data-sens]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lvl = (btn as HTMLElement).dataset.sens as SensitivityPreset | undefined;
        if (!lvl || !(lvl in SENSITIVITY_MULT)) return;
        this.sensitivity = lvl;
        try { localStorage.setItem(STORAGE_SENS_KEY, lvl); } catch { /* session only */ }
        this.detector.setSensitivityMultiplier(SENSITIVITY_MULT[lvl]);
        this.haptics.play(12);
        this.render();
      });
    });

    this.mainCardEl.querySelector('#switch-input')?.addEventListener('click', () => {
      this.toolsOpen=false;
      this.touchOnly = !this.touchOnly;
      this.detector.reset();
      this.render();
    });
    const drawer=this.mainCardEl.querySelector<HTMLDialogElement>('.paddle-settings')!;
    drawer.append(this.debugView.root);
    drawer.querySelector<HTMLButtonElement>('#mirror-pad')?.addEventListener('click',()=>{
      this.toolsOpen=false;
      this.touchHand=grip==='left'?'right':'left';
      this.render();
    });
    drawer.addEventListener('close',()=>{
      if(drawer.isConnected) this.toolsOpen=false;
    });
    if(this.toolsOpen) drawer.showModal();
    this.mainCardEl.querySelector('#open-tools')?.addEventListener('click',()=>{
      this.toolsOpen=true;
      drawer.showModal();
    });
    drawer.querySelector('#close-tools')?.addEventListener('click',()=>drawer.close());
    const tap = this.mainCardEl.querySelector<HTMLButtonElement>('#tap-swing');
    if(tap) bindStrokePad(tap,stroke=>this.triggerFallbackSwing(stroke));
    const readout=this.mainCardEl.querySelector<HTMLElement>('.stroke-readout');
    if(readout && this.lastContact){
      readout.textContent=this.lastContact;
      readout.dataset.timing=this.lastTiming;
    }
    this.paddleView.bind(this.mainCardEl);
    bindGuide(drawer.querySelector('.stroke-guide')!,motion);
    this.mainCardEl.querySelector('#move-auto')?.addEventListener('click', () =>
      this.sendMenuAction('set_movement', { movementMode: 'auto' }),
    );
    this.mainCardEl.querySelector('#move-assisted')?.addEventListener('click', () =>
      this.sendMenuAction('set_movement', { movementMode: 'assisted' }),
    );
    this.mainCardEl.querySelectorAll('[data-char]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const charId = (btn as HTMLElement).dataset.char as CharacterId | undefined;
        if (charId) this.sendMenuAction('set_character', { character: charId });
      });
    });
    this.mainCardEl.querySelectorAll('[data-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const th = (btn as HTMLElement).dataset.theme as CourtTheme | undefined;
        if (th) this.sendMenuAction('set_theme', { theme: th });
      });
    });
    this.mainCardEl.querySelector('#rule-classic')?.addEventListener('click', () =>
      this.sendMenuAction('set_ruleset', { ruleset: 'classic' }),
    );
    this.mainCardEl.querySelector('#rule-glass')?.addEventListener('click', () =>
      this.sendMenuAction('set_ruleset', { ruleset: 'padel_walls' }),
    );
    this.mainCardEl.querySelector('#arm-super-btn')?.addEventListener('click', () => {
      this.haptics.play([30, 30, 50]);
      this.sendMenuAction('arm_super');
    });
    this.mainCardEl.querySelectorAll('[data-score]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pts = Number((btn as HTMLElement).dataset.score);
        if (Number.isFinite(pts) && pts > 0) this.sendMenuAction('set_target_score', { targetScore: pts });
      });
    });
    this.mainCardEl.querySelector('#mode-match')?.addEventListener('click', () =>
      this.sendMenuAction('set_mode', { mode: 'match' }),
    );
    this.mainCardEl.querySelector('#mode-online')?.addEventListener('click', () =>
      this.sendMenuAction('set_mode', { mode: 'online_1v1' }),
    );
    this.mainCardEl.querySelector('#mode-wall')?.addEventListener('click', () =>
      this.sendMenuAction('set_mode', { mode: 'wall_rally' }),
    );
    this.mainCardEl.querySelector('#diff-easy')?.addEventListener('click', () =>
      this.sendMenuAction('set_difficulty', { difficulty: 'easy' }),
    );
    this.mainCardEl.querySelector('#diff-medium')?.addEventListener('click', () =>
      this.sendMenuAction('set_difficulty', { difficulty: 'medium' }),
    );
    this.mainCardEl.querySelector('#diff-hard')?.addEventListener('click', () =>
      this.sendMenuAction('set_difficulty', { difficulty: 'hard' }),
    );
    this.mainCardEl.querySelector('#start-btn')?.addEventListener('click', () =>
      this.sendMenuAction('start'),
    );
    this.mainCardEl.querySelector('#tut-start-btn')?.addEventListener('click', () =>
      this.sendMenuAction('tutorial_start'),
    );
    this.mainCardEl.querySelector('#lab-start-btn')?.addEventListener('click', () =>
      this.sendMenuAction('test_lab_start'),
    );
    this.mainCardEl.querySelector('#lab-feed-btn')?.addEventListener('click', () =>
      this.sendMenuAction('test_lab_feed'),
    );
    this.mainCardEl.querySelector('#tut-prev-btn')?.addEventListener('click', () =>
      this.sendMenuAction('tutorial_prev'),
    );
    this.mainCardEl.querySelector('#tut-next-btn')?.addEventListener('click', () =>
      this.sendMenuAction('tutorial_next'),
    );
    this.mainCardEl.querySelector('#tut-try-btn')?.addEventListener('click', () =>
      this.sendMenuAction('tutorial_try'),
    );
    this.mainCardEl.querySelector('#pause-btn')?.addEventListener('click', () =>
      this.sendMenuAction('pause'),
    );
    this.mainCardEl.querySelector('#resume-btn')?.addEventListener('click', () =>
      this.sendMenuAction('resume'),
    );
    this.mainCardEl.querySelector('#restart-btn')?.addEventListener('click', () =>
      this.sendMenuAction('restart'),
    );
    this.mainCardEl.querySelector('#quit-btn')?.addEventListener('click', () =>
      requestExit(phase,()=>this.sendMenuAction('quit')),
    );
    this.mainCardEl.querySelector('#rematch-btn')?.addEventListener('click', () =>
      this.sendMenuAction('rematch'),
    );
    this.mainCardEl.querySelector('#recal-btn')?.addEventListener('click', () => {
      if(this.gameState?.phase==='match'||this.gameState?.phase==='wall_rally') this.sendMenuAction('pause');
      const restore=this.touchOnly && this.calibrated;
      this.touchOnly=false;
      if (this.motionStatus === 'active' && restore) {
        this.detector.beginMotionSession();
        this.render();
      } else if (this.motionStatus === 'active') {
        this.startCalibrationFlow();
      } else {
        this.step = 'motion';
        this.render();
      }
    });
  }
}

new ControllerApp();
window.dispatchEvent(new Event('pp-ready'));
