import { Footwork } from '../shared/footwork.js';
import { imageUrl } from '../media.js';
import { configureTurn } from '../shared/turn.client.js';
import { bindRoomCode, rememberCode } from '../ui/roomCode.js';
import { movementPicker } from '../ui/movement.js';
import { remainingIntro, introDurationMs } from '../shared/gameIntro.js';
import { hideLineup, showLineup } from './lineup.js';
import { MatchAnalysis, showAnalysis } from './matchAnalysis.js';
import { Stamina, capacity, passives } from '../shared/stamina.js';
import { EnergyDisplay, energyBar } from '../ui/energy.js';
import { previousCpu, previousRival } from './profile.js';
import type { Encounter } from './commentary.js';
import { OpponentRead } from './opponent.js';
import { AvatarTrack, PacketTiming, SnapshotClock, ballAtFrame } from './playback.js';
import { defaultGear } from '../shared/progression.js';
import { formatOf, seriesWon, type Format } from '../shared/doubles.js';
import '../ui/matchDisplay.css';
import { rallyStatus, unlockHint } from '../ui/matchDisplay.js';
import { closeRulebook, ruleButton, openRulebook } from '../ui/rulebook.js';
import { DoublesClient } from './doublesClient.js';
import { accountLabel, customize, equipped, friendsLabel, watchFriends, showRivals, boot, MatchRecord, showProfile, xp } from './profile.js';
import { level, unlockXP } from '../shared/progression.js';
import { MatchCommentary } from './commentary.js';
import { powerDrive, shotPresets } from '../shared/shotPresets.js';
import './style.css';
import QRCode from 'qrcode';
import { computeCpuReturn, computeCpuServe } from '../shared/ai.js';
import { GAME_CONFIG } from '../shared/config.js';
import {
  BallFrameSampler,
  createBallState,
  predictCrossingAtZ,
  predictFirstLanding,
  sampleTrajectoryArc,
  solveBallisticVelocity,
  stepBallPhysics,
  type BallState,
} from '../shared/physics.js';
import {
  awardFault,
  VolleyMomentum,
  awardGlassFault,
  awardNetFault,
  checkHitLegality,
  checkServeAttempt,
  checkServeLanding,
  createRulesState,
  describePointOutcome,
  getServeSide,
  getServeSpot,
  isInBounds,
  processGroundBounce,
  recordLegalHit,
  recordServe,
  type PointBannerTone,
  type PointOutcome,
  type RulesState,
} from '../shared/rules.js';
import { evaluateTiming, planShot, planWallShot } from '../shared/shotPlanner.js';
import { ScreenPeerLink } from '../shared/peerLink.js';
import type {
  FeedbackMessage,
  HostBallEventMessage,
  HostStateMessage,
  PeerDataMessage,
  ServerToClientMessage,
  StateMessage,
} from '../shared/protocol.js';
import { ScreenRtcHub } from '../shared/rtcPeer.js';
import { WebSocketTransport } from '../shared/wsTransport.js';
import { TUTORIAL_LESSONS, type TutorialLessonSpec } from '../shared/tutorials.js';
import type {
  CharacterId,
  ConnectedPlayerInfo,
  CourtRuleset,
  CourtSide,
  CourtTheme,
  Difficulty,
  GameMode,
  GamePhase,
  Handedness,
  MatchStats,
  MotionSample,
  MoveDir,
  MovementMode,
  OnlinePeerStats,
  PlayerSlot,
  ShotHint,
  ShotType,
  SwingDiagnosticSummary,
  SwingEvent,
  TimingLabel,
  TutorialSyncInfo,
  Vec3,
} from '../shared/types.js';
import { GameAudio } from './audio.js';
import { CourtScene, SHOT_COLORS, type TimingRingState } from './courtScene.js';
import { renderPhoneMotionSvg } from './tutorialGraphic.js';

interface ServerInfo {
  turnEnabled?:boolean;
  origin: string;
  publicUrl: string | null;
  isHttps: boolean;
  lanUrls: string[];
}

export class PhonePadelScreenApp {
  private readonly record = new MatchRecord();
  private screenToken = '';
  private readonly audio = new GameAudio();
  private readonly transport = new WebSocketTransport();
  private readonly peerTransport = new WebSocketTransport();
  private peerLink: ScreenPeerLink | null = null;
  private readonly rtcHub: ScreenRtcHub;
  private lastLinkBadge = '';
  private lastPeerBadge = '';
  private doubles?: DoublesClient;
  private readonly courtScene: CourtScene;
  private readonly hudRoot: HTMLElement;
  private readonly overlayRoot: HTMLElement;

  private phase: GamePhase = 'lobby';
  private phaseBeforePause: GamePhase = 'match';
  private mode: GameMode = 'match';
  private difficulty: Difficulty = 'medium';
  private ruleset: CourtRuleset = 'classic';
  private theme: CourtTheme = 'sakura';
  private movementMode: MovementMode = 'auto';
  private p2MovementMode: MovementMode = 'auto';
  private phoneMoveDir: MoveDir = 0;
  private p2MoveDir: MoveDir = 0;
  private assistedTargetZ: number = GAME_CONFIG.hitting.playerContactZ;
  private p2AssistedTargetZ: number = -GAME_CONFIG.hitting.playerContactZ;
  private lastStanceLabel = '';
  private playerCharacter: CharacterId = 'jake';
  private cpuCharacter: CharacterId = 'maya';
  private p1Hand: Handedness = 'right';
  private p2Hand: Handedness = 'right';
  private p1Ready = false;
  private standardTarget: number = GAME_CONFIG.rules.pointsToWin;
  private guestTarget: number = GAME_CONFIG.rules.pointsToWin;
  private mediumTarget = 5;
  private bestOf:Format=1;
  private series = { p1: 0, p2: 0 };
  private get quickCpu() { return this.mode === 'match' && this.difficulty === 'medium'; }
  private get targetScore() {
    if (this.isOnlineGuest) return this.guestTarget;
    return this.quickCpu ? this.mediumTarget : this.standardTarget;
  }
  private stamina?:Record<PlayerSlot,Stamina>;
  private readonly energyDisplay=new EnergyDisplay();
  private guestEnergy:[number,number]=[100,100];
  private energyLevels():[number,number] {
    if(this.isOnlineGuest) return this.guestEnergy;
    return [this.stamina?.[1].percent ?? 100,this.stamina?.[2].percent ?? 100];
  }
  private superCharge = 0;
  private superArmed = false;
  private p2SuperCharge = 0;
  private p2SuperArmed = false;
  private slowMoTimerMs = 0;
  private commentary = new MatchCommentary();
  private lastCalloutText = '';
  private lastCalloutTimerMs = 0;
  private analysis=new MatchAnalysis();
  private matchStats: MatchStats = {
    p1Hits: 0,
    p1PerfectHits: 0,
    p1Winners: 0,
    p1Faults: 0,
    fastestShotKmh: 0,
    shotCounts: {},
  };
  private smash1=0;
  private smash2=0;
  private p2Hits = 0;
  private p2PerfectHits = 0;
  private p2Winners = 0;
  private p2Faults = 0;
  private pausedByDisconnect = false;

  // Online 1v1 Dual-Screen state
  private isOnlineGuest = false;
  private onlineHostCode = '';
  private guestToken = '';
  private guestConnected = false;
  private encounter?: Encounter;
  private guestReady = false;
  private guestHostConnected = false;
  private guestJoinError = '';
  private guestJoinInput = '';
  private guestLocalReady = false;
  private onlineEventSeq = 1;
  private onlineSnapSeq = 1;
  private lastSnapSentAt = 0;
  private guestCorrection: Vec3 = { x: 0, y: 0, z: 0 };
  private guestTiming = new PacketTiming();
  private remoteTracks?:[AvatarTrack,AvatarTrack];
  private snapshotClock?:SnapshotClock;
  private previousSample?:number;
  private lastSnapshotArrival=0;
  private localDepth=0;
  private lastAppliedSnapSeq = 0;
  private lastSnapshotEvent = 0;
  private lastAppliedEventSeq = 0;
  private lastGuestMoveSent: MoveDir = 0;
  private guestAwaitingServe = true;
  private guestWhoServes: PlayerSlot = 1;
  private guestServeSide: CourtSide = 'right';
  private guestHostStats: OnlinePeerStats | null = null;
  private guestBanner = '';
  private inviteCopied = false;
  private loadingArenaTheme: CourtTheme | null = null;
  private arenaLoadError = '';

  private rallyId = 1;
  private ballFlightId = 1;
  private seenSwingIds = new Set<string>();
  private seenSwingOrder: string[] = [];
  private rallyHistory: Array<{
    tMs: number;
    ballPos: Vec3;
    ballVel: Vec3;
    p1Pos: Vec3;
    p2Pos: Vec3;
    rallyId: number;
    ballFlightId: number;
  }> = [];
  private bufferedSwing: {
    swing: SwingEvent;
    rttMs: number;
    aimOverrideX?: number;
    expiresAtMs: number;
    rallyId: number;
    ballFlightId: number;
  } | null = null;
  private p2BufferedSwing: {
    swing: SwingEvent;
    rttMs: number;
    aimOverrideX?: number;
    expiresAtMs: number;
    rallyId: number;
    ballFlightId: number;
  } | null = null;
  private lastTestLabDiag: {
    swing: SwingEvent;
    planned: SwingDiagnosticSummary;
    actualLanding: Vec3 | null;
  } | null = null;

  private roomCode = '';
  private qrDataUrl = '';
  private controllerUrl = '';
  private serverInfo: ServerInfo | null = null;
  private players: ConnectedPlayerInfo[] = [];
  private latestSensor: MotionSample | null = null;
  private latestSensorAt = 0;

  private rules: RulesState = createRulesState(1);
  private readonly ballFrames=new BallFrameSampler();
  private ball: BallState = createBallState();
  private prevBallPos: Vec3 = { x: 0, y: 0, z: 0 };
  private p1Pos: Vec3 = { x: 1.5, y: 0, z: GAME_CONFIG.hitting.playerContactZ };
  private p2Pos: Vec3 = { x: -1.5, y: 0, z: -GAME_CONFIG.hitting.playerContactZ };
  private p1Speed = 0;
  private p2Speed = 0;
  private p1VelX = 0;
  private p2VelX = 0;

  // Interactive Tutorial state
  private tutorialIndex = 0;
  private tutorialPracticing = false;
  private tutorialDemoPhase: 'idle' | 'feed' | 'flight' = 'idle';
  private tutorialDemoTimerMs = 0;
  private tutorialCompleted = new Set<number>();
  private tutorialNailedTimerMs = 0;
  private tutorialArcPoints: Vec3[] = [];
  private tutorialFeedBounced = false;
  private tutorialFeedBounces = 0;
  private tutorialShotPending: {
    shotType: ShotType;
    power: number;
    lift: number;
    timingLabel: TimingLabel;
  } | null = null;
  private tutorialFeedbackText = '';
  private tutorialFeedbackKind: 'info' | 'ok' | 'warn' | 'err' = 'info';

  // Timing & game loop state
  private accumulator = 0;
  private lastFrameMs = 0;
  private pointResetTimerMs = 0;
  private introEnd=0;
  private cpuServeDelayMs = 0;
  private opponentRead = new OpponentRead();
  private cpuMoveDelayMs = 0;
  private serveSeconds: number = GAME_CONFIG.rules.serveSeconds;
  private readonly momentum = new VolleyMomentum();
  private advancing1 = false;
  private advancing2 = false;
  private wallRallyCount = 0;
  private bestWallRally = 0;
  private wallBouncesSinceHit = 0;
  private wallNeedsFeed = false;
  private wallFeedTimerMs = 0;
  private wallHitWallThisShot = false;

  // Transient UI banners
  private faultBanner = '';
  private pointBannerHeadline = '';
  private pointBannerTone: PointBannerTone = 'fault';
  private faultBannerTimerMs = 0;
  private shotPopupText = '';
  private shotPopupClass = '';
  private shotPopupTimerMs = 0;
  private serveWarningText = '';
  private serveWarningTimerMs = 0;

  // Keyboard fallback state
  private keysDown = new Set<string>();
  private kbSeq = 1;

  // Cached DOM refs for smooth HUD updates without rebuilding overlay each frame
  private hudStateDirty = true;
  private overlayDirty = true;

  constructor() {
    const app = document.getElementById('app');
    if (!app) throw new Error('Missing #app');

    const sceneRoot = document.createElement('div');
    sceneRoot.id = 'scene-root';
    this.hudRoot = document.createElement('div');
    this.hudRoot.className = 'hud-layer';
    this.overlayRoot = document.createElement('div');
    app.append(sceneRoot, this.hudRoot, this.overlayRoot);

    this.courtScene = new CourtScene(sceneRoot);
    this.courtScene.setGear(equipped());
    this.rtcHub = new ScreenRtcHub({
      onPose: (slot,pose) => {
        if(slot!==1 || this.phase==='paused') return;
        const local=this.doubles ? this.doubles.localRig : this.isOnlineGuest ? 2 : 1;
        if(local) this.courtScene.previewPaddle(local,pose);
      },
      sendSignal: (msg) => this.transport.send(msg),
      onMessage: (_slot, msg) => this.handleIncomingMessage(msg),
      onState: () => {
        this.overlayDirty = true;
        this.updateLinkBadgeIfChanged();
      },
      onRtt: (slot, rttMs) => {
        const p = this.players.find((x) => x.slot === slot);
        if (p) p.rttMs = rttMs;
        this.updateLinkBadgeIfChanged();
      },
    });

    const savedChar = localStorage.getItem('phonepadel.character') as CharacterId | null;
    if (savedChar && xp() >= unlockXP[savedChar] && GAME_CONFIG.characters.some((c) => c.id === savedChar)) {
      this.playerCharacter = savedChar;
    }
    const savedScore = Number(localStorage.getItem('phonepadel.targetScore'));
    if (Number.isFinite(savedScore) && GAME_CONFIG.rules.targetScoreOptions.includes(savedScore as 5 | 7 | 11 | 15 | 21)) {
      this.standardTarget = savedScore;
    }
    const mediumScore = Number(localStorage.getItem('phonepadel.mediumTarget'));
    if (GAME_CONFIG.rules.targetScoreOptions.some(n => n === mediumScore)) this.mediumTarget = mediumScore;
    const savedRuleset = localStorage.getItem('phonepadel.ruleset') as CourtRuleset | null;
    if (savedRuleset === 'classic' || savedRuleset === 'padel_walls') {
      this.ruleset = savedRuleset;
    }
    const savedTheme = localStorage.getItem('phonepadel.theme');
    if (
      savedTheme === 'sakura' ||
      savedTheme === 'fjord' ||
      savedTheme === 'orbit' ||
      savedTheme === 'coastline' ||
      savedTheme === 'skyline' ||
      savedTheme === 'baseline'
    ) {
      this.theme = savedTheme;
    } else if (savedTheme === 'sunset' || savedTheme === 'beach') {
      this.theme = 'fjord';
    } else if (savedTheme === 'night' || savedTheme === 'rooftop') {
      this.theme = 'orbit';
    } else {
      this.theme = 'sakura';
    }
    this.courtScene.setArenaStatusListener((theme, loading, failed) => {
      this.loadingArenaTheme = loading ? theme : null;
      this.arenaLoadError = failed ? `Could not load ${GAME_CONFIG.themes[theme].label} arena.` : '';
      if (this.phase === 'lobby' || this.phase === 'setup') {
        this.overlayDirty = true;
      }
    });
    const savedMove = localStorage.getItem('phonepadel.movementMode') as MovementMode | null;
    if (savedMove === 'auto' || savedMove === 'assisted') {
      this.movementMode = this.p2MovementMode = savedMove;
    }
    this.cpuCharacter = this.pickRivalCharacter(this.playerCharacter);
    this.courtScene.setRuleset(this.ruleset);

    this.positionAvatarsForServe();
    this.overlayRoot.addEventListener('click', event => {
      if ((event.target as HTMLElement).closest('[data-customize]')) customize(gear=>{
        this.courtScene.setGear(gear);
        if(this.isOnlineGuest) this.sendGuestReadyState(); else this.sendHostState();
      });
      if ((event.target as HTMLElement).closest('[data-rivals]')) {
        showRivals(this.roomCode,this.screenToken,()=>{
          this.mode='online_1v1';this.courtScene.setMode('match');this.ensureHostPeerLink();
          this.broadcastState();this.sendHostState();this.overlayDirty=true;
        },code=>this.joinOnlineMatch(code),this.guestConnected);
      }
      if ((event.target as HTMLElement).closest('[data-account]')) showProfile();
      if ((event.target as HTMLElement).closest('[data-rulebook]')) openRulebook();
    });
    watchFriends();
    this.bindInputs();
    this.bindTransport();
    this.bindPeerTransport();
    void this.fetchServerInfo();
    this.transport.connect();

    // Stable guest screen token for tab-refresh rejoin
    const savedGuestTok = sessionStorage.getItem('phonepadel.guestToken');
    if (savedGuestTok) {
      this.guestToken = savedGuestTok;
    } else {
      this.guestToken =
        typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `g-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      sessionStorage.setItem('phonepadel.guestToken', this.guestToken);
    }

    // Auto-join Online 1v1 if opened from a shared ?join=XXXX invite link
    const urlJoin = new URLSearchParams(window.location.search).get('join')?.trim().toUpperCase();
    if (urlJoin && /^[A-Z]{4}$/.test(urlJoin)) {
      this.guestJoinInput = urlJoin;
      this.joinOnlineMatch(urlJoin);
    }

    const invite = new URLSearchParams(location.search).get('doubles');
    if (!urlJoin && (invite || sessionStorage.getItem('phonepadel.doubles'))) this.openDoubles(invite ?? '');
    // Invites receive their own lineup and court from the room.
    if (!this.isOnlineGuest && !this.doubles) {
      this.courtScene.setCharacter(1, this.playerCharacter);
      this.courtScene.setCharacter(2, this.cpuCharacter);
      this.courtScene.setTheme(this.theme);
    }
    this.syncArenaScoreboard();
    this.lastFrameMs = performance.now();
    requestAnimationFrame(this.loop);
  }

  private openDoubles(code='') {
    if(this.doubles || this.isOnlineGuest || this.guestConnected) return;
    this.hudRoot.innerHTML='';
    this.phoneMoveDir=0;
    this.doubles=new DoublesClient(this.courtScene,this.audio,this.overlayRoot,
      {theme:this.theme,target:this.standardTarget,difficulty:this.difficulty,character:this.playerCharacter,hand:this.p1Hand},
      this.movementMode,mode=>this.setMovementMode(mode),()=>this.broadcastState(),()=>{
        this.doubles=undefined;
        this.phoneMoveDir=0;
        this.courtScene.setViewPlayer(1);
        this.courtScene.setGear(equipped(),1);
        this.courtScene.setGear(defaultGear,2);
        this.courtScene.setMode(this.mode==='wall_rally'?'wall_rally':'match');
        this.courtScene.setRuleset(this.ruleset);
        this.courtScene.setTheme(this.theme);
        this.courtScene.setCharacter(1,this.playerCharacter);
        this.courtScene.setCharacter(2,this.cpuCharacter);
        this.courtScene.setAvatarHand(1,this.p1Hand);
        this.courtScene.setAvatarHand(2,this.p2Hand);
        this.syncArenaScoreboard();
        this.overlayDirty=this.hudStateDirty=true;
        if(location.search.includes('doubles=')) history.replaceState(null,'',location.pathname);
        this.broadcastState();
      });
    this.doubles.open(code);
  }

  private async fetchServerInfo(): Promise<void> {
    try {
      const res = await fetch('/api/info');
      if (res.ok) {
        this.serverInfo = (await res.json()) as ServerInfo;
        configureTurn(this.serverInfo.turnEnabled===true);
        if (this.roomCode) {
          await this.updateQrCode();
        }
      }
    } catch {
      // Fallback to window.location.origin
    }
  }

  private async updateQrCode(): Promise<void> {
    if (!this.roomCode) return;
    const base =
      this.serverInfo?.publicUrl ||
      (window.location.protocol === 'https:' ? window.location.origin : this.serverInfo?.origin) ||
      window.location.origin;
    this.controllerUrl = `${base.replace(/\/+$/, '')}/controller?room=${this.roomCode}`;
    try {
      this.qrDataUrl = await QRCode.toDataURL(this.controllerUrl, {
        width: 240,
        margin: 1,
        color: { dark: '#0a2030', light: '#ffffff' },
      });
    } catch {
      this.qrDataUrl = '';
    }
    this.overlayDirty = true;
  }

  private bindTransport(): void {
    this.transport.onStatus((status) => {
      if (status === 'connected') {
        this.transport.send({ type: 'create_room' });
      } else if (status === 'disconnected' || status === 'reconnecting') {
        this.rtcHub.closeAll();
      }
      this.overlayDirty = true;
      this.updateLinkBadgeIfChanged();
    });

    this.transport.onMessage((msg) => {
      this.handleIncomingMessage(msg);
    });
  }

  private getInviteUrl(): string {
    if (!this.roomCode) return '';
    const base =
      this.serverInfo?.publicUrl ||
      (window.location.protocol === 'https:' ? window.location.origin : this.serverInfo?.origin) ||
      window.location.origin;
    return `${base.replace(/\/+$/, '')}/?join=${this.roomCode}`;
  }

  private getPeerBadgeInfo(): { text: string; isP2p: boolean } {
    if (!this.peerLink) return { text: '', isP2p: false };
    if (this.isOnlineGuest) {
      return this.peerLink.getBadgeInfo(this.peerTransport.status === 'connected');
    }
    if (this.mode === 'online_1v1' && this.guestConnected) {
      return this.peerLink.getBadgeInfo(this.transport.status === 'connected');
    }
    return { text: '', isP2p: false };
  }

  private bindPeerTransport(): void {
    this.peerTransport.onStatus((status) => {
      if (!this.isOnlineGuest) return;
      if (status === 'connected' && this.onlineHostCode) {
        this.guestJoinError = '';
        this.peerTransport.send({
          type: 'join_guest_screen',
          roomCode: this.onlineHostCode,
          guestToken: this.guestToken,
        });
      } else if (status === 'disconnected' || status === 'reconnecting') {
        this.peerLink?.close();
      }
      this.overlayDirty = true;
      this.updateLinkBadgeIfChanged();
    });

    this.peerTransport.onMessage((msg) => {
      if (!this.isOnlineGuest) return;
      switch (msg.type) {
        case 'guest_screen_joined':
          this.guestHostConnected = msg.hostConnected;
          this.lastGuestMoveSent=0;
          this.guestJoinError = '';
          this.peerLink?.startRelayPingLoop();
          this.sendGuestReadyState();
          this.overlayDirty = true;
          this.hudStateDirty = true;
          break;
        case 'guest_screen_status':
          this.guestHostConnected = msg.hostConnected;
          if (!msg.hostConnected) {
            this.peerLink?.close();
          }
          this.overlayDirty = true;
          this.hudStateDirty = true;
          break;
        case 'peer_rtc_offer':
          void this.peerLink?.handleOffer(msg.sdp,msg.retry);
          break;
        case 'peer_rtc_ice':
          void this.peerLink?.handleIce(msg.candidate);
          break;
        case 'peer_relay':
          this.peerLink?.handleRelayedMessage(msg.payload);
          break;
        case 'error':
          this.guestJoinError = msg.message;
          this.overlayDirty = true;
          break;
      }
    });
  }

  private ensureHostPeerLink(): ScreenPeerLink {
    if (this.peerLink && !this.isOnlineGuest) return this.peerLink;
    this.peerLink?.close();
    this.peerLink = new ScreenPeerLink('host', {
      relayReady:()=>this.transport.status==='connected',
      sendSignal: (msg) => this.transport.send(msg),
      onData: (msg) => this.handlePeerData(msg),
      onState: () => {
        this.overlayDirty = true;
        this.updateLinkBadgeIfChanged();
      },
      onRtt: () => {
        this.updateLinkBadgeIfChanged();
      },
    });
    return this.peerLink;
  }

  private joinOnlineMatch(rawCode: string): void {
    const code = rawCode.trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(code)) {
      this.guestJoinError = 'Enter a 4-letter match code.';
      this.overlayDirty = true;
      return;
    }
    this.audio.unlock();
    this.p2MovementMode = this.movementMode;
    this.isOnlineGuest = true;
    this.onlineHostCode = code;
    this.mode = 'online_1v1';
    this.phase = 'lobby';
    this.guestJoinError = '';
    this.guestLocalReady = false;
    this.lastGuestMoveSent=0;
    this.p2MoveDir=0;
    this.guestTiming = new PacketTiming();
    this.remoteTracks=undefined;
    this.previousSample=undefined;
    this.snapshotClock=undefined;
    this.lastSnapshotArrival=0;
    this.localDepth=0;
    this.p2Hand=this.p1Hand;
    this.lastAppliedSnapSeq = 0;
    this.lastSnapshotEvent = 0;
    this.lastAppliedEventSeq = 0;
    this.analysis=new MatchAnalysis();
    this.courtScene.setMode('match');
    this.courtScene.setViewPlayer(2);
    this.courtScene.setGear(defaultGear,1);
    this.courtScene.setGear(equipped(),2);
    this.courtScene.setCharacter(2, this.playerCharacter);
    this.peerLink?.close();
    this.peerLink = new ScreenPeerLink('guest', {
      relayReady:()=>this.peerTransport.status==='connected',
      sendSignal: (msg) => this.peerTransport.send(msg),
      onData: (msg) => this.handlePeerData(msg),
      onState: () => {
        this.overlayDirty = true;
        this.updateLinkBadgeIfChanged();
      },
      onRtt: () => {
        this.updateLinkBadgeIfChanged();
      },
    });
    this.peerTransport.disconnect();
    this.peerTransport.connect();
    this.overlayDirty = true;
    this.hudStateDirty = true;
  }

  private leaveOnlineMatch(): void {
    this.peerLink?.close();
    this.peerLink = null;
    this.peerTransport.disconnect();
    this.isOnlineGuest = false;
    this.p1Hand=this.p2Hand;
    this.courtScene.setAvatarHand(1,this.p1Hand);
    this.onlineHostCode = '';
    this.guestLocalReady = false;
    this.guestHostConnected = false;
    this.guestJoinError = '';
    this.guestBanner = '';
    this.guestHostStats = null;
    this.mode = 'match';
    this.phase = 'lobby';
    this.ball.active = false;
    this.courtScene.setViewPlayer(1);
    this.courtScene.setGear(equipped(),1);
    this.courtScene.setGear(defaultGear,2);
    this.courtScene.setMode('match');
    this.courtScene.setCharacter(1, this.playerCharacter);
    this.courtScene.setCharacter(2, this.cpuCharacter);
    this.courtScene.setFireLevel(0);
    const url = new URL(window.location.href);
    if (url.searchParams.has('join')) {
      url.searchParams.delete('join');
      window.history.replaceState({}, '', url.pathname + url.search);
    }
    this.broadcastState();
    this.overlayDirty = true;
    this.hudStateDirty = true;
  }

  private sendGuestReadyState(): void {
    if (!this.isOnlineGuest || !this.peerLink) return;
    this.peerLink.send({
      type: 'guest_ready', gear:equipped(),
      ready: this.guestLocalReady,
      character: this.playerCharacter,
      hand: this.p2Hand,
      movementMode: this.p2MovementMode,
    });
  }

  private getLinkBadgeInfo(): { text: string; isP2p: boolean } {
    const p1 = this.players.find((p) => p.slot === 1);
    if (!p1?.connected) return { text: '', isP2p: false };
    if (this.rtcHub.isOpen(1)) {
      const kind = this.rtcHub.getCandidateKind(1) || 'P2P';
      const rtt = this.rtcHub.getRttMs(1);
      return { text: rtt > 0 ? `${kind} ${rtt}ms` : kind, isP2p: true };
    }
    const wsRtt = p1.rttMs || 0;
    return { text: wsRtt > 0 ? `WS ${wsRtt}ms` : 'WS', isP2p: false };
  }

  private updateLinkBadgeIfChanged(): void {
    const info = this.getLinkBadgeInfo();
    const peerInfo = this.getPeerBadgeInfo();
    if (info.text !== this.lastLinkBadge || peerInfo.text !== this.lastPeerBadge) {
      if(this.phase==='lobby'||this.phase==='setup') {
        const phone=this.overlayRoot.querySelector('[data-phone-status]');
        if(phone) phone.textContent=info.text||'Connected';
        const peer=this.overlayRoot.querySelector('[data-peer-status]');
        if(peer) peer.textContent=peerInfo.text||'Linking…';
      }
      this.lastLinkBadge = info.text;
      this.lastPeerBadge = peerInfo.text;
      this.hudStateDirty = true;
    }
  }

  private handleIncomingMessage(msg: ServerToClientMessage): void {
    switch (msg.type) {
      case 'room_created':
        this.roomCode = msg.roomCode;
        this.screenToken = msg.screenToken;
        void this.updateQrCode();
        this.broadcastState();
        this.overlayDirty = true;
        break;

      case 'joined':
        this.players = msg.players;
        if (this.pausedByDisconnect && msg.playerNumber === 1) {
          this.pausedByDisconnect = false;
          this.overlayDirty = true;
        }
        if (this.rtcHub.isSupported()) {
          void this.rtcHub.initiateOffer(msg.playerNumber);
        }
        this.broadcastState();
        this.overlayDirty = true;
        this.updateLinkBadgeIfChanged();
        break;

      case 'rtc_answer':
        if (msg.playerNumber) {
          void this.rtcHub.handleAnswer(msg.playerNumber, msg.sdp);
        }
        break;

      case 'rtc_ice':
        if (msg.playerNumber) {
          void this.rtcHub.handleIce(msg.playerNumber, msg.candidate);
        }
        break;

      case 'player_disconnected':
        this.players = msg.players;
        this.rtcHub.closePeer(msg.playerNumber);
        if (msg.playerNumber === 1) {
          this.phoneMoveDir = 0;
          if (this.isOnlineGuest) {
            this.p2MoveDir = 0;
            this.syncGuestMoveToHost();
          }
          this.clearBufferedSwing();
        }
        if (
          msg.playerNumber === 1 &&
          (this.phase === 'match' || this.phase === 'wall_rally')
        ) {
          this.phaseBeforePause = this.phase;
          this.phase = 'paused';
          this.pausedByDisconnect = true;
          this.broadcastState('Player 1 disconnected — scan QR to rejoin');
        }
        this.overlayDirty = true;
        this.updateLinkBadgeIfChanged();
        break;

      case 'guest_screen_status': {
        if (this.isOnlineGuest) break;
        if(!msg.connected) this.encounter=undefined;
        this.guestConnected = msg.connected;
        if (msg.connected) {
          this.mode = 'online_1v1';
          this.courtScene.setMode('match');
          const link = this.ensureHostPeerLink();
          link.startRelayPingLoop();
          void link.initiateOffer();
          if (this.pausedByDisconnect && this.phase === 'paused') {
            this.pausedByDisconnect = false;
            this.phase = this.phaseBeforePause;
          }
          this.sendHostState();
        } else {
          this.guestReady = this.p1Ready = false;
          this.p2MoveDir=0;
          this.broadcastState();
          this.p2MoveDir = 0;
          this.p2BufferedSwing = null;
          this.peerLink?.close();
          if (
            this.mode === 'online_1v1' &&
            (this.phase === 'match' || this.phase === 'paused')
          ) {
            if (this.phase === 'match') this.phaseBeforePause = 'match';
            this.phase = 'paused';
            this.pausedByDisconnect = true;
            this.sendHostState('Opponent disconnected — waiting to rejoin');
          }
        }
        this.overlayDirty = true;
        this.hudStateDirty = true;
        this.updateLinkBadgeIfChanged();
        break;
      }

      case 'peer_rtc_answer':
        if (!this.isOnlineGuest) void this.peerLink?.handleAnswer(msg.sdp);
        break;

      case 'peer_rtc_ice':
        if (!this.isOnlineGuest) void this.peerLink?.handleIce(msg.candidate);
        break;

      case 'peer_relay':
        if (!this.isOnlineGuest) this.peerLink?.handleRelayedMessage(msg.payload);
        break;

      case 'ready': {
        const p = this.players.find((x) => x.slot === msg.playerNumber);
        if (p) {
          p.ready = msg.ready;
          if (msg.hand) {
            p.hand = msg.hand;
            if (this.isOnlineGuest) {
              this.p2Hand = msg.hand;
              this.courtScene.setAvatarHand(2, msg.hand);
              this.sendGuestReadyState();
            } else {
              if (p.slot === 1) this.p1Hand = msg.hand;
              if(this.doubles) this.doubles.hand(msg.hand);
              else this.courtScene.setAvatarHand(p.slot, msg.hand);
            }
          }
          if (typeof msg.calibrated === 'boolean') p.calibrated = msg.calibrated;
        }
        this.broadcastState();
        if (!this.isOnlineGuest && this.mode === 'online_1v1') this.sendHostState();
        this.overlayDirty = true;
        break;
      }

      case 'sensor_sample':
        this.latestSensor = msg.sample;
        this.latestSensorAt = performance.now();
        this.updateTelemetryDom();
        break;

      case 'swing':
        if (msg.playerNumber === 1 || msg.playerNumber === undefined) {
          const slot: PlayerSlot = msg.playerNumber ?? 1;
          const p = this.players.find((x) => x.slot === slot);
          const effectiveRtt = this.rtcHub.isOpen(slot)
            ? this.rtcHub.getRttMs(slot)
            : (p?.rttMs ?? 0);
          if(msg.source==='sensor') {
            const delay=Math.round((msg.emitTime??0)-(msg.strikeTime??0));
            this.lastMotionReading='Last swing · '+(msg.sensorHz ? msg.sensorHz+' Hz' : 'motion')+
              (msg.emitTime && msg.strikeTime && delay>=0 && delay<1000 ? ' · detection '+delay+' ms' : '')+
              (msg.aimConfidence===undefined ? '' : ' · aim confidence '+Math.round(msg.aimConfidence*100)+'%');
          } else this.lastMotionReading='';
          const incoming: SwingEvent = {
            seq: msg.seq,
            time: msg.time,
            strikeTime: msg.strikeTime,
            emitTime: msg.emitTime,
            power: msg.power,
            side: msg.side,
            aimX: msg.aimX ?? msg.faceAngle,
            faceAngle: msg.faceAngle,
            lift: msg.lift,
            faceYaw: msg.faceYaw,
            spinIntent: msg.spinIntent,
            aimConfidence: msg.aimConfidence,
            shotHint: msg.shotHint,
            superShot: msg.superShot,
            source: msg.source ?? 'sensor',
            peakAccel: msg.peakAccel,
            peakRot: msg.peakRot,
            durationMs: msg.durationMs,
          };
          if (this.isOnlineGuest) {
            if (!this.acceptIncomingSwing(incoming, 2)) return;
            this.sendGuestSwing(incoming, effectiveRtt);
            return;
          }
          if (!this.acceptIncomingSwing(incoming, 1)) return;
          this.handleHumanSwing(incoming, effectiveRtt);
        }
        break;

      case 'move_input':
        if (msg.playerNumber === 1 || msg.playerNumber === undefined) {
          if (this.isOnlineGuest) {
            this.p2MoveDir = msg.dir;
            this.syncGuestMoveToHost();
          } else {
            this.phoneMoveDir = msg.dir;
          }
        }
        break;

      case 'menu_action':
        this.handleMenuAction(
          msg.playerNumber ?? 1,
          msg.action,
          msg.mode,
          msg.difficulty,
          msg.character,
          msg.targetScore,
          msg.ruleset,
          msg.theme,
          msg.movementMode,
        );
        break;
    }
  }

  private pickRivalCharacter(p1Char: CharacterId): CharacterId {
    const others = GAME_CONFIG.characters.map((c) => c.id).filter((id) => id !== p1Char);
    return others[Math.floor(Math.random() * others.length)] ?? others[0] ?? 'maya';
  }

  private cycleRivalCharacter(): void {
    const others = GAME_CONFIG.characters.map((c) => c.id).filter((id) => id !== this.playerCharacter);
    if (others.length === 0) return;
    const idx = others.indexOf(this.cpuCharacter);
    this.cpuCharacter = others[(idx + 1) % others.length] ?? others[0]!;
    this.courtScene.setCharacter(2, this.cpuCharacter);
    this.syncArenaScoreboard();
    this.broadcastState();
    this.overlayDirty = true;
  }

  private syncArenaScoreboard(): void {
    if (this.mode === 'wall_rally') {
      this.courtScene.setArenaScoreboard('Rally', this.wallRallyCount, 'Best', this.bestWallRally, 'WALL RALLY');
      return;
    }
    const myName = this.getCharProfile(this.playerCharacter).name;
    const opponent = this.getCharProfile(this.cpuCharacter).name;
    const { p1, p2 } = this.rules;
    const sub =
      this.mode === 'online_1v1'
        ? 'SMASH CUP • ONLINE 1V1'
        : this.ruleset === 'padel_walls'
          ? 'SMASH CUP • PADEL OPEN'
          : 'SMASH CUP • SINGLES OPEN';
    this.courtScene.setArenaScoreboard(
      myName, this.isOnlineGuest ? p2 : p1, opponent, this.isOnlineGuest ? p1 : p2, sub,
    );
  }

  private setPlayerCharacter(charId: CharacterId): void {
    if (xp() < unlockXP[charId] || (this.phase !== 'lobby' && this.phase !== 'setup')) return;
    this.playerCharacter = charId;
    localStorage.setItem('phonepadel.character', charId);
    if (this.isOnlineGuest) {
      this.courtScene.setCharacter(2, charId);
      this.sendGuestReadyState();
      this.overlayDirty = true;
      return;
    }
    if (this.mode !== 'online_1v1') {
      this.cpuCharacter = this.pickRivalCharacter(charId);
      this.courtScene.setCharacter(2, this.cpuCharacter);
    }
    this.courtScene.setCharacter(1, this.playerCharacter);
    this.syncArenaScoreboard();
    this.broadcastState();
    if (this.mode === 'online_1v1') this.sendHostState();
    this.overlayDirty = true;
  }

  private setTargetScore(score: number): void {
    if(score!==this.targetScore) this.guestReady=false;
    if (!GAME_CONFIG.rules.targetScoreOptions.some(n => n === score)) return;
    if (this.quickCpu) this.mediumTarget = score;
    else this.standardTarget = score;
    localStorage.setItem(this.quickCpu ? 'phonepadel.mediumTarget' : 'phonepadel.targetScore', String(score));
    this.rules.pointsToWin = score;
    this.broadcastState();
    if (!this.isOnlineGuest && this.mode === 'online_1v1') this.sendHostState();
    this.overlayDirty = true;
    this.hudStateDirty = true;
  }

  private getCharProfile(id: CharacterId) {
    return GAME_CONFIG.characters.find((c) => c.id === id) ?? GAME_CONFIG.characters[0]!;
  }

  private setRuleset(ruleset: CourtRuleset): void {
    if(this.ruleset!==ruleset) this.guestReady=false;
    this.ruleset = ruleset;
    localStorage.setItem('phonepadel.ruleset', ruleset);
    this.courtScene.setRuleset(ruleset);
    this.syncArenaScoreboard();
    this.broadcastState();
    if (!this.isOnlineGuest && this.mode === 'online_1v1') this.sendHostState();
    this.overlayDirty = true;
  }

  private setTheme(theme: CourtTheme): void {
    if(this.theme!==theme) this.guestReady=false;
    this.theme = theme;
    localStorage.setItem('phonepadel.theme', theme);
    this.courtScene.setTheme(theme);
    this.syncArenaScoreboard();
    this.broadcastState();
    if (!this.isOnlineGuest && this.mode === 'online_1v1') this.sendHostState();
    this.overlayDirty = true;
  }

  private setMovementMode(mode: MovementMode): void {
    localStorage.setItem('phonepadel.movementMode', mode);
    if(this.doubles) {
      this.movementMode=mode;
      this.phoneMoveDir=0;
      this.doubles.setMovement(mode);
      return;
    }
    if (this.isOnlineGuest) {
      this.movementMode = this.p2MovementMode = mode;
      this.p2MoveDir = 0;
      this.syncGuestMoveToHost();
      this.sendGuestReadyState();
      this.overlayDirty = true;
      this.hudStateDirty = true;
      return;
    }
    this.movementMode = mode;
    this.phoneMoveDir = 0;
    this.assistedTargetZ = Math.max(
      GAME_CONFIG.hitting.assistedMinZBehindKitchen,
      Math.min(GAME_CONFIG.hitting.assistedMaxZ, this.p1Pos.z),
    );
    this.lastStanceLabel = '';
    this.broadcastState();
    if (this.mode === 'online_1v1') this.sendHostState();
    this.overlayDirty = true;
    this.hudStateDirty = true;
  }

  private toggleArmSuper(): void {
    if (this.isOnlineGuest) {
      if (this.p2SuperCharge < GAME_CONFIG.superShot.maxCharge) return;
      this.peerLink?.send({ type: 'guest_action', action: 'arm_super' });
      return;
    }
    if (this.superCharge < GAME_CONFIG.superShot.maxCharge) return;
    this.superArmed = !this.superArmed;
    this.broadcastState();
    if (this.mode === 'online_1v1') this.sendHostState();
    this.hudStateDirty = true;
  }

  private resetMatchStats(): void {
    this.opponentRead = new OpponentRead();
    this.commentary = new MatchCommentary();
    this.lastCalloutText = '';
    this.lastCalloutTimerMs = 0;
    this.audio.stopCommentary();
    this.matchStats = {
      p1Hits: 0,
      p1PerfectHits: 0,
      p1Winners: 0,
      p1Faults: 0,
      fastestShotKmh: 0,
      shotCounts: {},
    };
    this.smash1=this.smash2=0;
    this.p2Hits = 0;
    this.p2PerfectHits = 0;
    this.p2Winners = 0;
    this.p2Faults = 0;
    this.superCharge = 0;
    this.superArmed = false;
    this.p2SuperCharge = 0;
    this.p2SuperArmed = false;
    this.slowMoTimerMs = 0;
    this.courtScene.setFireLevel(0);
  }

  private buildOnlineStats(): OnlinePeerStats {
    return {
      ...this.matchStats,
      p2Hits: this.p2Hits,
      p2PerfectHits: this.p2PerfectHits,
      p2Winners: this.p2Winners,
      p2Faults: this.p2Faults,
    };
  }

  private commentatorName(slot: PlayerSlot): string {
    if (this.playerCharacter === this.cpuCharacter) return 'Player ' + slot;
    return this.getCharProfile(slot === 1 ? this.playerCharacter : this.cpuCharacter).name;
  }

  private triggerCallout(text?: string, priority = false): void {
    if (!text) return;
    this.lastCalloutText = text;
    this.lastCalloutTimerMs = Math.max(2100, text.length * 62);
    this.hudStateDirty = true;
    this.audio.speakCallout(text, priority);
  }

  private clearBufferedSwing(): void {
    this.bufferedSwing = null;
    this.p2BufferedSwing = null;
  }

  private firstBounceZ: number | null = null;
  // A fixed-step flight has one landing and one crossing per target plane.
  // Invalidate on contact, collision or authoritative correction.
  private landingPrediction?: ReturnType<typeof predictFirstLanding>;
  private crossingPrediction?: {z: number; x: number | null};

  private invalidateFlightPrediction(): void {
    this.landingPrediction = undefined;
    this.crossingPrediction = undefined;
  }

  private nextLanding(wallMode: boolean) {
    return this.landingPrediction ??= predictFirstLanding(this.ball, {
      wallMode, wallZ: GAME_CONFIG.wallRally.wallZ,
      glassWalls: !wallMode && this.ruleset === 'padel_walls',
    });
  }

  private bumpBallFlight(): void {
    this.invalidateFlightPrediction();
    this.firstBounceZ = null;
    this.ballFlightId += 1;
    this.clearBufferedSwing();
  }

  private bumpRally(): void {
    this.footwork?.forEach(stride=>stride.reset());
    this.momentum.clear();
    this.invalidateFlightPrediction();
    this.firstBounceZ = null;
    this.rallyId += 1;
    this.ballFlightId += 1;
    this.rallyHistory = [];
    this.clearBufferedSwing();
  }

  private recordRallySnapshot(nowMs: number): void {
    if (!this.ball.active) return;
    const cutoff=nowMs-GAME_CONFIG.timing.historyDurationMs;
    let recycled;
    while(this.rallyHistory.length && this.rallyHistory[0]!.tMs<cutoff)
      recycled=this.rallyHistory.shift();
    if(recycled) {
      recycled.tMs=nowMs;
      recycled.rallyId=this.rallyId;
      recycled.ballFlightId=this.ballFlightId;
      Object.assign(recycled.ballPos,this.ball.pos);
      Object.assign(recycled.ballVel,this.ball.vel);
      Object.assign(recycled.p1Pos,this.p1Pos);
      Object.assign(recycled.p2Pos,this.p2Pos);
      this.rallyHistory.push(recycled);
    } else {
      this.rallyHistory.push({tMs:nowMs,ballPos:{...this.ball.pos},ballVel:{...this.ball.vel},
        p1Pos:{...this.p1Pos},p2Pos:{...this.p2Pos},rallyId:this.rallyId,ballFlightId:this.ballFlightId});
    }
  }

  /** Rejects non-finite, out-of-range, replayed-outside-lab, and duplicate cross-transport swing events. */
  private acceptIncomingSwing(swing: SwingEvent, slot: PlayerSlot = 1): boolean {
    if (
      !Number.isFinite(swing.seq) ||
      !Number.isFinite(swing.power) ||
      !Number.isFinite(swing.faceAngle) ||
      !Number.isFinite(swing.lift)
    ) {
      return false;
    }
    if (swing.aimX !== undefined && !Number.isFinite(swing.aimX)) return false;
    if (swing.spinIntent !== undefined && !Number.isFinite(swing.spinIntent)) return false;
    if (swing.source === 'replay' && this.phase !== 'test_lab') return false;

    const key = `p${slot}:${swing.source ?? 'sensor'}:${swing.seq}:${swing.time}`;
    if (swing.seq > 0) {
      if (this.seenSwingIds.has(key)) return false;
      this.seenSwingIds.add(key);
      this.seenSwingOrder.push(key);
      if (this.seenSwingOrder.length > 240) {
        const old = this.seenSwingOrder.shift();
        if (old) this.seenSwingIds.delete(old);
      }
    }
    return true;
  }

  /**
   * Estimates the historical rally state corresponding to when the player physically struck the ball,
   * using ONLY sender-local detection latency (emitTime - strikeTime) + bounded network travel time.
   * Never compares phone performance.now() directly to laptop performance.now()!
   */
  private resolveStrikeSnapshot(swing: SwingEvent, rttMs: number, slot: PlayerSlot = 1): {
    ballPos: Vec3;
    ballVel: Vec3;
    avatarPos: Vec3;
    usedHistory: boolean;
  } {
    const detRaw =
      swing.emitTime !== undefined && swing.strikeTime !== undefined
        ? swing.emitTime - swing.strikeTime
        : 0;
    const detMs = Number.isFinite(detRaw)
      ? Math.max(0, Math.min(GAME_CONFIG.timing.maxDetectionLatencyMs, detRaw))
      : 0;
    // A guest acts on a host view that already travelled one way. Add
    // both screen legs, but only the phone-to-screen half of its RTT.
    const peer=slot===2 && this.mode==='online_1v1' ? Math.max(0,this.peerLink?.getRttMs()??0) : 0;
    const phone=Math.min(GAME_CONFIG.timing.maxOneWayLatencyMs,Math.max(0,rttMs-peer)*.5);
    const travel=Math.min(250,peer+phone);
    const targetScreenMs = performance.now() - detMs - travel;

    let best: (typeof this.rallyHistory)[number] | null = null;
    let bestDiff = Infinity;
    let newer:(typeof this.rallyHistory)[number]|null=null;
    for (let i = this.rallyHistory.length - 1; i >= 0; i--) {
      const snap = this.rallyHistory[i];
      if (!snap || snap.rallyId !== this.rallyId || snap.ballFlightId !== this.ballFlightId) continue;
      // Reconstruct contact between samples without crossing a bounce or a stall.
      if(newer && targetScreenMs>=snap.tMs && newer.tMs>snap.tMs &&
         newer.tMs-snap.tMs<=50 && newer.ballVel.y*snap.ballVel.y>=0 &&
         newer.ballVel.z*snap.ballVel.z>=0 && newer.ballVel.x*snap.ballVel.x>=0) {
        const k=(targetScreenMs-snap.tMs)/(newer.tMs-snap.tMs);
        const mix=(a:Vec3,b:Vec3)=>({x:a.x+(b.x-a.x)*k,y:a.y+(b.y-a.y)*k,z:a.z+(b.z-a.z)*k});
        const seat=slot===1?'p1Pos':'p2Pos';
        return {ballPos:mix(snap.ballPos,newer.ballPos),ballVel:mix(snap.ballVel,newer.ballVel),
          avatarPos:mix(snap[seat],newer[seat]),usedHistory:true};
      }
      if(snap.tMs>=targetScreenMs) newer=snap;
      const diff = Math.abs(snap.tMs - targetScreenMs);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = snap;
      }
    }
    if (best && bestDiff <= 90) {
      return {
        ballPos: best.ballPos,
        ballVel: best.ballVel,
        avatarPos: slot === 1 ? best.p1Pos : best.p2Pos,
        usedHistory: true,
      };
    }
    return {
      ballPos: this.ball.pos,
      ballVel: this.ball.vel,
      avatarPos: slot === 1 ? this.p1Pos : this.p2Pos,
      usedHistory: false,
    };
  }

  private handleMenuAction(
    playerNumber: PlayerSlot,
    action: string,
    mode?: GameMode,
    difficulty?: Difficulty,
    character?: CharacterId,
    targetScore?: number,
    ruleset?: CourtRuleset,
    theme?: CourtTheme,
    movementMode?: MovementMode,
  ): void {
    if(this.doubles) {
      if(playerNumber===1 && action==='set_movement' && movementMode) this.setMovementMode(movementMode);
      if(['pause','resume','quit'].includes(action)) this.doubles.action(action);
      return;
    }
    const isHost = playerNumber === 1;
    if(action==='start' && this.isOnlineGuest && isHost && this.phase==='lobby'){
      this.guestLocalReady=!this.guestLocalReady;
      this.sendGuestReadyState();
      this.overlayDirty=true;
      return;
    }
    if (action === 'pause') {
      if (this.isOnlineGuest) {
        this.peerLink?.send({ type: 'guest_action', action: 'pause' });
        return;
      }
      if (this.phase === 'match' || this.phase === 'wall_rally') {
        this.phaseBeforePause = this.phase;
        this.phase = 'paused';
        this.pausedByDisconnect = false;
        this.clearBufferedSwing();
        this.broadcastState();
        if (this.mode === 'online_1v1') this.sendHostState();
        this.overlayDirty = true;
      }
      return;
    }
    if (action === 'resume') {
      if (this.isOnlineGuest) {
        this.peerLink?.send({ type: 'guest_action', action: 'resume' });
        return;
      }
      if (this.phase === 'paused') {
        this.phase = this.phaseBeforePause;
        this.pausedByDisconnect = false;
        this.broadcastState();
        if (this.mode === 'online_1v1') this.sendHostState();
        this.overlayDirty = true;
      }
      return;
    }
    if (action === 'arm_super') {
      this.toggleArmSuper();
      return;
    }
    if (action === 'quit' && this.isOnlineGuest) {
      this.leaveOnlineMatch();
      return;
    }
    if (isHost && action === 'rematch' && this.mode==='online_1v1') {
      this.requestNextGame(this.isOnlineGuest ? 2 : 1);
      return;
    }
    if (action === 'set_character' && this.isOnlineGuest && character) {
      this.setPlayerCharacter(character);
      return;
    }
    if (action === 'set_movement' && this.isOnlineGuest && movementMode) {
      this.setMovementMode(movementMode);
      return;
    }
    if (!isHost || this.isOnlineGuest) return;
    if(this.phase!=='lobby' && this.phase!=='setup' &&
      ['set_mode','set_ruleset','set_theme','set_target_score','set_difficulty','start'].includes(action)) return;

    switch (action) {
      case 'set_mode':
        if (mode) {
          this.mode = mode;
          this.courtScene.setMode(mode === 'wall_rally' ? 'wall_rally' : 'match');
          if (mode === 'online_1v1') {
            this.ensureHostPeerLink();
            this.courtScene.setCharacter(1, this.playerCharacter);
            this.courtScene.setCharacter(2, this.cpuCharacter);
            this.sendHostState();
          }
          this.broadcastState();
          this.overlayDirty = true;
        }
        break;
      case 'set_difficulty':
        if (difficulty) {
          this.difficulty = difficulty;
          this.broadcastState();
          this.overlayDirty = true;
        }
        break;
      case 'set_character':
        if (character) this.setPlayerCharacter(character);
        break;
      case 'set_target_score':
        if (targetScore) this.setTargetScore(targetScore);
        break;
      case 'set_ruleset':
        if (ruleset) this.setRuleset(ruleset);
        break;
      case 'set_theme':
        if (theme) this.setTheme(theme);
        break;
      case 'set_movement':
        if (movementMode) this.setMovementMode(movementMode);
        break;
      case 'arm_super':
        this.toggleArmSuper();
        break;
      case 'start':
      case 'rematch':
      case 'restart':
        this.startSelectedMode();
        break;
      case 'quit':
        this.guestReady=this.p1Ready=false;
        this.phase = 'lobby';
        this.ball.active = false;
        this.bumpRally();
        this.courtScene.setMode('match');
        this.courtScene.setRuleset(this.ruleset);
        this.courtScene.setKitchenHighlight(false);
        this.courtScene.clearTrajectoryArc();
        this.broadcastState();
        if (this.mode === 'online_1v1') {
          this.sendHostBallEvent('clear');
          this.sendHostState();
        }
        this.overlayDirty = true;
        this.hudStateDirty = true;
        break;
      case 'tutorial_start':
        this.startTutorial(0);
        break;
      case 'tutorial_prev':
        if (this.phase === 'tutorial') this.selectTutorialLesson(this.tutorialIndex - 1);
        break;
      case 'tutorial_next':
        if (this.phase === 'tutorial') this.selectTutorialLesson(this.tutorialIndex + 1);
        break;
      case 'tutorial_try':
        if (this.phase === 'tutorial') this.toggleTutorialPractice(!this.tutorialPracticing);
        break;
      case 'test_lab_start':
        this.startTestLab();
        break;
      case 'test_lab_feed':
        if (this.phase === 'test_lab') this.feedTestLabBall();
        break;
    }
  }

  private statsPanel?:HTMLOutputElement;
  private statsSince=0;
  private statsFrames=0;
  private slowFrameCount=0;
  private worstFrameMs=0;
  private lastMotionReading='';
  private nextEnergyCheck=0;
  private sentEnergy=-1;

  private toggleNetwork() {
    if(this.statsPanel) {this.statsPanel.remove();this.statsPanel=undefined;return;}
    this.statsPanel=document.createElement('output');
    this.statsPanel.className='network-stats';
    this.statsPanel.textContent='Measuring connection…';
    this.statsPanel.onclick=()=>this.toggleNetwork();
    document.body.append(this.statsPanel);
    this.slowFrameCount=this.worstFrameMs=0;
    this.statsSince=performance.now();
    this.statsFrames=0;
  }

  private updateNetwork(now:number) {
    if(this.statsPanel) {
      this.statsFrames++;
      const elapsed=now-this.lastFrameMs;
      if(elapsed>22) this.slowFrameCount++;
      this.worstFrameMs=Math.max(elapsed,this.worstFrameMs);
      if(now-this.statsSince>=600) {
        const fps=Math.round(1000*this.statsFrames/(now-this.statsSince));
        const pacing=((now-this.statsSince)/this.statsFrames).toFixed(1)+' ms avg · '+
          Math.round(this.worstFrameMs)+' ms worst · '+Math.round(this.slowFrameCount*100/this.statsFrames)+'% over 22 ms';
        this.slowFrameCount=this.worstFrameMs=this.statsFrames=0;
        this.statsSince=now;
        const duo=this.doubles?.networkStats;
        const peer=this.getPeerBadgeInfo().text;
        const link=this.getLinkBadgeInfo();
        const phone=link.isP2p ? link.text : link.text ? 'WS via server' : 'unpaired';
        const server='Server '+(this.transport.rttMs||'–')+' ms';
        const game=duo ? 'Doubles · server snapshots' : peer ? 'Opponent '+peer : 'Local simulation';
        const path='Phone '+phone+' · '+server+'\n'+game;
        const feed=duo ? ` · buffer ${Math.round(1000*duo.buffer)} ms` :
          this.isOnlineGuest && this.lastSnapshotArrival ? ` · snapshot age ${Math.round(performance.now()-this.lastSnapshotArrival)} ms` : '';
        const jitter=duo?.jitter??(this.isOnlineGuest?this.guestTiming.jitter:undefined);
        this.statsPanel.textContent=`${fps} FPS · ${this.courtScene.qualityLabel}\n${pacing}\n${path}${jitter===undefined?'':' · jitter '+Math.round(jitter*1000)+' ms'}${feed}${this.lastMotionReading?'\n'+this.lastMotionReading:''} · N to close`;
      }
    }
    if(now<this.nextEnergyCheck) return;
    this.nextEnergyCheck=now+500;
    if(!this.players.some(p=>p.connected)) return;
    const energy=this.doubles ? this.doubles.localEnergy :
      this.phase==='match'?this.energyLevels()[this.isOnlineGuest?1:0]:undefined;
    if(energy!==undefined && energy!==this.sentEnergy) {
      this.sentEnergy=energy;
      this.broadcastState();
    }
  }

  private bindInputs(): void {
    this.overlayRoot.addEventListener('change',e=>{
      if(e.target instanceof HTMLSelectElement && e.target.matches('[data-graphics]'))
        this.courtScene.chooseGraphics(e.target.value);
    });
    this.overlayRoot.addEventListener('click',e=>{
      if((e.target as HTMLElement).closest('[data-network]')) this.toggleNetwork();
    });
    window.addEventListener('pointerdown', () => this.audio.unlock(), { passive: true });
    window.addEventListener('keydown', (ev) => {
      this.audio.unlock();
      if (ev.repeat || document.querySelector('dialog[open]')) return;
      if(ev.target instanceof HTMLInputElement) {
        if(ev.code==='Enter') {
          if(this.doubles) this.doubles.action('join');
          else if(ev.target.id==='join-code-input') {ev.target.blur(); this.joinOnlineMatch(ev.target.value);}
        }
        return;
      }
      if(ev.code==='KeyN' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        this.toggleNetwork();
        return;
      }
      this.keysDown.add(ev.code);
      if(this.doubles && (ev.code==='KeyP'||ev.code==='Escape')) {
        this.doubles.action('pause');
        return;
      }

      if (ev.code === 'KeyP' || ev.code === 'Escape') {
        if (this.isOnlineGuest) {
          if (this.phase === 'match') {
            this.peerLink?.send({ type: 'guest_action', action: 'pause' });
          } else if (this.phase === 'paused') {
            this.peerLink?.send({ type: 'guest_action', action: 'resume' });
          }
          return;
        }
        if (this.phase === 'tutorial') {
          this.guestReady=this.p1Ready=false;
          this.phase = 'lobby';
          this.ball.active = false;
          this.courtScene.setKitchenHighlight(false);
          this.courtScene.clearTrajectoryArc();
          this.broadcastState();
          this.overlayDirty = true;
          this.hudStateDirty = true;
          return;
        }
        if (this.phase === 'match' || this.phase === 'wall_rally') {
          this.phaseBeforePause = this.phase;
          this.phase = 'paused';
          this.pausedByDisconnect = false;
          this.broadcastState();
          if (this.mode === 'online_1v1') this.sendHostState();
          this.overlayDirty = true;
        } else if (this.phase === 'paused') {
          this.phase = this.phaseBeforePause;
          this.pausedByDisconnect = false;
          this.broadcastState();
          if (this.mode === 'online_1v1') this.sendHostState();
          this.overlayDirty = true;
        }
        return;
      }

      if (ev.code === 'ArrowLeft' && this.phase === 'tutorial' && !this.tutorialPracticing) {
        this.selectTutorialLesson(this.tutorialIndex - 1);
        return;
      }
      if (ev.code === 'ArrowRight' && this.phase === 'tutorial' && !this.tutorialPracticing) {
        this.selectTutorialLesson(this.tutorialIndex + 1);
        return;
      }

      if (ev.code === 'KeyF' && (this.phase === 'match' || this.phase === 'wall_rally')) {
        this.toggleArmSuper();
        return;
      }

      if (ev.code === 'Space' || ev.code === 'KeyR' || ev.code === 'KeyZ' || ev.code === 'KeyX' || ev.code === 'KeyC' || ev.code === 'KeyV' || ev.code === 'KeyB' || ev.code === 'KeyE' || ev.code === 'KeyQ') {
        if (this.doubles || this.phase === 'match' || this.phase === 'wall_rally' || this.phase === 'tutorial' || this.phase === 'test_lab') {
          ev.preventDefault();
          const keyHintMap: Record<string, ShotHint> = {
            KeyZ: 'topspin',
            KeyX: 'slice',
            KeyC: 'drop',
            KeyV: 'volley',
            KeyB: 'bandeja',
            KeyE: 'lob',
            KeyQ: 'smash',
          };
          this.triggerKeyboardSwing(keyHintMap[ev.code], ev.code === 'KeyR');
        }
      }
    });

    window.addEventListener('keyup', (ev) => {
      this.keysDown.delete(ev.code);
    });
    window.addEventListener('blur', () => {
      this.keysDown.clear();
      if (this.isOnlineGuest) this.syncGuestMoveToHost();
    });
  }

  private triggerKeyboardSwing(explicitHint?: ShotHint, hardDrive = false): void {
    const left = this.keysDown.has('ArrowLeft') || this.keysDown.has('KeyA');
    const right = this.keysDown.has('ArrowRight') || this.keysDown.has('KeyD');
    const up = this.keysDown.has('ArrowUp');
    const down = this.keysDown.has('ArrowDown');
    const soft = this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight');

    const aimX = left && !right ? -1 : right && !left ? 1 : 0;
    let shotHint: ShotHint = explicitHint ?? 'auto';
    if (shotHint === 'auto') {
      if (soft) shotHint = Math.abs(this.isOnlineGuest ? this.p2Pos.z : this.p1Pos.z) <= GAME_CONFIG.hitting.dinkMaxDistFromNet ? 'dink' : 'drop';
      else if (up && !down) shotHint = 'lob';
      else if (down && !up) shotHint = 'smash';
    }

    if (hardDrive) shotHint = powerDrive.shotHint;
    const { lift, power } = hardDrive ? powerDrive : shotPresets[shotHint];

    this.kbSeq += 1;
    const now = performance.now();
    const swingEvt: SwingEvent = {
      seq: this.kbSeq,
      time: now,
      strikeTime: now,
      emitTime: now,
      power,
      side: aimX < 0 ? 'backhand' : 'forehand',
      aimX,
      faceAngle: aimX,
      lift,
      faceYaw: 0,
      spinIntent: 0,
      aimConfidence: 1,
      shotHint,
      source: 'keyboard',
    };
    if (this.isOnlineGuest) {
      if (!this.acceptIncomingSwing(swingEvt, 2)) return;
      this.sendGuestSwing(swingEvt, 0, aimX);
      return;
    }
    this.handleHumanSwing(swingEvt, 0, aimX);
  }

  private requestNextGame(slot:PlayerSlot) {
    if(this.phase!=='result' || this.mode!=='online_1v1') return;
    if(this.isOnlineGuest) {
      this.peerLink?.send({type:'guest_action',action:'rematch'});
      return;
    }
    if(!this.guestConnected) return;
    if(slot===1) this.p1Ready=true;
    else this.guestReady=true;
    if(this.p1Ready && this.guestReady) this.startSelectedMode();
    else {this.sendHostState();this.broadcastState();this.overlayDirty=true;}
  }

  private startSelectedMode(): void {
    if(this.mode==='online_1v1'){
      if(this.isOnlineGuest || !this.guestConnected || !this.guestReady) return;
      if(this.phase==='result' ? !this.p1Ready : this.phase!=='lobby' && this.phase!=='setup') return;
      this.guestReady=this.p1Ready=false;
    } else this.courtScene.setGear(defaultGear,2);
    if (this.mode !== 'online_1v1' || this.phase === 'lobby' || this.phase === 'setup' ||
        seriesWon(this.bestOf,this.series.p1,this.series.p2)) this.series = { p1: 0, p2: 0 };
    if(this.phase!=='result' || this.mode!=='online_1v1') this.encounter=undefined;
    this.audio.unlock();
    this.courtScene.setMode(this.mode === 'wall_rally' ? 'wall_rally' : 'match');
    this.courtScene.setRuleset(this.ruleset);
    this.courtScene.setTheme(this.theme);
    this.syncArenaScoreboard();
    this.courtScene.setKitchenHighlight(false);
    this.courtScene.clearTrajectoryArc();
    this.resetMatchStats();
    this.analysis=new MatchAnalysis();
    this.stamina=this.mode==='wall_rally' ? undefined :
      {1:new Stamina(this.playerCharacter),2:new Stamina(this.cpuCharacter)};
    this.faultBanner = '';
    this.faultBannerTimerMs = 0;
    this.shotPopupText = '';
    this.shotPopupTimerMs = 0;
    this.serveWarningText = '';
    this.serveWarningTimerMs = 0;
    this.pointResetTimerMs = 0;
    this.pausedByDisconnect = false;

    this.bumpRally();
    if (this.mode === 'wall_rally') {
      this.phase = 'wall_rally';
      this.wallRallyCount = 0;
      this.wallBouncesSinceHit = 0;
      this.wallHitWallThisShot = false;
      this.p1Pos = { x: 0, y: 0, z: GAME_CONFIG.wallRally.playerZ };
      this.phoneMoveDir = 0;
      this.assistedTargetZ = this.p1Pos.z;
      this.ball.active = false;
      this.wallNeedsFeed = true;
      this.wallFeedTimerMs = 500;
    } else {
      this.phase = 'match';
      this.introEnd=showLineup([this.playerCharacter],[this.cpuCharacter],introDurationMs,this.ruleset==='padel_walls');
      const opener = (this.series.p1 + this.series.p2) % 2 ? 2 : 1;
      this.rules = createRulesState(opener, this.targetScore);
      this.ball.active = false;
      this.phoneMoveDir = 0;
      this.p2MoveDir = 0;
      this.positionAvatarsForServe();
      this.cpuServeDelayMs = 1000;
    }

    if (this.phase === 'match') {
      this.record.begin({
        online: this.mode === 'online_1v1', target: this.targetScore, theme: this.theme,
        ruleset: this.ruleset, difficulty: this.difficulty, player: this.playerCharacter,
        opponent: this.cpuCharacter, room: this.roomCode, screenToken: this.screenToken,
      });
      this.triggerCallout(this.commentary.opening(
        performance.now(), this.commentatorName(this.rules.server), this.commentatorName(this.rules.server === 1 ? 2 : 1), this.targetScore,
        this.mode==='online_1v1' ? this.encounter : previousCpu(this.cpuCharacter,this.difficulty),
      ));
    }
    this.broadcastState();
    if (!this.isOnlineGuest && this.mode === 'online_1v1') {
      this.sendHostBallEvent('clear');
      this.sendHostState();
    }
    this.syncArenaScoreboard();
    this.overlayDirty = true;
    this.hudStateDirty = true;
  }

  private footwork?:[Footwork,Footwork];
  private positionAvatarsForServe(): void {
    this.footwork?.forEach(stride=>stride.reset());
    this.serveSeconds = GAME_CONFIG.rules.serveSeconds;
    this.advancing1 = this.advancing2 = false;
    const serveSpot = getServeSpot(this.rules);
    if (this.rules.server === 1) {
      this.p1Pos = { ...serveSpot };
      const returnSignX = serveSpot.x > 0 ? -1 : 1;
      this.p2Pos = {
        x: returnSignX * (GAME_CONFIG.court.halfWidth * 0.52),
        y: 0,
        z: -(GAME_CONFIG.court.halfLength - 0.15),
      };
    } else {
      this.p2Pos = { ...serveSpot };
      const returnSignX = serveSpot.x > 0 ? -1 : 1;
      this.p1Pos = {
        x: returnSignX * (GAME_CONFIG.court.halfWidth * 0.52),
        y: 0,
        z: GAME_CONFIG.court.halfLength - 0.15,
      };
    }
    this.assistedTargetZ = this.p1Pos.z;
    this.p2AssistedTargetZ = this.p2Pos.z;
  }

  private handleHumanSwing(swing: SwingEvent, rttMs: number, aimOverrideX?: number): void {
    if(this.doubles) return this.doubles.swing(swing);
    if (this.phase === 'paused' || this.phase === 'result' || this.phase === 'lobby' || this.phase === 'setup') {
      return;
    }

    if (this.phase === 'test_lab') {
      this.handleTestLabSwing(swing, rttMs, aimOverrideX);
      return;
    }

    if (this.phase === 'tutorial') {
      this.handleTutorialSwing(swing, rttMs, aimOverrideX);
      return;
    }

    if (this.phase === 'wall_rally') {
      this.handleWallRallySwing(swing, rttMs, aimOverrideX);
      return;
    }

    this.handleMatchSwing(1, swing, rttMs, aimOverrideX);
  }

  private handleMatchSwing(
    slot: PlayerSlot,
    swing: SwingEvent,
    rttMs: number,
    aimOverrideX?: number,
    buffered = false,
  ): void {
    if (this.phase !== 'match' || remainingIntro(this.introEnd) || this.pointResetTimerMs > 0 || this.rules.winner) return;
    const isP1 = slot === 1;
    const avatarPos = isP1 ? this.p1Pos : this.p2Pos;
    const oppDirSign = isP1 ? 1 : -1;
    const charId = isP1 ? this.playerCharacter : this.cpuCharacter;
    const profile = this.getCharProfile(charId);
    const labelPrefix = this.mode === 'online_1v1' ? `P${slot} · ` : '';

    // 1. Serving
    if (this.rules.awaitingServe && this.rules.server === slot) {
      const attempt = checkServeAttempt(slot, avatarPos.z, swing.lift, this.ruleset !== 'padel_walls',
        {x:avatarPos.x, side:getServeSide(this.rules)});
      if (!attempt.ok) {
        this.applyPointOutcome(awardFault(this.rules, slot, attempt.reason));
        return;
      }
      if (attempt.warning && isP1) {
        this.serveWarningText = attempt.warning;
        this.serveWarningTimerMs = 2000;
      }

      const handSign = swing.side === 'forehand' ? 1 : -1;
      const startPos: Vec3 = {
        x: avatarPos.x + handSign * oppDirSign * 0.28,
        y: 0.92,
        z: avatarPos.z - oppDirSign * 0.25,
      };
      this.ball.pos = { ...startPos };
      this.prevBallPos = { ...startPos };
      this.ball.active = true;

      const planned = planShot({
        hitter: slot,
        ballPos: startPos,
        swing: { ...swing, power: Math.max(GAME_CONFIG.hitting.serveMinPower, swing.power) },
        timingOffsetMs: 0,
        rttMs,
        isServe: true,
        serveSide: getServeSide(this.rules),
        aimOverrideX,
        isCpu: false,
        glassWalls: this.ruleset === 'padel_walls',
      });

      this.ball.vel = { ...planned.velocity };
      this.ball.topspin = planned.topspin;
      this.ball.sidespin = planned.sidespin;
      this.bumpBallFlight();
      recordServe(this.rules);
      this.stamina?.[slot].contact(swing.power);
      this.analysis?.hit(slot===1?0:2,'serve',false,Math.round(Math.hypot(this.ball.vel.x,this.ball.vel.y,this.ball.vel.z)*3.6));
      this.commentary.shot(performance.now(), '', 'serve');
      this.cpuMoveDelayMs = GAME_CONFIG.ai[this.difficulty].reactionDelayMs;
      this.courtScene.setShotColor('serve',slot);
      this.courtScene.triggerSwingAnim(slot, swing.side, 'serve', this.ball.pos);
      this.audio.playPaddleHit(swing.power, 'serve');
      this.courtScene.spawnBurst(startPos, SHOT_COLORS.serve, 12, 3.0);
      const popup = `${labelPrefix}SERVE`;
      this.showShotPopup(popup, 'perfect');
      this.sendPlayerFeedback(slot, 'hit', 'serve', 'PERFECT', undefined, swing.power);
      if (this.mode === 'online_1v1') {
        this.sendHostBallEvent('serve', {
          hitter: slot,
          shotType: 'serve',
          timing: 'PERFECT',
          swingSide: swing.side,
          popupText: popup,
          popupClass: 'perfect',
        });
        this.sendHostState();
      }
      this.broadcastState();
      this.hudStateDirty = true;
      return;
    }

    // 2. Rally return swing
    if (!this.ball.active || this.rules.lastHitter === slot) return;

    const live = { avatarPos, ballPos:this.ball.pos, ballVel:this.ball.vel, usedHistory:true };
    let snap = buffered ? live : this.resolveStrikeSnapshot(swing, rttMs, slot);
    const timingRtt = snap.usedHistory ? 0 : rttMs;
    let timingInfo = this.measureTimingToAvatar(snap.avatarPos, slot, timingRtt, snap.ballPos, snap.ballVel);
    // A latency estimate can place the swing before contact. Check the live
    // pose before queuing or missing, using normal reach and no extra allowance.
    // A valid older pose must not let an exhausted player return a ball
    // that is now well outside the visible paddle arc.
    const reach=this.stamina?.[slot].reachFactor??1;
    const staleContact=reach<1 && Math.hypot(this.ball.pos.x-avatarPos.x,this.ball.pos.z-avatarPos.z)>1.95*reach;
    if (!buffered && snap.usedHistory && (staleContact || !timingInfo.valid || snap.ballPos.z*oppDirSign<=0)) {
      snap=live;
      timingInfo=this.measureTimingToAvatar(avatarPos,slot,0);
    }
    if (!timingInfo.valid || snap.ballPos.z * oppDirSign <= 0 || this.ball.pos.z * oppDirSign <= 0) {
      // Swing input buffer bound strictly to current rallyId & ballFlightId.
      const stillApproaching =
        this.ball.vel.z * oppDirSign > 0.3 &&
        (avatarPos.z - this.ball.pos.z) * oppDirSign > 0;
      if (stillApproaching && Math.hypot(avatarPos.x-this.ball.pos.x,avatarPos.z-this.ball.pos.z)
          < 2.05*(this.stamina?.[slot].reachFactor??1)) {
        const entry = {
          swing,
          rttMs,
          aimOverrideX,
          expiresAtMs: performance.now() + GAME_CONFIG.hitting.swingBufferMs,
          rallyId: this.rallyId,
          ballFlightId: this.ballFlightId,
        };
        if (isP1) this.bufferedSwing = entry;
        else this.p2BufferedSwing = entry;
        return;
      }
      this.courtScene.triggerSwingAnim(slot, swing.side, 'drive');
      if (isP1) this.showShotPopup('MISS', 'miss');
      this.sendPlayerFeedback(slot, 'miss', undefined, 'MISS', 'Swung outside timing window');
      return;
    }
    if (isP1) this.bufferedSwing = null;
    else this.p2BufferedSwing = null;

    const isVolley = !this.rules.bouncedInOpponentHalf;
    // Buffer slightly-early swings on serve/return while the ball is still falling toward its required bounce!
    if (isVolley && this.rules.shotCountInRally <= 2) {
      const entry = {
        swing,
        rttMs,
        aimOverrideX,
        expiresAtMs: performance.now() + GAME_CONFIG.hitting.swingBufferMs,
        rallyId: this.rallyId,
        ballFlightId: this.ballFlightId,
      };
      if (isP1) this.bufferedSwing = entry;
      else this.p2BufferedSwing = entry;
      return;
    }

    const atStrike = checkHitLegality(this.rules, slot, snap.avatarPos.z, !isVolley);
    const legality = atStrike.ok ? checkHitLegality(this.rules, slot, avatarPos.z, !isVolley) : atStrike;
    if (!legality.ok) {
      this.courtScene.triggerSwingAnim(slot, swing.side, 'drive');
      this.applyPointOutcome(awardFault(this.rules, slot, legality.reason));
      return;
    }

    const curCharge = isP1 ? this.superCharge : this.p2SuperCharge;
    const curArmed = isP1 ? this.superArmed : this.p2SuperArmed;
    const useSuper =
      (curArmed || Boolean(swing.superShot)) &&
      curCharge >= GAME_CONFIG.superShot.maxCharge;

    const planned = planShot({
      hitter: slot,
      ballPos: { ...this.ball.pos },
      swing: useSuper ? { ...swing, power: 0.98 } : swing,
      timingOffsetMs: timingInfo.offsetMs,
      rttMs: timingRtt,
      isVolley,
      aimOverrideX,
      characterStats: profile,
      superShot: useSuper,
      isCpu: false,
      glassWalls: this.ruleset === 'padel_walls',
    });

    this.ball.vel = { ...planned.velocity };
    this.ball.topspin = planned.topspin;
    this.ball.sidespin = planned.sidespin;
    this.bumpBallFlight();
    this.momentum.contact(slot, isVolley, isP1 ? this.advancing1 : this.advancing2);
    recordLegalHit(this.rules, slot);
    this.stamina?.[slot].contact(swing.power,planned.shotType,planned.timingLabel==='PERFECT');
    if(isP1 && this.mode==='match' && isInBounds(planned.target.x,planned.target.z))
      (this.opponentRead ??= new OpponentRead()).observe(planned.target,this.difficulty);
    this.cpuMoveDelayMs = GAME_CONFIG.ai[this.difficulty].reactionDelayMs;

    const speedKmh = Math.round(Math.hypot(planned.velocity.x, planned.velocity.y, planned.velocity.z) * 3.6);
    this.analysis?.hit(slot===1?0:2,planned.shotType,planned.timingLabel==='PERFECT',speedKmh);
    if(planned.shotType==='smash'){
      if(isP1) this.smash1=Math.max(this.smash1||0,speedKmh);
      else this.smash2=Math.max(this.smash2||0,speedKmh);
    }
    if (isP1) {
      this.matchStats.p1Hits += 1;
      if (planned.timingLabel === 'PERFECT') this.matchStats.p1PerfectHits += 1;
    } else {
      this.p2Hits += 1;
      if (planned.timingLabel === 'PERFECT') this.p2PerfectHits += 1;
    }
    this.matchStats.fastestShotKmh = Math.max(this.matchStats.fastestShotKmh, speedKmh);
    this.matchStats.shotCounts[planned.shotType] = (this.matchStats.shotCounts[planned.shotType] ?? 0) + 1;

    let popupText = `${labelPrefix}${planned.timingLabel} · ${planned.shotType.toUpperCase()} · ${speedKmh} km/h`;
    let popupClass = planned.timingLabel.toLowerCase();

    if (useSuper) {
      if (isP1) {
        this.superCharge = 0;
        this.superArmed = false;
      } else {
        this.p2SuperCharge = 0;
        this.p2SuperArmed = false;
      }
      this.courtScene.setCustomTrailColor(profile.accentColor,slot);
      this.courtScene.triggerSwingAnim(slot, swing.side, planned.shotType, this.ball.pos);
      this.courtScene.spawnBurst(this.ball.pos, '#ffffff', 28, 6.4);
      this.courtScene.spawnBurst(this.ball.pos, profile.accentColor, 20, 5.2);
      this.audio.playSuperShot();
      this.courtScene.triggerShake(0.32);
      popupText = `⚡ ${labelPrefix}${profile.superName.toUpperCase()} · ${speedKmh} km/h!`;
      popupClass = 'perfect';
      this.showShotPopup(popupText, popupClass);

    } else {
      const gain =
        planned.timingLabel === 'PERFECT'
          ? GAME_CONFIG.superShot.chargeOnPerfect
          : GAME_CONFIG.superShot.chargeOnHit;
      const nextCharge = Math.min(GAME_CONFIG.superShot.maxCharge, curCharge + gain);
      if (isP1) this.superCharge = nextCharge;
      else this.p2SuperCharge = nextCharge;
      this.courtScene.setShotColor(planned.shotType,slot);
      this.courtScene.triggerSwingAnim(slot, swing.side, planned.shotType, this.ball.pos);
      this.triggerHitJuice(planned.shotType, swing.power, planned.timingLabel, speedKmh);
    }

    if(planned.timingLabel==='PERFECT') {
      this.courtScene.sweetSpot(this.ball.pos);
      this.audio.playSweetSpot();
    }
    if(!useSuper && planned.timingLabel==='PERFECT') {
      popupText=labelPrefix+'SWEET SPOT · '+planned.shotType.toUpperCase();
      this.showShotPopup(popupText,'perfect');
    }
    this.triggerCallout(this.commentary.shot(
      performance.now(), this.commentatorName(slot), planned.shotType, speedKmh, useSuper ? profile.superName : undefined,
    ));
    // On-fire rally FX
    if (this.rules.rallyCount >= GAME_CONFIG.juices.blazingThreshold) {
      this.courtScene.setFireLevel(2);
    } else if (this.rules.rallyCount >= GAME_CONFIG.juices.onFireThreshold) {
      this.courtScene.setFireLevel(1);
    }

    this.sendPlayerFeedback(slot, 'hit', planned.shotType, planned.timingLabel,
      planned.timingLabel==='PERFECT'?'Sweet spot':`${speedKmh} km/h`, swing.power,useSuper);
    if (this.mode === 'online_1v1') {
      this.sendHostBallEvent('hit', {
        hitter: slot,
        shotType: planned.shotType,
        timing: planned.timingLabel,
        swingSide: swing.side,
        speedKmh,
        superShot: useSuper,
        popupText,
        popupClass,
      });
      this.sendHostState();
    }
    this.broadcastState();
    this.hudStateDirty = true;
  }

  private handleWallRallySwing(swing: SwingEvent, rttMs: number, aimOverrideX?: number, buffered = false): void {
    if (!this.ball.active) {
      this.feedWallBall();
      return;
    }
    if (this.ball.vel.z <= 0) return;
    const snap = buffered
      ? { avatarPos: this.p1Pos, ballPos: this.ball.pos, ballVel: this.ball.vel, usedHistory: true }
      : this.resolveStrikeSnapshot(swing, rttMs, 1);
    const timingRtt = snap.usedHistory ? 0 : rttMs;
    const timingInfo = this.measureTimingToAvatar(snap.avatarPos, 1, timingRtt, snap.ballPos, snap.ballVel);
    if (!timingInfo.valid) {
      const stillApproaching = this.ball.vel.z > 0.3 && this.ball.pos.z < this.p1Pos.z;
      if (stillApproaching && Math.hypot(this.p1Pos.x-this.ball.pos.x,this.p1Pos.z-this.ball.pos.z)<2.05) {
        this.bufferedSwing = {
          swing,
          rttMs,
          aimOverrideX,
          expiresAtMs: performance.now() + GAME_CONFIG.hitting.swingBufferMs,
          rallyId: this.rallyId,
          ballFlightId: this.ballFlightId,
        };
        return;
      }
      this.courtScene.triggerSwingAnim(1, swing.side, 'drive');
      this.showShotPopup('MISS', 'miss');
      this.sendFeedback(1, 'miss', undefined, 'MISS', 'Too early or too late');
      return;
    }
    this.clearBufferedSwing();

    // Unified wall shot planning reuses the EXACT same aimX, classification, and decoupled spin as Match mode!
    const planned = planWallShot({
      ballPos: { ...this.ball.pos },
      swing,
      timingOffsetMs: timingInfo.offsetMs,
      rttMs: timingRtt,
      aimOverrideX,
      characterStats: this.getCharProfile(this.playerCharacter),
      wallZ: GAME_CONFIG.wallRally.wallZ,
    });

    this.ball.vel = { ...planned.velocity };
    this.ball.topspin = planned.topspin;
    this.ball.sidespin = planned.sidespin;
    this.bumpBallFlight();
    this.wallBouncesSinceHit = 0;
    this.wallHitWallThisShot = false;
    this.wallRallyCount += 1;
    this.triggerCallout(this.commentary.wall(performance.now(), this.wallRallyCount, this.bestWallRally));
    if (this.wallRallyCount > this.bestWallRally) this.bestWallRally = this.wallRallyCount;

    const speedKmh = Math.round(Math.hypot(planned.velocity.x, planned.velocity.y, planned.velocity.z) * 3.6);
    this.courtScene.setShotColor(planned.shotType);
    this.courtScene.triggerSwingAnim(1, swing.side, planned.shotType, this.ball.pos);
    this.triggerHitJuice(planned.shotType, swing.power, timingInfo.label, speedKmh);
    this.sendFeedback(1, 'hit', planned.shotType, timingInfo.label, `${speedKmh} km/h`, swing.power);
    this.broadcastState();
    this.hudStateDirty = true;
  }

  private feedWallBall(): void {
    const wCfg = GAME_CONFIG.wallRally;
    this.ball.pos = { x: (Math.random() - 0.5) * 1.4, y: wCfg.feedHeight, z: wCfg.wallZ + 0.5 };
    Object.assign(this.prevBallPos,this.ball.pos);
    this.ball.vel = {
      x: -this.ball.pos.x * 0.16,
      y: 2.35,
      z: 6.2,
    };
    this.ball.topspin = 0;
    this.ball.sidespin = 0;
    this.ball.active = true;
    this.bumpBallFlight();
    this.wallBouncesSinceHit = 0;
    this.wallHitWallThisShot = true;
    this.wallNeedsFeed = false;
    this.showShotPopup('RALLY!', 'perfect');
  }

  private measureTimingToAvatar(
    avatarPos: Vec3,
    slot: PlayerSlot,
    rttMs: number,
    ballPos: Vec3 = this.ball.pos,
    ballVel: Vec3 = this.ball.vel,
  ): { valid: boolean; offsetMs: number; label: TimingLabel } {
    const h = GAME_CONFIG.hitting;
    // Height reach check prevents hitting unreachable balls overhead or buried underground.
    if (ballPos.y < h.minContactHeightM || ballPos.y > h.maxContactHeightM) {
      return { valid: false, offsetMs: 999, label: 'MISS' };
    }

    const zSign = slot === 1 ? 1 : -1;
    const distZ = (avatarPos.z - ballPos.z) * zSign; // > 0 means approaching
    const dx = Math.abs(ballPos.x - avatarPos.x);
    // Neither favorable timing nor latency can extend the paddle.
    const reach=this.stamina?.[slot].reachFactor??1;
    if(Math.hypot(dx/h.playerReachX,distZ/h.playerReachZ)>reach || distZ<-.78*reach)
      return {valid:false,offsetMs:999,label:'MISS'};
    const vzToward = ballVel.z * zSign;

    // Require ball to be approaching or right beside player (do not hit ball flying briskly away!).
    if (vzToward < -1.2 && distZ < -0.75) {
      return { valid: false, offsetMs: 999, label: 'MISS' };
    }

    if (dx <= h.playerReachX && Math.abs(distZ) <= 1.25 && ballPos.y <= h.maxContactHeightM) {
      const approxOffset = Math.max(-140, Math.min(140, -distZ * 95));
      const label: TimingLabel = Math.abs(distZ) < 0.52 ? 'PERFECT' : distZ > 0 ? 'EARLY' : 'LATE';
      return { valid: true, offsetMs: approxOffset, label };
    }

    let offsetMs = 0;
    if (Math.abs(vzToward) > 0.5) {
      const timeToReachSec = distZ / vzToward;
      offsetMs = -timeToReachSec * 1000;
    } else {
      offsetMs = 0;
    }


    const evalRes = evaluateTiming(
      offsetMs,
      rttMs + this.getCharProfile(slot === 1 ? this.playerCharacter : this.cpuCharacter).timingBonusMs,
    );
    return { valid: evalRes.valid, offsetMs, label: evalRes.label };
  }

  private triggerHitJuice(shot: ShotType, power: number, timing: TimingLabel, speedKmh = 0): void {
    this.audio.playPaddleHit(power, shot);
    const shotColor = SHOT_COLORS[shot];
    this.courtScene.spawnBurst(
      this.ball.pos,
      shotColor,
      shot === 'smash' ? 22 : shot === 'topspin' || shot === 'slice' || shot === 'bandeja' ? 14 : 10,
      shot === 'smash' ? 5.6 : 3.4,
    );
    // Keep the camera steady during rallies. Regular hits use sound and particles.
    const labelCls = timing.toLowerCase();
    const speedTag = speedKmh > 0 ? ` · ${speedKmh} km/h` : ` · ${Math.round(power * 100)}%`;
    this.showShotPopup(`${timing} · ${shot.toUpperCase()}${speedTag}`, labelCls);
  }

  private showShotPopup(text: string, cssClass: string): void {
    this.shotPopupText = text;
    this.shotPopupClass = cssClass;
    this.shotPopupTimerMs = GAME_CONFIG.visuals.hitFeedbackDurationMs;
    this.hudStateDirty = true;
  }

  private applyPointOutcome(outcome: PointOutcome, landing?:Vec3): void {
    this.analysis?.endRally();
    this.stamina?.[1].endRally();
    this.stamina?.[2].endRally();
    this.ball.active = false;
    this.bumpRally();
    this.courtScene.setFireLevel(0);

    const p1Desc = describePointOutcome(outcome, 1);
    const p2Desc = describePointOutcome(outcome, 2);
    this.pointBannerHeadline = p1Desc.headline;
    this.pointBannerTone = p1Desc.tone;
    this.faultBanner = p1Desc.detail;
    this.faultBannerTimerMs = this.quickCpu ? 1050 : GAME_CONFIG.visuals.faultBannerDurationMs;

    const p1Won = outcome.winner === 1;
    if (p1Desc.tone === 'fault') {
      this.audio.playFault();
      setTimeout(() => {
        if (this.phase === 'match' || this.phase === 'result') {
          if(outcome.scored) this.audio.playPoint(false);
        }
      }, 180);
    } else {
      if(outcome.scored) this.audio.playPoint(true);
    }

    this.courtScene.triggerCrowdCheer(this.rules.winner ? 1.0 : 0.85);
    this.syncArenaScoreboard();
    if (p1Won) {
      this.matchStats.p1Winners += 1;
      this.superCharge = Math.min(
        GAME_CONFIG.superShot.maxCharge,
        this.superCharge + GAME_CONFIG.superShot.chargeOnPointWon,
      );
    } else {
      this.p2Winners += 1;
      this.p2SuperCharge = Math.min(
        GAME_CONFIG.superShot.maxCharge,
        this.p2SuperCharge + GAME_CONFIG.superShot.chargeOnPointWon,
      );
    }
    if (outcome.faultBy === 1) {
      this.matchStats.p1Faults += 1;
    } else if (outcome.faultBy === 2) {
      this.p2Faults += 1;
    }

    if (this.rules.winner) this.slowMoTimerMs = GAME_CONFIG.juices.slowMoDurationMs;
    const winnerName = this.commentatorName(outcome.winner);
    const line = this.commentary.point(performance.now(), this.rules, outcome, winnerName);
    this.triggerCallout(line, true);

    this.sendPlayerFeedback(
      1,
      p1Desc.tone === 'fault' ? 'fault' : 'point',
      undefined,
      undefined,
      `${p1Desc.headline} — ${p1Desc.detail}`,
    );
    if (this.mode === 'online_1v1') {
      this.sendPlayerFeedback(
        2,
        p2Desc.tone === 'fault' ? 'fault' : 'point',
        undefined,
        undefined,
        `${p2Desc.headline} — ${p2Desc.detail}`,
      );
      this.sendHostBallEvent('point', {
        landing,
        winner: outcome.winner,
        faultBy: outcome.faultBy,
        scored: outcome.scored,
        reason: outcome.reason,
      });
    }

    if (this.rules.winner) {
      if (this.mode === 'online_1v1') this.series[this.rules.winner === 1 ? 'p1' : 'p2']++;
      const last:Encounter={mine:this.rules.p1,theirs:this.rules.p2,series:{...this.series}};
      if(this.mode==='online_1v1') this.encounter=last;
      const resultId=this.record.id;
      void this.record.save({
        p1: this.rules.p1, p2: this.rules.p2, rally: this.rules.longestRally,
        speed: this.matchStats.fastestShotKmh, smash1:this.smash1, smash2:this.smash2, hits1: this.matchStats.p1Hits, hits2: this.p2Hits,
        perfect1: this.matchStats.p1PerfectHits, perfect2: this.p2PerfectHits,
      }, () => {
        this.refreshProgress();
        if(resultId && this.encounter===last) void previousRival(resultId).then(r=>{
          if(r && this.encounter===last) { last.wins=r.wins; last.losses=r.losses; }
        }).catch(()=>{}); // Scores still work offline.
      });
      // Hold brief dramatic slow-motion before showing Result overlay
      setTimeout(() => {
        if (this.rules.winner && this.phase === 'match') {
          this.phase = 'result';
          const resBanner =
            this.mode === 'online_1v1'
              ? `Player ${this.rules.winner} wins!`
              : this.rules.winner === 1
                ? 'You win!'
                : 'AI wins — rematch?';
          this.broadcastState(resBanner);
          if (this.mode === 'online_1v1') this.sendHostState(resBanner);
          this.overlayDirty = true;
          this.hudStateDirty = true;
        }
      }, 650);
      this.broadcastState();
      if (this.mode === 'online_1v1') this.sendHostState(outcome.reason);
      this.hudStateDirty = true;
      return;
    }

    this.pointResetTimerMs = this.quickCpu ? 1100 : GAME_CONFIG.visuals.pointResetDelayMs;
    this.cpuServeDelayMs = this.quickCpu ? 700 : 950;
    this.broadcastState(outcome.reason);
    if (this.mode === 'online_1v1') this.sendHostState(outcome.reason);
    this.hudStateDirty = true;
  }

  private sendPlayerFeedback(
    targetPlayer: PlayerSlot,
    kind: 'hit' | 'miss' | 'fault' | 'point',
    shot?: ShotType,
    timing?: TimingLabel,
    reason?: string,
    power?: number,
    superShot?:boolean,
  ): void {
    if (targetPlayer === 2 && this.mode === 'online_1v1') {
      this.peerLink?.send({
        type: 'host_feedback',
        kind,
        shot,
        timing,
        reason,
        power, superShot,
      });
      return;
    }
    this.sendFeedback(targetPlayer, kind, shot, timing, reason, power,superShot);
  }

  private sendFeedback(
    targetPlayer: PlayerSlot,
    kind: 'hit' | 'miss' | 'fault' | 'point',
    shot?: ShotType,
    timing?: TimingLabel,
    reason?: string,
    power?: number,
    superShot?:boolean,
  ): void {
    const msg: FeedbackMessage = {
      type: 'feedback',
      targetPlayer,
      kind,
      shot,
      timing,
      reason,
      power, superShot,
    };
    if (!this.rtcHub.send(targetPlayer, msg)) {
      this.transport.send(msg);
    }
  }

  private getCurrentLesson(): TutorialLessonSpec {
    return TUTORIAL_LESSONS[this.tutorialIndex] ?? TUTORIAL_LESSONS[0]!;
  }

  private getTutorialSyncInfo(): TutorialSyncInfo | undefined {
    if (this.phase !== 'tutorial') return undefined;
    const lesson = this.getCurrentLesson();
    return {
      index: this.tutorialIndex,
      total: TUTORIAL_LESSONS.length,
      id: lesson.id,
      title: lesson.title,
      phoneCue: lesson.phoneCue,
      shotHint: lesson.shotHint,
      practicing: this.tutorialPracticing,
      completed: this.tutorialCompleted.has(this.tutorialIndex),
    };
  }

  private startTutorial(index = 0): void {
    this.audio.unlock();
    this.phase = 'tutorial';
    this.courtScene.setMode('match');
    this.courtScene.setRuleset('classic');
    this.selectTutorialLesson(index);
  }

  private selectTutorialLesson(rawIndex: number): void {
    const total = TUTORIAL_LESSONS.length;
    this.tutorialIndex = ((rawIndex % total) + total) % total;
    this.tutorialPracticing = false;
    this.tutorialNailedTimerMs = 0;
    this.tutorialShotPending = null;
    this.tutorialFeedbackText = 'Watch the 3D arc & bounce, then click "Try It!" to practice.';
    this.tutorialFeedbackKind = 'info';
    this.faultBanner = '';
    this.shotPopupText = '';
    this.setupTutorialDemo();
    this.broadcastState();
    this.overlayDirty = true;
    this.hudStateDirty = true;
  }

  private toggleTutorialPractice(enable: boolean): void {
    this.tutorialPracticing = enable;
    this.tutorialNailedTimerMs = 0;
    this.tutorialShotPending = null;
    if (enable) {
      this.prepareTutorialPracticeFeed();
    } else {
      this.tutorialFeedbackText = 'Live 3D Demo looping — watch the arc & bounce!';
      this.tutorialFeedbackKind = 'info';
      this.setupTutorialDemo();
    }
    this.broadcastState();
    this.overlayDirty = true;
  }

  private setTutorialFeedback(text: string, kind: 'info' | 'ok' | 'warn' | 'err'): void {
    this.tutorialFeedbackText = text;
    this.tutorialFeedbackKind = kind;
    this.overlayDirty = true;
  }

  private setupTutorialDemo(): void {
    const lesson = this.getCurrentLesson();
    this.p1Pos = { ...lesson.demoP1Pos };
    this.p2Pos = { x: -lesson.demoP1Pos.x * 0.65, y: 0, z: -5.4 };
    this.p1Speed = 0;
    this.p2Speed = 0;
    this.courtScene.setKitchenHighlight(Boolean(lesson.demoHighlightKitchen));
    this.courtScene.clearTrail();

    const planned = planShot({
      hitter: 1,
      ballPos: { ...lesson.demoBallStart },
      swing: {
        seq: 0,
        time: 0,
        power: lesson.demoSwingPower,
        side: lesson.demoSwingSide,
        faceAngle: lesson.demoFaceAngle,
        lift: lesson.demoSwingLift,
        shotHint: lesson.shotHint,
      },
      timingOffsetMs: 0,
      isServe: Boolean(lesson.demoIsServe),
      isVolley: Boolean(lesson.demoIsVolley),
      serveSide: 'right',
    });

    const previewBall = createBallState(lesson.demoBallStart);
    previewBall.vel = { ...planned.velocity };
    previewBall.topspin = planned.topspin;
    previewBall.sidespin = planned.sidespin;
    previewBall.active = true;
    this.tutorialArcPoints = sampleTrajectoryArc(previewBall, 2.2, 3);
    this.courtScene.setTrajectoryArc(this.tutorialArcPoints, lesson.color);
    this.courtScene.setShotColor(planned.shotType);

    this.tutorialDemoPhase = 'idle';
    this.tutorialDemoTimerMs = 450;
    this.ball.active = false;
  }

  private fireTutorialDemoShot(): void {
    const lesson = this.getCurrentLesson();
    const planned = planShot({
      hitter: 1,
      ballPos: { ...lesson.demoBallStart },
      swing: {
        seq: 0,
        time: 0,
        power: lesson.demoSwingPower,
        side: lesson.demoSwingSide,
        faceAngle: lesson.demoFaceAngle,
        lift: lesson.demoSwingLift,
        shotHint: lesson.shotHint,
      },
      timingOffsetMs: 0,
      isServe: Boolean(lesson.demoIsServe),
      isVolley: Boolean(lesson.demoIsVolley),
      serveSide: 'right',
    });
    this.ball.pos = { ...lesson.demoBallStart };
    this.prevBallPos = { ...lesson.demoBallStart };
    this.ball.vel = { ...planned.velocity };
    this.ball.topspin = planned.topspin;
    this.ball.sidespin = planned.sidespin;
    this.ball.active = true;
    this.courtScene.clearTrail();
    this.courtScene.setShotColor(planned.shotType);
    this.courtScene.triggerSwingAnim(1, lesson.demoSwingSide, planned.shotType);
    this.courtScene.spawnBurst(lesson.demoBallStart, lesson.color, 12, 3.0);
    this.audio.playPaddleHit(lesson.demoSwingPower, planned.shotType);
    this.tutorialDemoPhase = 'flight';
    this.tutorialDemoTimerMs = 2400;
  }

  private prepareTutorialPracticeFeed(): void {
    const lesson = this.getCurrentLesson();
    this.p1Pos = { ...lesson.demoP1Pos };
    this.p2Pos = { x: -lesson.demoP1Pos.x * 0.5, y: 0, z: -5.2 };
    this.courtScene.clearTrail();
    this.tutorialFeedBounced = false;
    this.tutorialFeedBounces = 0;
    this.tutorialShotPending = null;

    if (lesson.demoIsServe) {
      this.ball.active = false;
      this.tutorialDemoPhase = 'idle';
      this.tutorialDemoTimerMs = 0;
      this.setTutorialFeedback(
        'Swing upward gently to serve diagonally past the kitchen line.',
        'info',
      );
      return;
    }

    const start = lesson.demoFeedFrom ?? { x: -0.6, y: 1.15, z: -5.0 };
    if (lesson.demoIsVolley) {
      // Smooth aerial feed right to paddle height (with air-drag boost so it reaches cleanly!)
      const target = {
        x: lesson.demoP1Pos.x,
        y: lesson.demoBallStart.y,
        z: lesson.demoP1Pos.z - 0.15,
      };
      const t = lesson.id === 'bandeja' || lesson.id === 'smash' ? 1.25 : 1.05;
      const dist = Math.hypot(target.x - start.x, target.z - start.z);
      const dragBoost = 1 + GAME_CONFIG.ball.airDrag * dist * 0.45;
      this.ball.vel = {
        x: ((target.x - start.x) / t) * dragBoost,
        y: (target.y - start.y + 0.5 * GAME_CONFIG.ball.gravity * t * t) / t,
        z: ((target.z - start.z) / t) * dragBoost,
      };
    } else {
      // Real ballistic solver so the feed ball clears the net and bounces right in front of P1!
      const bounceTarget = {
        x: lesson.demoP1Pos.x,
        y: GAME_CONFIG.ball.radius,
        z: lesson.demoP1Pos.z - 0.9,
      };
      const dist = Math.hypot(bounceTarget.x - start.x, bounceTarget.z - start.z);
      const flightT = Math.max(0.85, Math.min(1.35, dist / 8.2));
      this.ball.vel = solveBallisticVelocity(start, bounceTarget, flightT, 0.5, 0);
    }

    this.ball.pos = { ...start };
    this.prevBallPos = { ...start };
    this.ball.topspin = lesson.demoIsVolley ? 0 : 0.5;
    this.ball.sidespin = 0;
    this.ball.active = true;
    this.courtScene.setShotColor('drive');
    this.tutorialDemoPhase = 'feed';
    this.tutorialDemoTimerMs = 4200;
    this.setTutorialFeedback(
      lesson.validation.mustBounceFirst
        ? 'Incoming feed — WAIT for it to bounce, then swing!'
        : 'Incoming feed — wait for the green/gold ring, then swing!',
      'info',
    );
  }

  private handleTutorialSwing(swing: SwingEvent, rttMs: number, aimOverrideX?: number): void {
    const lesson = this.getCurrentLesson();
    // Never silently jump into practice or award success while watching the demo!
    if (!this.tutorialPracticing) {
      this.setTutorialFeedback('Click "Try It!" first to practice this shot.', 'info');
      return;
    }
    // Ignore follow-through or duplicate swings while the shot is already in flight
    if (this.tutorialDemoPhase === 'flight') {
      return;
    }

    // 1. Serve practice
    if (lesson.demoIsServe) {
      const attempt = checkServeAttempt(1, this.p1Pos.z, swing.lift);
      if (!attempt.ok) {
        this.audio.playFault();
        this.setTutorialFeedback(attempt.reason, 'err');
        this.sendFeedback(1, 'fault', undefined, undefined, attempt.reason);
        return;
      }
      const startPos = { ...lesson.demoBallStart };
      const planned = planShot({
        hitter: 1,
        ballPos: startPos,
        swing, // Player's REAL swing — never overridden!
        timingOffsetMs: 0,
        rttMs,
        isServe: true,
        serveSide: 'right',
        aimOverrideX,
      });
      this.launchTutorialBall(startPos, planned, swing, 'PERFECT');
      this.setTutorialFeedback(
        attempt.warning ? attempt.warning : 'Serve launched — checking landing box...',
        attempt.warning ? 'warn' : 'info',
      );
      return;
    }

    // 2. Rally practice — must have a live incoming ball
    if (!this.ball.active || this.tutorialDemoPhase !== 'feed') {
      this.prepareTutorialPracticeFeed();
      return;
    }

    // Two-bounce enforcement on lessons that require waiting for the bounce
    if (lesson.validation.mustBounceFirst && !this.tutorialFeedBounced) {
      this.audio.playFault();
      this.courtScene.triggerSwingAnim(1, swing.side, 'drive');
      this.setTutorialFeedback('Let it bounce first! (Two-bounce rule)', 'warn');
      this.sendFeedback(1, 'fault', undefined, 'EARLY', 'Let it bounce first!');
      return;
    }

    // Real timing window check — NO free hits when the ball is miles away!
    const timingInfo = this.measureTimingToAvatar(this.p1Pos, 1, rttMs);
    if (!timingInfo.valid) {
      this.audio.playFault();
      this.courtScene.triggerSwingAnim(1, swing.side, 'drive');
      const stillApproaching = this.ball.pos.z < this.p1Pos.z;
      const msg = stillApproaching
        ? 'Too early — wait for the green/gold ring around your player!'
        : 'Too late — swing slightly earlier!';
      this.setTutorialFeedback(msg, 'warn');
      this.sendFeedback(1, 'miss', undefined, 'MISS', msg);
      return;
    }

    // Evaluate player's REAL swing (NEVER replace shotHint with lesson.shotHint!)
    const planned = planShot({
      hitter: 1,
      ballPos: { ...this.ball.pos },
      swing,
      timingOffsetMs: timingInfo.offsetMs,
      rttMs,
      isVolley: Boolean(lesson.demoIsVolley),
      aimOverrideX,
    });

    this.launchTutorialBall({ ...this.ball.pos }, planned, swing, timingInfo.label);
    this.setTutorialFeedback(
      `Hit ${planned.shotType.toUpperCase()} (${Math.round(swing.power * 100)}%) — checking landing...`,
      'info',
    );
  }

  private launchTutorialBall(
    startPos: Vec3,
    planned: ReturnType<typeof planShot>,
    swing: SwingEvent,
    timingLabel: TimingLabel,
  ): void {
    this.ball.pos = { ...startPos };
    this.prevBallPos = { ...startPos };
    this.ball.vel = { ...planned.velocity };
    this.ball.topspin = planned.topspin;
    this.ball.sidespin = planned.sidespin;
    this.ball.active = true;
    this.tutorialDemoPhase = 'flight';
    this.tutorialDemoTimerMs = 2600;
    this.tutorialShotPending = {
      shotType: planned.shotType,
      power: swing.power,
      lift: swing.lift,
      timingLabel,
    };

    this.courtScene.setShotColor(planned.shotType);
    this.courtScene.triggerSwingAnim(1, swing.side, planned.shotType, this.ball.pos);
    this.courtScene.spawnBurst(startPos, SHOT_COLORS[planned.shotType], 14, 3.6);
    this.audio.playPaddleHit(swing.power, planned.shotType);
  }

  private evaluateTutorialOutcome(ev: { type: 'net_hit' | 'ground_bounce'; pos: Vec3; crossed?: boolean }): void {
    const lesson = this.getCurrentLesson();
    const pending = this.tutorialShotPending;
    if (!pending) return;
    this.tutorialShotPending = null;

    const pwrPct = Math.round(pending.power * 100);
    const v = lesson.validation;

    if (ev.type === 'net_hit' && !ev.crossed) {
      this.audio.playFault();
      this.setTutorialFeedback(`Hit the net (${pending.shotType.toUpperCase()} ${pwrPct}%) — add a little upward lift!`, 'err');
      this.sendFeedback(1, 'fault', pending.shotType, pending.timingLabel, 'Hit the net');
      this.tutorialDemoTimerMs = Math.min(this.tutorialDemoTimerMs, 1100);
      return;
    }

    if (ev.pos.z > 0) {
      this.audio.playFault();
      this.setTutorialFeedback(`Landed on your own side (${pwrPct}%) — swing firmer forward!`, 'err');
      this.sendFeedback(1, 'fault', pending.shotType, pending.timingLabel, 'Stayed short');
      this.tutorialDemoTimerMs = Math.min(this.tutorialDemoTimerMs, 1100);
      return;
    }

    if (lesson.demoIsServe) {
      const check = checkServeLanding(1, 'right', ev.pos);
      if (!check.ok) {
        this.audio.playFault();
        this.setTutorialFeedback(`${check.reason} (${pwrPct}%)`, 'err');
        this.sendFeedback(1, 'fault', 'serve', pending.timingLabel, check.reason);
        this.tutorialDemoTimerMs = Math.min(this.tutorialDemoTimerMs, 1200);
        return;
      }
    } else if (!isInBounds(ev.pos.x, ev.pos.z)) {
      this.audio.playFault();
      const why = Math.abs(ev.pos.z) > GAME_CONFIG.court.halfLength ? 'long' : 'wide';
      this.setTutorialFeedback(`Out of bounds (${why}, ${pwrPct}%) — ease off power or aim center!`, 'err');
      this.sendFeedback(1, 'fault', pending.shotType, pending.timingLabel, `Out ${why}`);
      this.tutorialDemoTimerMs = Math.min(this.tutorialDemoTimerMs, 1200);
      return;
    }

    if (v.requireInKitchen && Math.abs(ev.pos.z) > GAME_CONFIG.court.kitchenDepth + 0.18) {
      this.audio.playFault();
      this.setTutorialFeedback(
        `Too deep (${Math.abs(ev.pos.z).toFixed(1)} m, ${pwrPct}%) — keep it softer inside the kitchen (< 2.1 m)!`,
        'warn',
      );
      this.sendFeedback(1, 'miss', pending.shotType, pending.timingLabel, 'Too deep for kitchen');
      this.tutorialDemoTimerMs = Math.min(this.tutorialDemoTimerMs, 1200);
      return;
    }

    if (pending.power < v.minPower) {
      this.audio.playFault();
      this.setTutorialFeedback(
        `Too soft (${pwrPct}%) — swing stronger for ${lesson.powerLabel}!`,
        'warn',
      );
      this.sendFeedback(1, 'miss', pending.shotType, pending.timingLabel, 'Too soft');
      this.tutorialDemoTimerMs = Math.min(this.tutorialDemoTimerMs, 1200);
      return;
    }

    if (pending.power > v.maxPower) {
      this.audio.playFault();
      this.setTutorialFeedback(
        `Too hard (${pwrPct}%) — use gentler touch for ${lesson.powerLabel}!`,
        'warn',
      );
      this.sendFeedback(1, 'miss', pending.shotType, pending.timingLabel, 'Too hard');
      this.tutorialDemoTimerMs = Math.min(this.tutorialDemoTimerMs, 1200);
      return;
    }

    if (!v.acceptedShots.includes(pending.shotType)) {
      this.audio.playFault();
      this.setTutorialFeedback(
        `Got ${pending.shotType.toUpperCase()} (${pwrPct}%) — try ${lesson.angleLabel} (or pill/key ${lesson.keyHint})!`,
        'warn',
      );
      this.sendFeedback(1, 'miss', pending.shotType, pending.timingLabel, `Got ${pending.shotType}`);
      this.tutorialDemoTimerMs = Math.min(this.tutorialDemoTimerMs, 1200);
      return;
    }

    // Genuinely passed every check!
    this.tutorialCompleted.add(this.tutorialIndex);
    this.tutorialNailedTimerMs = 1500;
    this.audio.playPoint(true);
    this.courtScene.spawnBurst(ev.pos, '#38e29d', 20, 4.0);
    this.setTutorialFeedback(
      `NAILED IT! ${pending.shotType.toUpperCase()} · ${pwrPct}% · landed ${Math.abs(ev.pos.z).toFixed(1)} m IN`,
      'ok',
    );
    this.sendFeedback(1, 'point', pending.shotType, pending.timingLabel, `Nailed ${lesson.badge}!`, pending.power);
    this.broadcastState();
    this.tutorialDemoTimerMs = Math.min(this.tutorialDemoTimerMs, 1500);
  }

  private updateTutorial(dt: number): void {
    const lesson = this.getCurrentLesson();
    if (this.tutorialNailedTimerMs > 0) {
      this.tutorialNailedTimerMs -= dt * 1000;
      if (this.tutorialNailedTimerMs <= 0) {
        this.overlayDirty = true;
      }
    }

    const fixedDt = GAME_CONFIG.ball.fixedDt;
    if (this.ball.active) {
      this.accumulator += dt;
      let steps = 0;
      while (this.accumulator >= fixedDt && steps < GAME_CONFIG.ball.maxSubsteps) {
        this.accumulator -= fixedDt;
        steps += 1;
        Object.assign(this.prevBallPos,this.ball.pos);
        const { events } = stepBallPhysics(this.ball, fixedDt);
        for (const ev of events) {
          if (ev.type === 'ground_bounce') {
            this.audio.playBounce(ev.speed);
            this.courtScene.spawnBounceRipple(ev.pos, lesson.color);
            if (this.tutorialPracticing && this.tutorialDemoPhase === 'feed' && ev.pos.z > 0) {
              this.tutorialFeedBounced = true;
              this.tutorialFeedBounces += 1;
              if (this.tutorialFeedBounces >= 2) {
                this.setTutorialFeedback('Missed — bounced twice! Feeding another...', 'warn');
                this.tutorialDemoTimerMs = Math.min(this.tutorialDemoTimerMs, 450);
              }
            } else if (this.tutorialPracticing && this.tutorialDemoPhase === 'flight' && this.tutorialShotPending) {
              this.evaluateTutorialOutcome({ type: 'ground_bounce', pos: ev.pos });
            }
          } else if (ev.type === 'net_hit') {
            this.audio.playNetHit();
            this.courtScene.flexNet(ev.pos.x,this.ball.vel.z);
            if (this.tutorialPracticing && this.tutorialDemoPhase === 'flight' && !ev.crossed && this.tutorialShotPending) {
              this.evaluateTutorialOutcome({ type: 'net_hit', pos: ev.pos, crossed: false });
            }
          }
        }
      }
    }

    this.tutorialDemoTimerMs -= dt * 1000;
    if (this.tutorialPracticing) {
      if (!lesson.demoIsServe && this.tutorialDemoTimerMs <= 0) {
        if (this.tutorialShotPending) {
          // Ball still in air or never bounced in range
          this.setTutorialFeedback('Could not read landing — try again!', 'warn');
          this.tutorialShotPending = null;
        }
        this.prepareTutorialPracticeFeed();
      } else if (lesson.demoIsServe && this.tutorialDemoPhase === 'flight' && this.tutorialDemoTimerMs <= 0) {
        this.ball.active = false;
        this.tutorialDemoPhase = 'idle';
        this.tutorialShotPending = null;
      }
    } else if (this.tutorialDemoTimerMs <= 0) {
      if (this.tutorialDemoPhase === 'idle') {
        this.fireTutorialDemoShot();
      } else {
        this.tutorialDemoPhase = 'idle';
        this.tutorialDemoTimerMs = 600;
        this.ball.active = false;
      }
    }
  }

  private sendHostState(banner?: string): void {
    if (this.isOnlineGuest || !this.peerLink || this.mode !== 'online_1v1') return;
    const msg: HostStateMessage = {
      type: 'host_state', gear:equipped(), introMs:remainingIntro(this.introEnd),
      series: { ...this.series }, bestOf:this.bestOf,
      matchId: this.record.id || undefined,
      phase: this.phase,
      mode: this.mode,
      ruleset: this.ruleset,
      theme: this.theme,
      targetScore: this.targetScore,
      score: { p1: this.rules.p1, p2: this.rules.p2 },
      whoServes: this.rules.server,
      serveSide: getServeSide(this.rules),
      awaitingServe: this.rules.awaitingServe && this.pointResetTimerMs <= 0,
      serveSeconds: Math.ceil(this.serveSeconds),
      rallyCount: this.rules.rallyCount,
      longestRally: this.rules.longestRally,
      winner: this.rules.winner,
      p1Character: this.playerCharacter,
      p2Character: this.cpuCharacter,
      p1Hand: this.p1Hand,
      p2Hand: this.p2Hand,
      p1MovementMode: this.movementMode,
      p2MovementMode: this.p2MovementMode,
      p1Ready: this.p1Ready,
      p2Ready: this.guestReady,
      energy:this.energyLevels(),
      p1SuperCharge: Math.round(this.superCharge),
      p2SuperCharge: Math.round(this.p2SuperCharge),
      p1SuperArmed: this.superArmed,
      p2SuperArmed: this.p2SuperArmed,
      pausedByDisconnect: this.pausedByDisconnect,
      banner,
      callout: this.lastCalloutText || undefined,
      stats: this.buildOnlineStats(),
    };
    this.peerLink.send(msg);
  }

  private sendHostBallEvent(
    eventKind: HostBallEventMessage['eventKind'],
    extra: Partial<HostBallEventMessage> = {},
  ): void {
    if (this.isOnlineGuest || !this.peerLink || this.mode !== 'online_1v1') return;
    const msg: HostBallEventMessage = {
      type: 'host_ball_event',
      seq: this.onlineEventSeq++,
      eventKind,
      rallyId: this.rallyId,
      ballFlightId: this.ballFlightId,
      active: this.ball.active,
      pos: { x: this.ball.pos.x, y: this.ball.pos.y, z: this.ball.pos.z },
      vel: { x: this.ball.vel.x, y: this.ball.vel.y, z: this.ball.vel.z },
      topspin: this.ball.topspin,
      sidespin: this.ball.sidespin,
      ...extra,
    };
    this.peerLink.send(msg);
  }

  private sendHostSnapIfDue(nowMs: number): void {
    if (this.isOnlineGuest || !this.peerLink || this.mode !== 'online_1v1') return;
    if (this.phase !== 'match' || !this.guestConnected) return;
    // Spend extra snapshots only on a stable direct link, never on TURN or Render.
    const interval=this.ball.active ? (this.peerLink.fastSnapshots ? 1000/30 : GAME_CONFIG.online.snapIntervalMs) : 125;
    const elapsed=nowMs-this.lastSnapSentAt;
    if(elapsed<interval-1) return;
    this.lastSnapSentAt=elapsed>=interval && elapsed<interval*2 ? this.lastSnapSentAt+interval : nowMs;
    this.peerLink.send(
      {
        type: 'host_snap',
        sampledAt:nowMs,
        eventSeq:this.onlineEventSeq-1,
        energy:this.energyLevels(),
        seq: this.onlineSnapSeq++,
        rallyId: this.rallyId,
        ballFlightId: this.ballFlightId,
        ballActive: this.ball.active,
        ballPos: { x: this.ball.pos.x, y: this.ball.pos.y, z: this.ball.pos.z },
        ballVel: { x: this.ball.vel.x, y: this.ball.vel.y, z: this.ball.vel.z },
        topspin: this.ball.topspin,
        sidespin: this.ball.sidespin,
        p1Pos: { x: this.p1Pos.x, y: this.p1Pos.y, z: this.p1Pos.z },
        p2Pos: { x: this.p2Pos.x, y: this.p2Pos.y, z: this.p2Pos.z },
        p1Speed: this.p1Speed,
        p2Speed: this.p2Speed,
        p1VelX: this.p1VelX,
        p2VelX: this.p2VelX,
      },
    );
  }

  private syncGuestMoveToHost(): void {
    if (!this.isOnlineGuest || !this.peerLink) return;
    const kbDir = (this.keysDown.has('KeyS') ? 1 : 0) - (this.keysDown.has('KeyW') ? 1 : 0);
    const dir: MoveDir = kbDir !== 0 ? (kbDir as MoveDir) : this.p2MoveDir;
    if (dir === this.lastGuestMoveSent) return;
    this.lastGuestMoveSent = dir;
    this.peerLink.send({ type: 'guest_move', dir });
  }

  private sendGuestSwing(swing: SwingEvent, phoneRttMs: number, aimOverrideX?: number): void {
    if(remainingIntro(this.introEnd)) return;
    if (!this.isOnlineGuest || !this.peerLink) return;
    // Instant optimistic local paddle animation on Guest screen!
    if (this.phase === 'match') {
      this.courtScene.triggerSwingAnim(2, swing.side, this.guestAwaitingServe && this.guestWhoServes === 2 ? 'serve' : 'drive');
    }
    this.peerLink.send({
      type: 'guest_swing',
      swing: {
        type: 'swing',
        seq: swing.seq,
        time: swing.time,
        strikeTime: swing.strikeTime,
        emitTime: swing.emitTime,
        power: swing.power,
        side: swing.side,
        aimX: swing.aimX ?? swing.faceAngle,
        faceAngle: swing.faceAngle,
        lift: swing.lift,
        faceYaw: swing.faceYaw,
        spinIntent: swing.spinIntent,
        aimConfidence: swing.aimConfidence,
        shotHint: swing.shotHint,
        superShot: swing.superShot,
        source: swing.source,
        peakAccel: swing.peakAccel,
        peakRot: swing.peakRot,
        durationMs: swing.durationMs,
      },
      rttMs: phoneRttMs,
      aimOverrideX,
    });
  }

  private handlePeerData(msg: PeerDataMessage): void {
    if (!this.isOnlineGuest) {
      // Host receiving Guest messages
      switch (msg.type) {
        case 'guest_ready':
          this.courtScene.setGear(msg.gear??defaultGear,2);
          if (this.phase==='lobby' || this.phase==='setup') this.guestReady=msg.ready;
          if(this.phase==='lobby'||this.phase==='setup') this.cpuCharacter = msg.character;
          this.p2Hand = msg.hand;
          this.p2MovementMode = msg.movementMode;
          this.courtScene.setCharacter(2, this.cpuCharacter);
          this.courtScene.setAvatarHand(2, msg.hand);
          this.syncArenaScoreboard();
          this.sendHostState();
          this.broadcastState();
          this.overlayDirty = true;
          this.hudStateDirty = true;
          break;
        case 'guest_move':
          this.p2MoveDir = msg.dir;
          break;
        case 'guest_swing': {
          const s = msg.swing;
          const incoming: SwingEvent = {
            seq: s.seq,
            time: s.time,
            strikeTime: s.strikeTime,
            emitTime: s.emitTime,
            power: s.power,
            side: s.side,
            aimX: s.aimX ?? s.faceAngle,
            faceAngle: s.faceAngle,
            lift: s.lift,
            faceYaw: s.faceYaw,
            spinIntent: s.spinIntent,
            aimConfidence: s.aimConfidence,
            shotHint: s.shotHint,
            superShot: s.superShot,
            source: s.source ?? 'sensor',
            peakAccel: s.peakAccel,
            peakRot: s.peakRot,
            durationMs: s.durationMs,
          };
          if (!this.acceptIncomingSwing(incoming, 2)) return;
          // Keep measured RTT for reach fallback. History accounts for each leg.
          const totalRtt = (this.peerLink?.getRttMs() ?? 0) + msg.rttMs;
          this.handleMatchSwing(2, incoming, totalRtt, msg.aimOverrideX);
          break;
        }
        case 'guest_action':
          switch (msg.action) {
            case 'pause':
              if (this.phase === 'match') {
                this.phaseBeforePause = 'match';
                this.phase = 'paused';
                this.pausedByDisconnect = false;
                this.clearBufferedSwing();
                this.broadcastState();
                this.sendHostState();
                this.overlayDirty = true;
              }
              break;
            case 'resume':
              if (this.phase === 'paused' && !this.pausedByDisconnect) {
                this.phase = this.phaseBeforePause;
                this.broadcastState();
                this.sendHostState();
                this.overlayDirty = true;
              }
              break;
            case 'arm_super':
              if (this.p2SuperCharge >= GAME_CONFIG.superShot.maxCharge) {
                this.p2SuperArmed = !this.p2SuperArmed;
                this.sendHostState();
                this.hudStateDirty = true;
              }
              break;
            case 'rematch':
              this.requestNextGame(2);
              break;
            case 'quit':
              this.guestReady=this.p1Ready=false;
              this.phase = 'lobby';
              this.ball.active = false;
              this.sendHostBallEvent('clear');
              this.sendHostState();
              this.overlayDirty = true;
              this.hudStateDirty = true;
              break;
          }
          break;
      }
      return;
    }

    // Guest receiving Host messages
    switch (msg.type) {
      case 'host_state': {
        const prevPhase = this.phase;
        if(msg.phase==='match' && (prevPhase==='result'||prevPhase==='lobby'||prevPhase==='setup')) {
          this.analysis=new MatchAnalysis();
          this.remoteTracks=undefined;
          this.previousSample=undefined;
          this.snapshotClock=undefined;
          this.localDepth=0;
          this.guestTiming=new PacketTiming();
          this.analysis.partial=!!(msg.score.p1||msg.score.p2||msg.rallyCount);
          this.introEnd=showLineup([this.playerCharacter],[this.cpuCharacter],msg.introMs??0,msg.ruleset==='padel_walls');
          document.querySelector<HTMLDialogElement>('dialog.analysis')?.close();
        }
        this.phase = msg.phase;
        this.mode = 'online_1v1';
        this.ruleset = msg.ruleset;
        this.theme = msg.theme;
        this.guestTarget = msg.targetScore;
        this.bestOf=msg.bestOf??1;
        this.series = msg.series ?? { p1: 0, p2: 0 };
        this.rules.p1 = msg.score.p1;
        this.rules.p2 = msg.score.p2;
        this.rules.server = msg.whoServes;
        this.rules.rallyCount = msg.rallyCount;
        this.rules.longestRally = msg.longestRally;
        this.rules.winner = msg.winner;
        if (msg.winner && msg.matchId) void this.record.guest(msg.matchId, () => this.refreshProgress());
        if (msg.phase === 'result' && !msg.matchId) this.record.message = 'Practice only · no XP';
        this.guestAwaitingServe = msg.awaitingServe;
        this.serveSeconds = msg.serveSeconds ?? GAME_CONFIG.rules.serveSeconds;
        this.guestWhoServes = msg.whoServes;
        this.guestServeSide = msg.serveSide;
        this.cpuCharacter = msg.p1Character; // Opponent is P1 on Guest screen!
        // A host may still be advertising its CPU rival while the guest joins.
        if (msg.phase!=='lobby' && msg.phase!=='setup' && xp() >= unlockXP[msg.p2Character]) this.playerCharacter = msg.p2Character;

        // Local phone and movement settings can be newer than the host echo.
        if(msg.phase==='match' && prevPhase!=='match') this.p2Hand = msg.p2Hand;
        this.p1Ready = msg.p1Ready;
        this.guestLocalReady = msg.p2Ready;
        if(msg.phase==='match' && prevPhase!=='match') this.p2MovementMode = msg.p2MovementMode;
        if(msg.energy) this.guestEnergy=msg.energy;
        this.superCharge = msg.p1SuperCharge;
        this.superArmed = msg.p1SuperArmed;
        this.p2SuperCharge = msg.p2SuperCharge;
        this.p2SuperArmed = msg.p2SuperArmed;
        this.pausedByDisconnect = msg.pausedByDisconnect;
        this.guestBanner = msg.banner ?? '';
        this.guestHostStats = msg.stats ?? null;
        if (msg.callout && msg.callout !== this.lastCalloutText) {
          this.triggerCallout(msg.callout, msg.awaitingServe || Boolean(msg.winner));
        }
        this.courtScene.setMode('match');
        this.courtScene.setViewPlayer(2);
        this.courtScene.setGear(msg.gear??defaultGear,1);
        this.courtScene.setRuleset(msg.ruleset);
        this.courtScene.setTheme(msg.theme);
        this.courtScene.setCharacter(1, msg.p1Character);
        this.courtScene.setCharacter(2, this.playerCharacter);
        this.courtScene.setAvatarHand(1, msg.p1Hand);
        this.courtScene.setAvatarHand(2, this.p2Hand);
        this.syncArenaScoreboard();
        if (prevPhase !== this.phase || this.phase === 'lobby' || this.phase === 'paused' || this.phase === 'result') {
          this.overlayDirty = true;
        }
        this.hudStateDirty = true;
        this.broadcastState(msg.banner);
        break;
      }
      case 'host_ball_event':
        this.applyGuestBallEvent(msg);
        break;
      case 'host_snap': {
        if (msg.seq <= this.lastAppliedSnapSeq) return;
        if (msg.eventSeq!==undefined && msg.eventSeq<this.lastAppliedEventSeq) return;
        if (this.lastAppliedEventSeq > 0 && msg.ballFlightId < this.ballFlightId) return;
        const timing = this.guestTiming ??= new PacketTiming();
        const interval=msg.sampledAt!==undefined && this.previousSample!==undefined
          ? (msg.sampledAt-this.previousSample)/1000
          : (msg.seq-this.lastAppliedSnapSeq)*GAME_CONFIG.online.snapIntervalMs/1000;
        this.previousSample=msg.sampledAt;
        this.lastSnapshotArrival=performance.now();
        timing.sample(interval,this.lastSnapshotArrival/1000);
        const age=(this.snapshotClock??=new SnapshotClock()).age(msg.sampledAt,this.lastSnapshotArrival);
        this.lastAppliedSnapSeq = msg.seq;
        this.lastSnapshotEvent = msg.eventSeq??0;
        if(msg.energy) this.guestEnergy=msg.energy;
        const tracks=this.remoteTracks??=[new AvatarTrack(),new AvatarTrack()];
        tracks[0].receive(this.p1Pos,msg.p1Pos,interval,msg.ballActive);
        tracks[1].receive(this.p2Pos,msg.p2Pos,interval,msg.ballActive);
        this.p1Speed = msg.p1Speed;
        this.p2Speed = msg.p2Speed;
        this.p1VelX = msg.p1VelX;
        this.p2VelX = msg.p2VelX;

        if (!msg.ballActive) {
          this.invalidateFlightPrediction();
          this.ball.active = false;
          return;
        }
        // Bring congested snapshots up to the normal playback time. Do not
        // project across an unseen collision, rally change or new strike.
        const remote:BallState={active:true,pos:{...msg.ballPos},vel:{...msg.ballVel},
          topspin:msg.topspin,sidespin:msg.sidespin};
        if(age>0 && this.ball.active && this.rallyId===msg.rallyId && this.ballFlightId===msg.ballFlightId) {
          for(let left=age;left>1e-6;left-=GAME_CONFIG.ball.fixedDt) {
            const step=stepBallPhysics(remote,Math.min(GAME_CONFIG.ball.fixedDt,left),
              {glassWalls:this.ruleset==='padel_walls'});
            if(step.events.length || !remote.active) break;
          }
        }
        const drift = Math.hypot(
          remote.pos.x - this.ball.pos.x,
          remote.pos.y - this.ball.pos.y,
          remote.pos.z - this.ball.pos.z,
        );
        // A brief packet gap at smash speed can account for over a metre.
        // Correct the simulation immediately, but preserve visual continuity
        // for same-flight updates. Never interpolate across changes of shot.
        const threshold=GAME_CONFIG.online.hardSnapThresholdM + Math.min(.4,timing.jitter*9);
        if (!this.ball.active || msg.rallyId !== this.rallyId ||
            msg.ballFlightId !== this.ballFlightId || drift > threshold+.55 ||
            this.ball.vel.y * remote.vel.y < -1 && remote.vel.y > 0 ||
            this.ball.vel.z * remote.vel.z < -1) {
          this.invalidateFlightPrediction();
          this.rallyId = msg.rallyId;
          this.ballFlightId = msg.ballFlightId;
          this.ball.active = true;
          this.guestCorrection = { x: 0, y: 0, z: 0 };
          this.ball.pos = { ...remote.pos };
          this.prevBallPos = { ...remote.pos };
          this.ball.vel = { ...remote.vel };
          this.ball.topspin = remote.topspin;
          this.ball.sidespin = remote.sidespin;
        } else if (drift > 0.04) {
          this.invalidateFlightPrediction();
          const b = drift>threshold ? 1 : GAME_CONFIG.online.softSnapBlend/(1+timing.jitter*12);
          // Move both interpolation endpoints together and ease out only the
          // visual displacement. Physics still receives the correction immediately.
          for (const axis of ['x', 'y', 'z'] as const) {
            const delta = (remote.pos[axis] - this.ball.pos[axis]) * b;
            this.ball.pos[axis] += delta;
            this.prevBallPos[axis] += delta;
            this.guestCorrection[axis] -= delta;
          }
          this.ball.vel.x += (remote.vel.x - this.ball.vel.x) * b;
          this.ball.vel.y += (remote.vel.y - this.ball.vel.y) * b;
          this.ball.vel.z += (remote.vel.z - this.ball.vel.z) * b;
          this.ball.topspin = remote.topspin;
          this.ball.sidespin = remote.sidespin;
        }
        break;
      }
      case 'host_feedback':
        // Forward Host's authoritative shot feedback directly to Guest's own local phone!
        this.sendFeedback(1, msg.kind, msg.shot, msg.timing, msg.reason, msg.power,msg.superShot);
        break;
    }
  }

  private applyGuestBallEvent(msg: HostBallEventMessage): void {
    if (msg.seq <= this.lastAppliedEventSeq) return;
    this.invalidateFlightPrediction();
    this.lastAppliedEventSeq = msg.seq;
    if(msg.eventKind==='bounce') this.analysis?.land(msg.landing??msg.pos,true);
    if(msg.eventKind==='point' || msg.eventKind==='clear') {
      if(msg.landing) this.analysis?.land(msg.landing,false);
      this.analysis?.endRally();
    }
    // A late reliable event still counts for stats, but mustn't rewind a newer shot.
    if(this.lastAppliedSnapSeq>0 && msg.ballFlightId<this.ballFlightId) return;
    // A snapshot can overtake a reliable effect on the other channel.
    // Preserve the audio and particles without rewinding the ball.
    if(msg.seq>(this.lastSnapshotEvent??0)) {
      this.guestCorrection = { x: 0, y: 0, z: 0 };
      this.rallyId = msg.rallyId;
      this.ballFlightId = msg.ballFlightId;
      this.ball.active = msg.active;
      this.ball.pos = { ...msg.pos };
      this.prevBallPos = { ...msg.pos };
      this.ball.vel = { ...msg.vel };
      this.ball.topspin = msg.topspin;
      this.ball.sidespin = msg.sidespin;
    }

    if (msg.eventKind === 'serve' || msg.eventKind === 'hit') {
      const shot = msg.shotType ?? 'drive';
      if(msg.hitter) this.analysis?.hit(msg.hitter===1?0:2,shot,msg.timing==='PERFECT',
        msg.speedKmh ?? Math.round(Math.hypot(msg.vel.x,msg.vel.y,msg.vel.z)*3.6));
      this.courtScene.setShotColor(shot,msg.hitter);
      if (msg.hitter && msg.swingSide) {
        this.courtScene.triggerSwingAnim(msg.hitter, msg.swingSide, shot, msg.pos);
      }
      if(msg.eventKind==='hit' && msg.timing==='PERFECT') {
        this.courtScene.sweetSpot(msg.pos);
        this.audio.playSweetSpot();
      }
      if (msg.superShot) {
        const hitterChar = msg.hitter === 1 ? this.cpuCharacter : this.playerCharacter;
        this.courtScene.setCustomTrailColor(this.getCharProfile(hitterChar).accentColor,msg.hitter);
        this.audio.playSuperShot();
        this.courtScene.spawnBurst(msg.pos, '#ffffff', 24, 5.8);
        this.courtScene.triggerShake(0.28);
      } else {
        this.audio.playPaddleHit(0.7, shot);
        this.courtScene.spawnBurst(msg.pos, SHOT_COLORS[shot], shot === 'smash' ? 20 : 11, shot === 'smash' ? 5.2 : 3.2);
      }
      if (msg.popupText) {
        this.showShotPopup(msg.popupText, msg.popupClass ?? 'perfect');
      }
    } else if (msg.eventKind === 'bounce') {
      this.audio.playBounce(Math.hypot(msg.vel.x, msg.vel.y, msg.vel.z));
      this.courtScene.spawnBounceRipple(msg.pos, isInBounds(msg.pos.x, msg.pos.z) ? '#ffe938' : '#ff4f64');
    } else if (msg.eventKind === 'net') {
      this.audio.playNetHit();
      this.courtScene.flexNet(msg.pos.x,msg.vel.z);
      this.courtScene.spawnBurst(msg.pos, '#ffffff', 8, 2.2);
    } else if (msg.eventKind === 'glass') {
      this.audio.playGlassHit(Math.hypot(msg.vel.x, msg.vel.y, msg.vel.z));
      this.courtScene.spawnGlassRipple(msg.pos, msg.glassWall ?? 'back');
    } else if (msg.eventKind === 'point') {
      this.courtScene.setFireLevel(0);
      const winner: PlayerSlot = msg.winner ?? 1;
      const faultBy: PlayerSlot = msg.faultBy ?? (winner === 1 ? 2 : 1);
      const p2Desc = describePointOutcome(
        {
          winner,
          faultBy,
          scored: Boolean(msg.scored),
          reason: msg.reason ?? 'Point',
        },
        2,
      );
      this.pointBannerHeadline = p2Desc.headline;
      this.pointBannerTone = p2Desc.tone;
      this.faultBanner = p2Desc.detail;
      this.faultBannerTimerMs = GAME_CONFIG.visuals.faultBannerDurationMs;
      this.courtScene.triggerCrowdCheer(0.85);
      if (p2Desc.tone === 'fault') {
        this.audio.playFault();
        setTimeout(() => {
          if (this.phase === 'match' || this.phase === 'result') {
            if(msg.scored) this.audio.playPoint(false);
          }
        }, 180);
      } else {
        if(msg.scored) this.audio.playPoint(true);
      }
    } else if (msg.eventKind === 'clear') {
      this.courtScene.setFireLevel(0);
      this.courtScene.clearTrail();
    }
    this.hudStateDirty = true;
  }

  private refreshProgress(): void {
    this.overlayDirty = true;
    this.broadcastState();
  }

  private broadcastState(banner?: string): void {
    if (this.mode === 'wall_rally') this.syncArenaScoreboard();
    const isGuest = this.isOnlineGuest;
    const msg: StateMessage = {
      type: 'state',
      xp: xp(),
      guestScreen:isGuest,
      energyPct:this.energyLevels()[isGuest?1:0],
      myReady:isGuest?this.guestLocalReady:this.p1Ready,
      rivalReady:isGuest?this.p1Ready:this.guestConnected && this.guestReady,
      competition:this.mode==='online_1v1' && this.bestOf>1 ? 'BO'+this.bestOf+' · '+this.series.p1+'–'+this.series.p2:undefined,
      phase: this.phase,
      mode: this.mode,
      ruleset: this.ruleset,
      theme: this.theme,
      movementMode: isGuest ? this.p2MovementMode : this.movementMode,
      difficulty: this.difficulty,
      superCharge: Math.round(isGuest ? this.p2SuperCharge : this.superCharge),
      superArmed: isGuest ? this.p2SuperArmed : this.superArmed,
      score: { p1: this.rules.p1, p2: this.rules.p2 },
      whoServes: isGuest ? this.guestWhoServes : this.rules.server,
      serveSide: isGuest ? this.guestServeSide : getServeSide(this.rules),
      rallyCount: this.phase === 'wall_rally' ? this.wallRallyCount : this.rules.rallyCount,
      longestRally: this.rules.longestRally,
      bestWallRally: this.bestWallRally,
      winner: this.rules.winner,
      character: this.playerCharacter,
      cpuCharacter: this.cpuCharacter,
      targetScore: this.targetScore,
      banner,
      tutorial: this.getTutorialSyncInfo(),
      players: this.players,
    };
    this.doubles?.phoneState(msg);
    let needsWs = false;
    for (const p of this.players) {
      if (p.connected && !this.rtcHub.send(p.slot, msg)) {
        needsWs = true;
      }
    }
    if (needsWs || this.players.length === 0) {
      this.transport.send(msg);
    }
  }

  private loop = (nowMs: number): void => {
    this.updateNetwork(nowMs);
    const rawDt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    this.courtScene.trackFrameTime(rawDt,!!this.doubles || this.phase==='match',this.doubles?.inRally??this.ball.active);
    // Doubles follows the server clock, even when local rendering is slower
    // than 20 FPS. Singles can only catch up within the fixed physics budget.
    const limit=this.doubles ? .15 : this.mode==='online_1v1'
      ? GAME_CONFIG.ball.maxSubsteps*GAME_CONFIG.ball.fixedDt : GAME_CONFIG.ball.maxFrameDt;
    const baseDt = Math.min(limit, Math.max(0, rawDt));
    if(this.doubles) {
      const dir=Number(this.keysDown.has('KeyS'))-Number(this.keysDown.has('KeyW'));
      this.doubles.update(baseDt,this.movementMode==='auto'?0:dir||this.phoneMoveDir,this.qrDataUrl,this.roomCode,
        this.players.some(p=>p.slot===1 && p.connected),this.controllerUrl.split('/controller')[0] ?? '');
      requestAnimationFrame(this.loop);
      return;
    }
    if(this.introEnd && (performance.now()>=this.introEnd || (this.phase!=='match' && this.phase!=='paused'))) {
      this.introEnd=0;
      hideLineup();
      this.hudStateDirty=true;
    }
    let frameDt = baseDt;
    if (this.slowMoTimerMs > 0) {
      this.slowMoTimerMs -= baseDt * 1000;
      frameDt = baseDt * GAME_CONFIG.juices.slowMoScale;
    }

    if (this.isOnlineGuest) {
      this.syncGuestMoveToHost();
      if(this.phase==='match' && this.remoteTracks) {
        const age=performance.now()-this.lastSnapshotArrival;
        const dir=this.p2MovementMode==='assisted' && this.ball.active && age<150 ? this.lastGuestMoveSent : 0;
        const pace=GAME_CONFIG.hitting.assistedDepthSpeedMps;
        const lead=Math.min(.42,pace*(.04+(this.peerLink?.getRttMs()??0)/1000));
        this.localDepth=dir ? Math.max(-lead,Math.min(lead,this.localDepth-dir*baseDt*pace))
          : this.ball.active ? this.localDepth*Math.exp(-baseDt*18) : 0;
        this.remoteTracks[0].advance(this.p1Pos,baseDt,this.guestTiming.jitter);
        this.remoteTracks[1].advance(this.p2Pos,baseDt,this.guestTiming.jitter,this.localDepth);
        if(this.p2MovementMode==='assisted' && this.ball.active) {
          const {assistedMinZInKitchen, assistedMaxZ}=GAME_CONFIG.hitting;
          this.p2Pos.z=Math.max(-assistedMaxZ,Math.min(-assistedMinZInKitchen,this.p2Pos.z));
        }
        if(age>250) this.p1Speed=this.p2Speed=this.p1VelX=this.p2VelX=0;
      }
      if (this.phase === 'match' && this.ball.active) {
        const fixedDt = GAME_CONFIG.ball.fixedDt;
        this.accumulator += frameDt;
        let gSteps = 0;
        while (this.accumulator >= fixedDt && gSteps < GAME_CONFIG.ball.maxSubsteps) {
          this.accumulator -= fixedDt;
          gSteps += 1;
          Object.assign(this.prevBallPos,this.ball.pos);
          const result = stepBallPhysics(this.ball, fixedDt, {
            wallMode: false,
            glassWalls: this.ruleset === 'padel_walls',
          });
          if (result.events.length) this.invalidateFlightPrediction();
        }
      }
    } else if (this.phase === 'test_lab') {
      this.updateTestLab(frameDt);
    } else if (this.phase === 'tutorial') {
      this.updateTutorial(frameDt);
    } else if (this.phase === 'match' || this.phase === 'wall_rally') {
      this.updateSimulation(frameDt);
      this.sendHostSnapIfDue(nowMs);
    }

    if (this.lastCalloutTimerMs > 0) {
      this.lastCalloutTimerMs -= baseDt * 1000;
      if (this.lastCalloutTimerMs <= 0) {
        this.lastCalloutText = '';
        this.hudStateDirty = true;
      }
    }

    // Transient banner timers
    if (this.faultBannerTimerMs > 0) {
      this.faultBannerTimerMs -= frameDt * 1000;
      if (this.faultBannerTimerMs <= 0) {
        this.faultBanner = '';
        this.hudStateDirty = true;
      }
    }
    if (this.shotPopupTimerMs > 0) {
      this.shotPopupTimerMs -= frameDt * 1000;
      if (this.shotPopupTimerMs <= 0) {
        this.shotPopupText = '';
        this.hudStateDirty = true;
      }
    }
    if (this.serveWarningTimerMs > 0) {
      this.serveWarningTimerMs -= frameDt * 1000;
      if (this.serveWarningTimerMs <= 0) {
        this.serveWarningText = '';
        this.hudStateDirty = true;
      }
    }

    // Landing marker prediction for depth readability
    let landingPos: Vec3 | null = null;
    let landingInBounds = true;
    const isWallMode = this.phase === 'wall_rally';
    if (this.ball.active && (this.phase === 'match' || isWallMode)) {
      const pred = this.nextLanding(isWallMode);
      if (pred.found) {
        landingPos = pred.pos;
        landingInBounds = isWallMode || isInBounds(pred.pos.x, pred.pos.z);
      }
    }

    // Diegetic timing ring on court around the local viewer (P1 on Host, P2 on Guest)
    let timingRingState: TimingRingState = 'hidden';
    let timingRingProgress = 0;
    const viewerSlot: PlayerSlot = this.isOnlineGuest ? 2 : 1;
    const viewerPos = viewerSlot === 2 ? this.p2Pos : this.p1Pos;
    const viewerSign = viewerSlot === 1 ? 1 : -1;
    const ballComingToViewer =
      this.ball.active &&
      (isWallMode
        ? this.ball.vel.z > 0.3
        : (this.isOnlineGuest ? this.ball.vel.z < -0.3 : this.rules.lastHitter === 2 && this.ball.vel.z > 0.3));
    if (ballComingToViewer && (this.phase === 'match' || isWallMode)) {
      const distZ = (viewerPos.z - this.ball.pos.z) * viewerSign;
      const tInfo = this.measureTimingToAvatar(viewerPos, viewerSlot, 0);
      if (tInfo.valid && tInfo.label === 'PERFECT') {
        timingRingState = 'perfect';
        timingRingProgress = 1;
      } else if (tInfo.valid) {
        timingRingState = 'window';
        timingRingProgress = 0.85;
      } else if (distZ > 0 && distZ < 9.0) {
        timingRingState = 'approaching';
        timingRingProgress = Math.max(0, Math.min(0.82, 1 - distZ / 9.0));
      }
    }

    // Show floating serve ball next to server while awaiting serve (never invisible!)
    const isTutorial = this.phase === 'tutorial';
    const currentLesson = isTutorial ? this.getCurrentLesson() : null;
    const curAwaitingServe = this.isOnlineGuest ? this.guestAwaitingServe : this.rules.awaitingServe;
    const curServer = this.isOnlineGuest ? this.guestWhoServes : this.rules.server;
    const showServePreview =
      (this.phase === 'match' &&
        curAwaitingServe &&
        !this.ball.active &&
        (this.isOnlineGuest || this.pointResetTimerMs <= 0)) ||
      Boolean(isTutorial && this.tutorialPracticing && currentLesson?.demoIsServe && !this.ball.active);
    const previewPos: Vec3 =
      isTutorial && currentLesson
        ? {
            x: currentLesson.demoBallStart.x,
            y: currentLesson.demoBallStart.y + Math.sin(nowMs * 0.006) * 0.06,
            z: currentLesson.demoBallStart.z,
          }
        : curServer === 1
          ? {
              x: this.p1Pos.x + 0.32,
              y: 0.94 + Math.sin(nowMs * 0.006) * 0.06,
              z: this.p1Pos.z - 0.3,
            }
          : {
              x: this.p2Pos.x - 0.28,
              y: 0.94 + Math.sin(nowMs * 0.006) * 0.06,
              z: this.p2Pos.z + 0.28,
            };

    // A strike can change velocity after the final substep. Sampling the
    // previous tick here would keep the ball moving into the paddle.
    // Guests already have their own snapshot clock and correction offsets.
    const renderBallPos: Vec3 = showServePreview ? previewPos : !this.ball.active ? this.ball.pos
      : this.isOnlineGuest
        ? ballAtFrame(this.prevBallPos,this.ball.pos,this.accumulator/GAME_CONFIG.ball.fixedDt)
        : this.ballFrames.sample(this.ball,this.accumulator,isWallMode,this.ruleset==='padel_walls');

    if (this.isOnlineGuest && this.ball.active && !showServePreview) {
      // Limit correction speed so bursty packets don't briefly reverse flight.
      const error=Math.hypot(this.guestCorrection.x,this.guestCorrection.y,this.guestCorrection.z);
      const decay = Math.max(Math.exp(-baseDt/(.042+1.2*(this.guestTiming?.jitter ?? 0))),
        1-baseDt*8/Math.max(error,.001));
      for (const axis of ['x', 'y', 'z'] as const) {
        this.guestCorrection[axis] *= decay;
        renderBallPos[axis] += this.guestCorrection[axis];
      }
    }

    if (isTutorial && this.tutorialPracticing && currentLesson && !currentLesson.demoIsServe && this.ball.active && this.tutorialDemoPhase === 'feed') {
      const distZ = Math.abs(this.p1Pos.z - this.ball.pos.z);
      if (distZ < 1.3) {
        timingRingState = 'perfect';
        timingRingProgress = 1;
      } else if (distZ < 3.5) {
        timingRingState = 'window';
        timingRingProgress = 0.8;
      } else {
        timingRingState = 'approaching';
        timingRingProgress = Math.max(0, Math.min(0.75, 1 - distZ / 9));
      }
    }

    this.courtScene.update({
      dt: frameDt,
      ballPos: renderBallPos,
      ballActive: this.ball.active || showServePreview,
      ballTrailEnabled: this.ball.active,
      ballTopspin: this.ball.topspin,
      ballSidespin: this.ball.sidespin,
      ballVelZ: this.ball.vel.z,
      paused: this.phase === 'paused',
      landingPos,
      landingInBounds,
      timingRingState,
      timingRingProgress,
      turnPosition: showServePreview ? (isTutorial || curServer===1 ? this.p1Pos : this.p2Pos)
        : this.ball.active && this.phase==='match'
          ? ((this.isOnlineGuest ? this.ball.vel.z>0 : this.rules.lastHitter===2) ? this.p1Pos : this.p2Pos)
          : isWallMode && ballComingToViewer ? this.p1Pos : undefined,
      serveHighlight: showServePreview
        ? { server: isTutorial ? 1 : curServer, side: isTutorial ? 'right' : (this.isOnlineGuest ? this.guestServeSide : getServeSide(this.rules)) }
        : null,
      tutorialCamera: isTutorial,
      p1Pos: this.p1Pos,
      p2Pos: this.p2Pos,
      p1Speed: this.p1Speed,
      p2Speed: this.p2Speed,
      p1VelX: this.p1VelX,
      p2VelX: this.p2VelX,
      focusX: this.ball.active ? renderBallPos.x * 0.55 + viewerPos.x * 0.45 : viewerPos.x,
    });

    if (this.hudStateDirty) {
      this.renderHud();
      this.energyDisplay.bind(this.hudRoot);
      this.hudStateDirty = false;
    }
    if(this.phase==='match' || this.phase==='paused') this.energyDisplay.update(this.energyLevels());
    if (this.overlayDirty) {
      this.renderOverlay();
      this.overlayDirty = false;
    }

    requestAnimationFrame(this.loop);
  };

  private updateSimulation(dt: number): void {
    const fixedDt = GAME_CONFIG.ball.fixedDt;
    const isWall = this.phase === 'wall_rally';

    // Handle point reset delay (match mode)
    if (!isWall && (this.rules.winner || remainingIntro(this.introEnd))) return;
    if(!isWall && (this.pointResetTimerMs>0 || this.rules.awaitingServe)) {
      this.stamina?.[1].rest(dt);
      this.stamina?.[2].rest(dt);
    }
    if (!isWall && this.pointResetTimerMs > 0) {
      this.pointResetTimerMs -= dt * 1000;
      if (this.pointResetTimerMs <= 0) {
        this.positionAvatarsForServe();
        if (this.mode === 'online_1v1') {
          this.sendHostBallEvent('clear');
          this.sendHostState();
        }
        this.hudStateDirty = true;
      }
      return;
    }

    // Handle wall rally auto-feed
    if (isWall && this.wallNeedsFeed) {
      this.wallFeedTimerMs -= dt * 1000;
      if (this.wallFeedTimerMs <= 0) {
        this.feedWallBall();
      }
    }

    if (!isWall && this.ruleset === 'classic' && this.rules.awaitingServe) {
      const before = Math.ceil(this.serveSeconds);
      this.serveSeconds = Math.max(0,this.serveSeconds - dt);
      if (!this.serveSeconds) {
        this.applyPointOutcome(awardFault(this.rules,this.rules.server,'Serve clock expired'));
        return;
      }
      if (before !== Math.ceil(this.serveSeconds)) {
        this.hudStateDirty = true;
        if (this.mode === 'online_1v1') this.sendHostState();
      }
    }

    // Handle CPU serve (only in vs CPU mode!)
    if (!isWall && this.mode !== 'online_1v1' && this.rules.awaitingServe && this.rules.server === 2) {
      this.cpuServeDelayMs -= dt * 1000;
      if (this.cpuServeDelayMs <= 0) {
        this.executeCpuServe();
      }
    }

    // Fixed 120 Hz ball physics substeps
    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= fixedDt && steps < GAME_CONFIG.ball.maxSubsteps) {
      this.accumulator -= fixedDt;
      steps += 1;
      Object.assign(this.prevBallPos,this.ball.pos);

      const { events } = stepBallPhysics(this.ball, fixedDt, {
        wallMode: isWall,
        wallZ: GAME_CONFIG.wallRally.wallZ,
        glassWalls: !isWall && this.ruleset === 'padel_walls',
      });

      if (events.length) this.invalidateFlightPrediction();
      for (const ev of events) {
        if (ev.type === 'wall_hit') {
          this.wallHitWallThisShot = true;
          this.wallBouncesSinceHit = 0;
          this.audio.playWallHit(ev.speed);
          this.courtScene.spawnBurst(ev.pos, '#38e29d', 8, 2.5);
        } else if (ev.type === 'glass_hit') {
          this.audio.playGlassHit(ev.speed);
          this.courtScene.spawnGlassRipple(ev.pos, ev.wall);
          this.courtScene.spawnBurst(ev.pos, '#7beeff', 8, 2.6);
          if (!isWall && !this.rules.bouncedInOpponentHalf) {
            const outcome = awardGlassFault(this.rules);
            if (outcome) {
              this.applyPointOutcome(outcome);
              return;
            }
          } else {
            this.commentary.glass();
            this.showShotPopup('OFF THE GLASS!', 'perfect');
            if (this.mode === 'online_1v1') {
              this.sendHostBallEvent('glass', { glassWall: ev.wall });
            }
          }
        } else if (ev.type === 'net_hit') {
          this.audio.playNetHit();
          this.courtScene.flexNet(ev.pos.x,this.ball.vel.z);
          this.courtScene.spawnBurst(ev.pos, '#ffffff', 8, 2.2);
          if (!ev.crossed && !isWall) {
            const outcome = awardNetFault(this.rules);
            if (outcome) {
              this.applyPointOutcome(outcome);
              return;
            }
          } else if (this.mode === 'online_1v1') {
            this.sendHostBallEvent('net');
          }
        } else if (ev.type === 'ground_bounce') {
          // Keep tracking the first contact zone instead of chasing the next bounce.
          this.firstBounceZ ??= ev.pos.z;
          this.audio.playBounce(ev.speed);
          this.courtScene.spawnBurst(ev.pos, '#ffe938', 5, 1.5);
          this.courtScene.spawnBounceRipple(ev.pos, isWall || isInBounds(ev.pos.x, ev.pos.z) ? '#ffe938' : '#ff4f64');
          if (isWall) {
            this.wallBouncesSinceHit += 1;
            if (
              !this.wallHitWallThisShot ||
              this.wallBouncesSinceHit > GAME_CONFIG.wallRally.bounceAllowedBeforeHit
            ) {
              // Soft reset for practice wall
              this.ball.active = false;
              this.showShotPopup(
                this.wallRallyCount > 0 ? `STREAK: ${this.wallRallyCount}` : 'TRY AGAIN',
                'miss',
              );
              this.wallRallyCount = 0;
              this.wallNeedsFeed = true;
              this.wallFeedTimerMs = GAME_CONFIG.wallRally.feedDelayMs;
              this.broadcastState();
              this.hudStateDirty = true;
              return;
            }
          } else {
            const first=this.rules.bouncesSinceLastHit===0;
            const outcome = processGroundBounce(this.rules, ev.pos);
            if(first) this.analysis?.land(ev.pos,!outcome);
            if (outcome) {
              this.applyPointOutcome(outcome,first ? ev.pos : undefined);
              return;
            }
            if (this.mode === 'online_1v1') {
              this.sendHostBallEvent('bounce',{landing:ev.pos});
            }
          }
        }
      }

      // Catch wall ball that goes wildly past player back apron
      if (isWall && this.ball.active && this.ball.pos.z > GAME_CONFIG.court.halfLength + 2.8) {
        this.ball.active = false;
        this.showShotPopup(
          this.wallRallyCount > 0 ? `STREAK: ${this.wallRallyCount}` : 'MISSED!',
          'miss',
        );
        this.wallRallyCount = 0;
        this.wallNeedsFeed = true;
        this.wallFeedTimerMs = GAME_CONFIG.wallRally.feedDelayMs;
        this.broadcastState();
        this.hudStateDirty = true;
        return;
      }
    }

    // Record both avatars and the ball from the same completed frame.
    const old1 = this.p1Pos.z, old2 = this.p2Pos.z;
    const x1=this.p1Pos.x,x2=this.p2Pos.x;
    this.updateAutoMovement(dt, isWall);
    this.recordRallySnapshot(performance.now());
    if(!isWall && !this.rules.awaitingServe && this.ball.active) {
      this.stamina?.[1].rally(dt,Math.hypot(this.p1Pos.x-x1,this.p1Pos.z-old1));
      this.stamina?.[2].rally(dt,Math.hypot(this.p2Pos.x-x2,this.p2Pos.z-old2));
    }
    this.advancing1 = this.p1Pos.z < old1;
    this.advancing2 = this.p2Pos.z > old2;
    if (!isWall && this.ruleset === 'classic') {
      const fault = this.momentum.step(1,1,old1,this.p1Pos.z) ? 1 :
        this.momentum.step(2,2,old2,this.p2Pos.z) ? 2 : null;
      if (fault) {
        this.applyPointOutcome(awardFault(this.rules, fault, 'Volley momentum carried into the kitchen'));
        return;
      }
    }

    // Flush buffered early swings ONLY if rallyId & ballFlightId still match!
    this.tryBufferedSwing(1, isWall);
    if (this.mode === 'online_1v1') this.tryBufferedSwing(2, false);

    if (!isWall && this.mode !== 'online_1v1' && this.ball.active && this.rules.lastHitter === 1) {
      this.updateCpuReturn();
    }
  }

  private tryBufferedSwing(slot: PlayerSlot, isWall: boolean): void {
    const pending = slot === 1 ? this.bufferedSwing : this.p2BufferedSwing;
    if (!pending) return;
    const current = this.ball.active && pending.rallyId === this.rallyId &&
      pending.ballFlightId === this.ballFlightId;
    const expired = performance.now() > pending.expiresAtMs;
    if (current && !expired) {
      if (!isWall && this.rules.shotCountInRally <= 2 && !this.rules.bouncedInOpponentHalf) return;
      const pos = slot === 1 ? this.p1Pos : this.p2Pos;
      if (!this.measureTimingToAvatar(pos, slot, 0).valid) return;
    }
    if (slot === 1) this.bufferedSwing = null;
    else this.p2BufferedSwing = null;
    if (!current) return;
    if (expired) {
      this.courtScene.triggerSwingAnim(slot, pending.swing.side, 'drive');
      if (slot === 1) this.showShotPopup('MISS', 'miss');
      this.sendPlayerFeedback(slot, 'miss', undefined, 'MISS', 'Too early');
      return;
    }
    // The input already waited for contact. Rewinding again would replay the early frame.
    if (isWall) this.handleWallRallySwing(pending.swing, 0, pending.aimOverrideX, true);
    else this.handleMatchSwing(slot, pending.swing, 0, pending.aimOverrideX, true);
  }

  private updateAutoMovement(dt: number, isWall: boolean): void {
    const isPadelGlass = !isWall && this.ruleset === 'padel_walls';
    const maxAvatarX = isPadelGlass
      ? GAME_CONFIG.padelWalls.sideWallX - 0.55
      : GAME_CONFIG.court.halfWidth + 1.05;
    const maxAvatarAbsZ = isPadelGlass
      ? GAME_CONFIG.padelWalls.backWallZ - 0.55
      : GAME_CONFIG.hitting.assistedMaxZ;

    const clampX = (x: number) => Math.max(-maxAvatarX, Math.min(maxAvatarX, x));
    const clampAbsZ = (absZ: number, minAbsZ: number) => Math.max(minAbsZ, Math.min(maxAvatarAbsZ, absZ));

    const feet=this.footwork??=[new Footwork(),new Footwork()];
    const moveTo = (pos:Vec3,targetX:number,targetZ:number,speed:number) => {
      const stride=feet[pos===this.p1Pos?0:1];
      const result=stride.move(pos,clampX(targetX),targetZ,speed,dt);
      pos.x=clampX(pos.x);
      return result;
    };

    const contactDepth = () => Math.abs(this.firstBounceZ ?? this.nextLanding(isWall).pos.z);

    const predictLateralTarget = (targetZ: number): number => {
      if (Math.abs(this.ball.pos.z - targetZ) < 0.15 ||
          (this.ball.pos.z - targetZ) * this.ball.vel.z > 0) return clampX(this.ball.pos.x);
      // Cache misses too. A short ball can otherwise run the full prediction
      // on every frame until it bounces. Recompute only the cheap fallback.
      if (this.crossingPrediction?.z !== targetZ) {
        const crossing = predictCrossingAtZ(this.ball, targetZ, {
          wallMode: isWall,
          wallZ: GAME_CONFIG.wallRally.wallZ,
          glassWalls: isPadelGlass,
        });
        this.crossingPrediction = {z:targetZ, x:crossing ? clampX(crossing.pos.x) : null};
      }
      if(this.crossingPrediction.x!==null) return this.crossingPrediction.x;
      // Fallback when ball bounces short or off glass: extrapolate gently along incoming X velocity.
      const landing = this.nextLanding(isWall);
      const dzRemain = Math.abs(targetZ - landing.pos.z);
      const vxDrift = Math.max(-2.2, Math.min(2.2, this.ball.vel.x * 0.16));
      const estX = landing.pos.x + (dzRemain > 0.25 ? vxDrift * Math.min(1, dzRemain * 0.4) : 0);
      return clampX(estX);
    };

    const velSmoothAlpha = dt > 0 ? 1 - Math.exp(-14 * dt) : 1;

    const updateHumanAvatar = (
      slot: PlayerSlot,
      pos: Vec3,
      moveMode: MovementMode,
      moveDir: MoveDir,
      assistedZ: number,
      charId: CharacterId,
    ): { nextAssistedZ: number; speed: number; velX: number } => {
      const zSign = slot === 1 ? 1 : -1;
      const oppPos = slot === 1 ? this.p2Pos : this.p1Pos;
      let targetX = pos.x;
      let targetZ = isWall && slot === 1 ? GAME_CONFIG.wallRally.playerZ : zSign * GAME_CONFIG.hitting.playerContactZ;
      let nextAssistedZ = assistedZ;
      const ballComing =
        this.ball.active &&
        (isWall && slot === 1 ? this.ball.vel.z > 0 : this.rules.lastHitter !== slot && (this.ball.vel.z * zSign > -0.1 || (isPadelGlass && this.rules.bouncedInOpponentHalf)));

      if (!isWall && this.rules.awaitingServe && this.rules.server === slot) {
        const spot = getServeSpot(this.rules);
        targetX = spot.x;
        targetZ = spot.z;
        nextAssistedZ = spot.z;
      } else if (moveMode === 'assisted') {
        const canEnterKitchen = isWall || this.rules.bouncedInOpponentHalf || moveDir === -1;
        const minAbsZ = canEnterKitchen
          ? GAME_CONFIG.hitting.assistedMinZInKitchen
          : GAME_CONFIG.hitting.assistedMinZBehindKitchen;
        let absZ = Math.abs(assistedZ);
        if (moveDir !== 0) {
          absZ = clampAbsZ(absZ + moveDir * GAME_CONFIG.hitting.assistedDepthSpeedMps * dt, minAbsZ);
        } else if (absZ < minAbsZ) {
          // Smooth slide-back instead of abrupt teleport snap when kitchen rule tightens!
          absZ += (minAbsZ - absZ) * Math.min(1, 10 * dt);
        } else {
          absZ = Math.min(maxAvatarAbsZ, absZ);
        }
        nextAssistedZ = zSign * absZ;
        targetZ = nextAssistedZ;
        targetX = ballComing ? predictLateralTarget(targetZ) : 0;
      } else if (ballComing) {
        const canEnterKitchen = isWall || this.rules.bouncedInOpponentHalf;
        const minAbsZ = canEnterKitchen ? 1.15 : GAME_CONFIG.court.kitchenDepth + 0.35;
        const preferredAbsZ = clampAbsZ(contactDepth() + 0.65, minAbsZ);
        targetZ = zSign * preferredAbsZ;
        targetX = predictLateralTarget(targetZ);
      } else if (!isWall && !this.rules.awaitingServe) {
        // Smart ready depth: step slightly forward on net dink rallies, hold deeper when opponent is back.
        const oppDist = Math.abs(oppPos.z);
        const readyAbsZ = oppDist < 3.4 ? 3.55 : GAME_CONFIG.hitting.playerContactZ - 0.5;
        targetX = 0;
        targetZ = zSign * readyAbsZ;
      } else if (isWall && slot === 1) {
        targetX = 0;
        targetZ = GAME_CONFIG.wallRally.playerZ;
      }

      const prevX = pos.x;
      const speedMax = GAME_CONFIG.hitting.autoRunSpeedMps * this.getCharProfile(charId).speedMult;
      const pace=isWall || this.rules.awaitingServe ? 1 : this.stamina?.[slot].speedFactor ?? 1;
      const speed = moveTo(pos, targetX, targetZ, speedMax*pace);
      const rawVelX = dt > 0.0001 ? (pos.x - prevX) / dt : 0;
      return { nextAssistedZ, speed, velX: rawVelX };
    };

    // P1 human avatar
    const p1KbDir = (this.keysDown.has('KeyS') ? 1 : 0) - (this.keysDown.has('KeyW') ? 1 : 0);
    const p1MoveDir: MoveDir = p1KbDir !== 0 ? (p1KbDir as MoveDir) : this.phoneMoveDir;
    const p1Res = updateHumanAvatar(1, this.p1Pos, this.movementMode, p1MoveDir, this.assistedTargetZ, this.playerCharacter);
    this.assistedTargetZ = p1Res.nextAssistedZ;
    this.p1Speed = p1Res.speed;
    this.p1VelX += (p1Res.velX - this.p1VelX) * velSmoothAlpha;

    if (this.movementMode === 'assisted') {
      const stance = this.getStanceLabel();
      if (stance !== this.lastStanceLabel) {
        this.lastStanceLabel = stance;
        this.hudStateDirty = true;
      }
    }

    // P2: human player in Online 1v1, CPU AI in vs CPU mode!
    if (!isWall) {
      if (this.mode === 'online_1v1') {
        const p2Res = updateHumanAvatar(2, this.p2Pos, this.p2MovementMode, this.p2MoveDir, this.p2AssistedTargetZ, this.cpuCharacter);
        this.p2AssistedTargetZ = p2Res.nextAssistedZ;
        this.p2Speed = p2Res.speed;
        this.p2VelX += (p2Res.velX - this.p2VelX) * velSmoothAlpha;
      } else {
        const cpuCfg = GAME_CONFIG.ai[this.difficulty];
        let p2TargetX = this.opponentRead?.x ?? 0;
        let p2TargetZ = -(GAME_CONFIG.hitting.playerContactZ - 0.55) + (this.opponentRead?.z ?? 0);
        if (this.rules.awaitingServe) {
          const spot = getServeSpot(this.rules);
          const serving = this.rules.server === 2;
          p2TargetX = serving ? spot.x : -spot.x;
          p2TargetZ = serving ? spot.z : -(GAME_CONFIG.court.halfLength - 0.15);
        } else if (this.ball.active && this.rules.lastHitter === 1) {
          // Starting a stride now takes 95 ms. Begin the ramp half a stride earlier.
          if (this.cpuMoveDelayMs > 46) {
            this.cpuMoveDelayMs -= dt * 1000;
            p2TargetX = this.p2Pos.x;
            p2TargetZ = this.p2Pos.z;
          } else {
            this.cpuMoveDelayMs=0;
            const canEnterKitchen =
              this.rules.bouncedInOpponentHalf;
            const minAbsZ = canEnterKitchen ? 1.4 : GAME_CONFIG.court.kitchenDepth + 0.48;
            const desiredAbsZ = clampAbsZ(contactDepth() + 0.55, minAbsZ);
            p2TargetZ = -desiredAbsZ;
            p2TargetX = predictLateralTarget(p2TargetZ);
          }
        }
        const prevP2X = this.p2Pos.x;
        const p2SpeedMax = cpuCfg.moveSpeedMps * this.getCharProfile(this.cpuCharacter).speedMult;
        const pace=this.rules.awaitingServe ? 1 : this.stamina?.[2].speedFactor ?? 1;
        this.p2Speed = moveTo(this.p2Pos, p2TargetX, p2TargetZ, p2SpeedMax*pace);
        const rawP2VelX = dt > 0.0001 ? (this.p2Pos.x - prevP2X) / dt : 0;
        this.p2VelX += (rawP2VelX - this.p2VelX) * velSmoothAlpha;
      }
    }
  }

  private executeCpuServe(): void {
    const decision = computeCpuServe(this.difficulty, this.rules);
    const attempt = checkServeAttempt(2, this.p2Pos.z, decision.swing.lift, true,
      {x:this.p2Pos.x, side:getServeSide(this.rules)});
    if (!attempt.ok) {
      this.applyPointOutcome(awardFault(this.rules, 2, attempt.reason));
      return;
    }
    const startPos: Vec3 = { x: this.p2Pos.x - 0.25, y: 0.92, z: this.p2Pos.z + 0.25 };
    this.ball.pos = { ...startPos };
    this.prevBallPos = { ...startPos };
    this.ball.active = true;

    const planned = planShot({
      hitter: 2,
      ballPos: startPos,
      swing: decision.swing,
      timingOffsetMs: decision.timingOffsetMs,
      isServe: true,
      serveSide: getServeSide(this.rules),
      aimOverrideX: decision.aimOverrideX,
      disableAimAssist: decision.forceError,
      isCpu: true,
      glassWalls: this.ruleset === 'padel_walls',
    });
    this.ball.vel = { ...planned.velocity };
    this.ball.topspin = planned.topspin;
    this.ball.sidespin = planned.sidespin;
    this.bumpBallFlight();
    recordServe(this.rules);
    this.stamina?.[2].contact(decision.swing.power);
    this.analysis?.hit(2,'serve',false,Math.round(Math.hypot(this.ball.vel.x,this.ball.vel.y,this.ball.vel.z)*3.6));
    this.commentary.shot(performance.now(), '', 'serve');
    this.courtScene.setShotColor('serve',2);
    this.courtScene.triggerSwingAnim(2, decision.swing.side, 'serve', this.ball.pos);
    this.audio.playPaddleHit(decision.swing.power, 'serve');
    this.courtScene.spawnBurst(startPos, '#38e29d', 8, 2.6);
    this.broadcastState();
    this.hudStateDirty = true;
  }

  private updateCpuReturn(): void {
    const cpuCfg = GAME_CONFIG.ai[this.difficulty];
    // Respect two-bounce rule before swinging
    const mustBounceFirst = this.rules.shotCountInRally === 1 || this.rules.shotCountInRally === 2;
    if (mustBounceFirst && !this.rules.bouncedInOpponentHalf) return;
    if (this.ball.pos.z > -0.3 || (this.ball.vel.z >= 0 && this.ruleset !== 'padel_walls')) return;

    const distZ = Math.abs(this.ball.pos.z - this.p2Pos.z);
    const distX = Math.abs(this.ball.pos.x - this.p2Pos.x);

    // Reaction starts at the opponent's strike. Waiting for a mandatory
    // bounce must not start a second delay while the ball passes the CPU.
    if (
      this.cpuMoveDelayMs <= 0 &&
      this.ball.pos.y >= 0.13 &&
      distZ <= cpuCfg.reachZ && distX <= cpuCfg.reachX &&
      Math.hypot(distZ,distX) <= GAME_CONFIG.hitting.playerReachX*(this.stamina?.[2].reachFactor??1) &&
      this.ball.pos.y <= 2.3
    ) {
      const legality = checkHitLegality(
        this.rules,
        2,
        this.p2Pos.z,
        this.rules.bouncedInOpponentHalf,
      );
      if (!legality.ok) return;

      const isVolley = !this.rules.bouncedInOpponentHalf;
      if (isVolley && this.ruleset === 'classic') {
        const landing = this.nextLanding(false);
        if (landing.found && Math.abs(landing.pos.z) > GAME_CONFIG.court.halfLength + 0.15) return;
      }
      const decision = computeCpuReturn(
        this.difficulty,
        this.ball,
        this.p2Pos,
        this.p1Pos,
        Math.random,
        isVolley,
      );
      const cpuProfile = this.getCharProfile(this.cpuCharacter);
      const planned = planShot({
        hitter: 2,
        ballPos: { ...this.ball.pos },
        swing: decision.swing,
        timingOffsetMs: decision.timingOffsetMs,
        isVolley,
        aimOverrideX: decision.aimOverrideX,
        characterStats: cpuProfile,
        isCpu: true,
        disableAimAssist: Boolean(decision.forceError),
        glassWalls: this.ruleset === 'padel_walls',
      });

      this.ball.vel = { ...planned.velocity };
      this.ball.topspin = planned.topspin;
      this.ball.sidespin = planned.sidespin;
      this.bumpBallFlight();
      recordLegalHit(this.rules, 2);
      this.stamina?.[2].contact(decision.swing.power,planned.shotType,planned.timingLabel==='PERFECT');
      if(planned.timingLabel==='PERFECT' && this.stamina) {
        this.audio.playSweetSpot();
        this.courtScene.sweetSpot(this.ball.pos);
      }
      const speedKmh = Math.round(Math.hypot(this.ball.vel.x, this.ball.vel.y, this.ball.vel.z) * 3.6);
      this.analysis?.hit(2,planned.shotType,planned.timingLabel==='PERFECT',speedKmh);
      this.matchStats.fastestShotKmh = Math.max(this.matchStats.fastestShotKmh, speedKmh);
      this.triggerCallout(this.commentary.shot(performance.now(), cpuProfile.name, planned.shotType, speedKmh));
      this.courtScene.setShotColor(planned.shotType,2);
      this.courtScene.triggerSwingAnim(2, decision.swing.side, planned.shotType, this.ball.pos);
      this.audio.playPaddleHit(decision.swing.power, planned.shotType);
      this.courtScene.spawnBurst(this.ball.pos, SHOT_COLORS[planned.shotType], 10, 3.2);
      this.showShotPopup(`AI · ${planned.shotType.toUpperCase()}`, 'early');
      this.broadcastState();
      this.hudStateDirty = true;
    }
  }

  private getStanceLabel(): 'NET' | 'MID' | 'BACK' {
    const absZ = Math.abs(this.isOnlineGuest ? this.p2Pos.z : this.p1Pos.z);
    if (absZ < 3.4) return 'NET';
    if (absZ < 5.3) return 'MID';
    return 'BACK';
  }

  private startTestLab(): void {
    this.audio.unlock();
    this.bumpRally();
    this.phase = 'test_lab';
    this.ball.active = false;
    this.p1Pos = { x: 0, y: 0, z: GAME_CONFIG.hitting.playerContactZ };
    this.p2Pos = { x: 0, y: 0, z: -GAME_CONFIG.hitting.playerContactZ };
    this.lastTestLabDiag = null;
    this.courtScene.setMode('match');
    this.courtScene.setRuleset('classic');
    this.courtScene.setKitchenHighlight(false);
    this.courtScene.clearTrajectoryArc();
    this.broadcastState();
    this.overlayDirty = true;
    this.hudStateDirty = true;
  }

  private feedTestLabBall(): void {
    const start: Vec3 = { x: 0, y: 1.35, z: -4.2 };
    const bounceTarget: Vec3 = { x: 0, y: GAME_CONFIG.ball.radius, z: this.p1Pos.z - 1.05 };
    this.ball.pos = { ...start };
    this.prevBallPos = { ...start };
    this.ball.vel = solveBallisticVelocity(start, bounceTarget, 1.05, 0, 0);
    this.ball.topspin = 0;
    this.ball.sidespin = 0;
    this.ball.active = true;
    this.bumpBallFlight();
    this.courtScene.setShotColor('drive');
    this.showShotPopup('TEST BALL FED', 'perfect');
  }

  private handleTestLabSwing(swing: SwingEvent, rttMs: number, aimOverrideX?: number): void {
    const startPos: Vec3 = { x: 0, y: 0.96, z: GAME_CONFIG.hitting.playerContactZ - 0.3 };
    const timingOffsetMs =
      this.ball.active && this.ball.vel.z > 0.3
        ? this.measureTimingToAvatar(this.p1Pos, 1, rttMs).offsetMs
        : 0;
    const clampedTiming = Math.abs(timingOffsetMs) <= 220 ? timingOffsetMs : 0;

    const planned = planShot({
      hitter: 1,
      ballPos: startPos,
      swing,
      timingOffsetMs: clampedTiming,
      rttMs,
      aimOverrideX,
      characterStats: this.getCharProfile(this.playerCharacter),
      isCpu: false,
      glassWalls: false,
    });

    this.ball.pos = { ...startPos };
    this.prevBallPos = { ...startPos };
    this.ball.vel = { ...planned.velocity };
    this.ball.topspin = planned.topspin;
    this.ball.sidespin = planned.sidespin;
    this.ball.active = true;
    this.bumpBallFlight();

    const preview = createBallState(startPos);
    preview.vel = { ...planned.velocity };
    preview.topspin = planned.topspin;
    preview.sidespin = planned.sidespin;
    preview.active = true;
    this.courtScene.setTrajectoryArc(sampleTrajectoryArc(preview, 2.0, 3), SHOT_COLORS[planned.shotType]);
    this.courtScene.setShotColor(planned.shotType);
    this.courtScene.triggerSwingAnim(1, swing.side, planned.shotType, this.ball.pos);
    this.audio.playPaddleHit(swing.power, planned.shotType);

    const summary: SwingDiagnosticSummary = {
      seq: swing.seq,
      shotType: planned.shotType,
      aimInput: planned.aimInput,
      intendedTargetX: Math.round(planned.intendedTargetX * 100) / 100,
      intendedTargetZ: Math.round(planned.intendedTargetZ * 100) / 100,
      predictedLandingX: Math.round(planned.predictedLanding.x * 100) / 100,
      predictedLandingZ: Math.round(planned.predictedLanding.z * 100) / 100,
      landingErrorM: planned.landingErrorM,
      converged: planned.converged,
      hitNet: planned.hitNet,
      netClearanceM: planned.netClearanceM,
      topspin: Math.round(planned.topspin * 100) / 100,
      sidespin: Math.round(planned.sidespin * 100) / 100,
      timingOffsetMs: Math.round(clampedTiming),
      aimAssistDeltaX: planned.aimAssistDeltaX,
      velocity: { ...planned.velocity },
    };
    this.lastTestLabDiag = { swing, planned: summary, actualLanding: null };
    const dirTag = planned.aimInput < -0.08 ? '← LEFT' : planned.aimInput > 0.08 ? 'RIGHT →' : 'CENTER';
    this.showShotPopup(`${dirTag} · ${planned.shotType.toUpperCase()} (${Math.round(swing.power * 100)}%)`, 'perfect');
    this.sendFeedback(1, 'hit', planned.shotType, planned.timingLabel, `${dirTag} aim=${planned.aimInput.toFixed(2)}`, swing.power);
    this.hudStateDirty = true;
  }

  private updateTestLab(dt: number): void {
    if (!this.ball.active) return;
    const fixedDt = GAME_CONFIG.ball.fixedDt;
    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= fixedDt && steps < GAME_CONFIG.ball.maxSubsteps) {
      this.accumulator -= fixedDt;
      steps += 1;
      Object.assign(this.prevBallPos,this.ball.pos);
      const { events } = stepBallPhysics(this.ball, fixedDt);
      for (const ev of events) {
        if (ev.type === 'ground_bounce') {
          this.audio.playBounce(ev.speed);
          this.courtScene.spawnBounceRipple(ev.pos, isInBounds(ev.pos.x, ev.pos.z) ? '#38e29d' : '#ff4f64');
          if (this.lastTestLabDiag && !this.lastTestLabDiag.actualLanding && ev.pos.z < 0) {
            this.lastTestLabDiag.actualLanding = { x: ev.pos.x, y: 0, z: ev.pos.z };
            this.hudStateDirty = true;
          }
        } else if (ev.type === 'net_hit') {
          this.audio.playNetHit();
          this.courtScene.flexNet(ev.pos.x,this.ball.vel.z);
        }
      }
      if (Math.abs(this.ball.pos.z) > GAME_CONFIG.court.halfLength + 4.5 || (Math.abs(this.ball.pos.y) < 0.05 && Math.hypot(this.ball.vel.x, this.ball.vel.z) < 0.4)) {
        this.ball.active = false;
        break;
      }
    }
  }

  private renderHud(): void {
    if (this.phase === 'lobby' || this.phase === 'setup' || this.phase === 'tutorial') {
      this.hudRoot.innerHTML = '';
      return;
    }

    if (this.phase === 'test_lab') {
      const diag = this.lastTestLabDiag;
      const aim = diag?.planned.aimInput ?? 0;
      const pct = ((Math.max(-1, Math.min(1, aim)) + 1) * 0.5) * 100;
      const dirWord = aim < -0.08 ? 'LEFT' : aim > 0.08 ? 'RIGHT' : 'CENTER';
      const actStr = diag?.actualLanding
        ? `(${diag.actualLanding.x.toFixed(2)}, ${diag.actualLanding.z.toFixed(2)})`
        : '—';
      this.hudRoot.innerHTML = `
        <div class="match-hud-top">
          <div class="scoreboard" style="grid-template-columns:1fr;min-width:340px">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px">
              <strong style="color:#55c4ff">🧪 SENSOR TEST LAB</strong>
              <span style="font-size:0.78rem;color:#ffd34e">${this.getLinkBadgeInfo().text || 'Keyboard/Touch'}</span>
            </div>
            <div style="margin-top:8px;position:relative;height:14px;border-radius:999px;background:rgba(255,255,255,0.12);overflow:hidden">
              <div style="position:absolute;left:50%;top:0;bottom:0;width:2px;background:rgba(255,255,255,0.45)"></div>
              <div style="position:absolute;left:${pct}%;top:1px;width:12px;height:12px;border-radius:999px;background:${dirWord === 'LEFT' ? '#ff6b4a' : dirWord === 'RIGHT' ? '#55c4ff' : '#38e29d'};transform:translateX(-50%)"></div>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:0.72rem;color:#9ac0d6;margin-top:3px"><span>← LEFT (-1)</span><strong>${dirWord} (${aim.toFixed(2)})</strong><span>(+1) RIGHT →</span></div>
            ${
              diag
                ? `<div style="margin-top:8px;font-family:ui-monospace,Consolas,monospace;font-size:0.74rem;line-height:1.45;color:#d6f1ff">
                    shot: <b>${diag.planned.shotType.toUpperCase()}</b> · ${diag.swing.side} · pwr=${Math.round(diag.swing.power * 100)}% · lift=${diag.swing.lift.toFixed(2)} · spin=${(diag.swing.spinIntent ?? 0).toFixed(2)} · conf=${Math.round((diag.swing.aimConfidence ?? 0) * 100)}%<br/>
                    target: (${diag.planned.intendedTargetX.toFixed(2)}, ${diag.planned.intendedTargetZ.toFixed(2)}) · pred: (${diag.planned.predictedLandingX.toFixed(2)}, ${diag.planned.predictedLandingZ.toFixed(2)}) · actual: ${actStr}<br/>
                    err=${diag.planned.landingErrorM.toFixed(3)}m · conv=${diag.planned.converged ? 'YES' : 'NO'} · net=${diag.planned.hitNet ? 'HIT' : `${diag.planned.netClearanceM.toFixed(2)}m`} · assistΔX=${diag.planned.aimAssistDeltaX.toFixed(2)}
                  </div>`
                : `<div style="margin-top:6px;font-size:0.8rem;color:#9ac0d6">Swing your phone (or press Space + Arrows) to test Left / Center / Right!</div>`
            }
          </div>
          <div class="hud-actions">
            <button type="button" class="chip-btn" id="lab-feed">🎾 Feed Ball</button>
            <button type="button" class="chip-btn" id="lab-exit">✕ Exit Lab</button>
          </div>
        </div>
        <div class="center-banner-wrap">
          ${this.shotPopupText ? `<div class="shot-popup ${this.shotPopupClass}">${this.shotPopupText}</div>` : ''}
        </div>
      `;
      this.hudRoot.querySelector('#lab-feed')?.addEventListener('click', () => this.feedTestLabBall());
      this.hudRoot.querySelector('#lab-exit')?.addEventListener('click', () => {
        this.guestReady=this.p1Ready=false;
        this.phase = 'lobby';
        this.ball.active = false;
        this.courtScene.clearTrajectoryArc();
        this.broadcastState();
        this.overlayDirty = true;
        this.hudStateDirty = true;
      });
      return;
    }

    const isWall = this.phase === 'wall_rally';
    const isGuest = this.isOnlineGuest;
    const isOnline = this.mode === 'online_1v1';
    const curServer: PlayerSlot = isGuest ? this.guestWhoServes : this.rules.server;
    const curServeSide = (isGuest ? this.guestServeSide : getServeSide(this.rules)).toUpperCase();
    const curAwaitingServe = isGuest ? this.guestAwaitingServe : this.rules.awaitingServe;
    const mySlot: PlayerSlot = isGuest ? 2 : 1;
    const oppCharName = this.getCharProfile(this.cpuCharacter).name.toUpperCase();
    const myChar = this.getCharProfile(this.playerCharacter);

    const myScore = isGuest ? this.rules.p2 : this.rules.p1;
    const oppScore = isGuest ? this.rules.p1 : this.rules.p2;
    const mySuper = isGuest ? this.p2SuperCharge : this.superCharge;
    const mySuperArmed = isGuest ? this.p2SuperArmed : this.superArmed;

    const rally = rallyStatus(this.rules,curServer,this.targetScore,this.rules.rallyCount,!!this.rules.winner);
    const serveLabel = (curServer === 1 ? this.rules.p1+'–'+this.rules.p2 : this.rules.p2+'–'+this.rules.p1)+' · '+curServeSide;
    const scoreBoxHtml = isWall
      ? `
        <div class="scoreboard">
          <div class="score-box serving">
            <div class="name">RALLY</div>
            <div class="pts">${this.wallRallyCount}</div>
          </div>
          <div class="score-meta">
            <div class="serve-side-pill">WALL RALLY</div>
            <div class="rally-pill">Best: ${this.bestWallRally}</div>
          </div>
        </div>
      `
      : `
        <div class="scoreboard">
          <div class="score-box ${curServer === mySlot ? 'serving' : ''}">
            <img class="score-face" alt="" crossorigin="anonymous" src="${imageUrl(`/portraits/${this.playerCharacter}.webp`)}">
            <div class="name">${curServer === mySlot ? '<span class="serve-dot"></span>' : ''}YOU${isOnline ? ` (P${mySlot})` : ''}</div>
            <div class="pts">${myScore}</div>
            ${energyBar(mySlot-1)}
          </div>
          <div class="score-meta">
            <div class="serve-side-pill ${rally.label ? 'rally-hot' : ''}">${rally.label || (curAwaitingServe ? serveLabel : 'In play')}</div>
            <div class="rally-pill">To ${this.targetScore} · Rally ${this.rules.rallyCount}${isOnline && this.bestOf>1 ? ` · BO${this.bestOf} · ${isGuest?this.series.p2:this.series.p1}–${isGuest?this.series.p1:this.series.p2}` : ''}</div>
            ${rally.meter}
          </div>
          <div class="score-box ${curServer !== mySlot ? 'serving' : ''}">
            <img class="score-face" alt="" crossorigin="anonymous" src="${imageUrl(`/portraits/${this.cpuCharacter}.webp`)}">
            <div class="name">${curServer !== mySlot ? '<span class="serve-dot"></span>' : ''}${isOnline ? oppCharName : 'AI'}</div>
            <div class="pts">${oppScore}</div>
            ${energyBar(2-mySlot)}
          </div>
        </div>
      `;

    const showServePrompt = !remainingIntro(this.introEnd) &&
      !isWall &&
      this.phase === 'match' &&
      curAwaitingServe &&
      curServer === mySlot &&
      (isGuest || this.pointResetTimerMs <= 0);

    const superReady = mySuper >= GAME_CONFIG.superShot.maxCharge;
    const linkInfo = this.getLinkBadgeInfo();
    const peerInfo = this.getPeerBadgeInfo();

    this.hudRoot.innerHTML = `
      <div class="match-hud-top">
        ${scoreBoxHtml}
        <div class="hud-actions">
          ${peerInfo.text ? `<span class="chip-btn" style="cursor:default;color:${peerInfo.isP2p ? '#38e29d' : '#ffd34e'};border-color:${peerInfo.isP2p ? 'rgba(56,226,157,0.5)' : 'rgba(255,211,78,0.5)'}" title="Opponent Screen Link">1v1 ${peerInfo.text}</span>` : ''}
          ${linkInfo.text ? `<span class="chip-btn" style="cursor:default;color:${linkInfo.isP2p ? '#38e29d' : '#ffd34e'};border-color:${linkInfo.isP2p ? 'rgba(56,226,157,0.5)' : 'rgba(255,211,78,0.5)'}" title="Your Phone Link">📱 ${linkInfo.text}</span>` : ''}
          ${
            !isWall
              ? `<div class="super-meter ${superReady ? 'ready' : ''} ${mySuperArmed ? 'armed' : ''}" id="btn-super" role="button" tabindex="0">
                  <div class="super-label">${mySuperArmed ? `⚡ ARMED: ${myChar.superName}` : superReady ? `⚡ SUPER READY (F)` : `SUPER ${Math.round(mySuper)}%`}</div>
                  <div class="super-track"><div class="super-fill" style="width:${Math.round(mySuper)}%;background:${superReady ? myChar.accentColor : '#ffd34e'}"></div></div>
                </div>`
              : ''
          }
          <button type="button" class="chip-btn" id="btn-mute">${this.audio.isMuted() ? '🔇 Muted' : '🔊 Sound'}</button>
          <button type="button" class="chip-btn" id="btn-pause">⏸ Pause</button>
        </div>
      </div>

      <div class="center-banner-wrap">
        ${
          this.faultBanner
            ? `<div class="fault-banner ${this.pointBannerTone}">${this.pointBannerHeadline ? `<div>${this.pointBannerHeadline}</div>` : ''}<div class="fault-banner-sub">${this.faultBanner}</div></div>`
            : ''
        }
        ${this.serveWarningText ? `<div class="shot-popup early">${this.serveWarningText}</div>` : ''}
        ${this.shotPopupText ? `<div class="shot-popup ${this.shotPopupClass}">${this.shotPopupText}</div>` : ''}
        ${showServePrompt ? `<div class="serve-prompt">${this.players.some(p=>p.connected)?'Swing up':'Space to serve'} · Diagonal ${curServeSide}${this.ruleset === 'classic' ? ' · '+Math.ceil(this.serveSeconds)+'s' : ''}</div>` : ''}
        ${this.lastCalloutText && this.audio.captionsEnabled
          ? '<div class="callout-pill"></div>'
          : showServePrompt && !this.players.some(p => p.connected)
            ? '<div class="keys-hint">Space to swing · R power drive · A/D aim · P pause</div>' : ''}

      </div>
    `;

    const caption = this.hudRoot.querySelector('.callout-pill');
    if (caption) caption.textContent = this.lastCalloutText;

    this.hudRoot.querySelector('#btn-super')?.addEventListener('click', () => {
      this.toggleArmSuper();
    });
    this.hudRoot.querySelector('#btn-mute')?.addEventListener('click', () => {
      this.audio.toggleMute();
      this.hudStateDirty = true;
    });
    this.hudRoot.querySelector('#btn-pause')?.addEventListener('click', () => {
      if (this.isOnlineGuest) {
        this.peerLink?.send({ type: 'guest_action', action: 'pause' });
        return;
      }
      if (this.phase === 'match' || this.phase === 'wall_rally') {
        this.phaseBeforePause = this.phase;
        this.phase = 'paused';
        this.pausedByDisconnect = false;
        this.broadcastState();
        if (this.mode === 'online_1v1') this.sendHostState();
        this.overlayDirty = true;
      }
    });
  }

  private renderOverlay(): void {
    if (this.phase === 'match' || this.phase === 'wall_rally' || this.phase === 'test_lab') {
      closeRulebook();
      this.overlayRoot.innerHTML = '';
      return;
    }

    if (this.phase === 'tutorial') {
      const lesson = this.getCurrentLesson();
      const dots = TUTORIAL_LESSONS.map((l, idx) => {
        const cls =
          idx === this.tutorialIndex
            ? 'active'
            : this.tutorialCompleted.has(idx)
              ? 'done'
              : '';
        return `<button type="button" class="tutorial-dot ${cls}" data-idx="${idx}" title="${l.title}" aria-label="${l.title}"></button>`;
      }).join('');

      this.overlayRoot.innerHTML = `
        <div class="tutorial-overlay">
          <div class="tutorial-topbar">
            <div class="tutorial-dots interactive">${dots}</div>
            <button type="button" class="chip-btn" id="tut-exit">Skip to Lobby ✕</button>
          </div>

          <div class="tutorial-card">
            <div class="tut-head">
              <span class="tut-badge" style="background:${lesson.color}">${lesson.badge}</span>
              <span class="section-label">Lesson ${this.tutorialIndex + 1} / ${TUTORIAL_LESSONS.length}</span>
            </div>
            <h2 class="tut-title">${lesson.title}</h2>
            <p class="tut-summary">${lesson.summary}</p>

            ${renderPhoneMotionSvg(lesson.id, lesson.color)}

            <div class="tut-meta-grid">
              <div class="tut-meta-box">
                <span class="section-label" style="font-size:0.7rem">Power</span>
                <strong>${lesson.powerLabel}</strong>
                <div class="tut-power-track"><div class="tut-power-fill" style="width:${Math.round(lesson.powerLevel * 100)}%;background:${lesson.color}"></div></div>
              </div>
              <div class="tut-meta-box">
                <span class="section-label" style="font-size:0.7rem">Motion / Key</span>
                <strong>${lesson.angleLabel}</strong>
                <div style="font-size:0.74rem;color:#9ac0d6;margin-top:3px">${lesson.keyHint}</div>
              </div>
            </div>

            <div class="tut-mode-pill ${this.tutorialFeedbackKind}">
              ${
                this.tutorialFeedbackText ||
                (this.tutorialPracticing
                  ? 'Practice active — swing your phone or press Space / shortcut!'
                  : 'Live 3D Demo looping — watch the arc & bounce!')
              }
            </div>

            <div class="tut-nav">
              <button type="button" class="btn btn-outline" id="tut-prev" style="padding:12px 16px;font-size:0.98rem">← Prev</button>
              <button type="button" class="btn ${this.tutorialPracticing ? 'btn-sun' : 'btn-primary'}" id="tut-try" style="padding:12px 14px;font-size:0.98rem">
                ${this.tutorialPracticing ? 'Watch Demo' : 'Try It!'}
              </button>
              <button type="button" class="btn btn-outline" id="tut-next" style="padding:12px 16px;font-size:0.98rem">
                ${this.tutorialIndex === TUTORIAL_LESSONS.length - 1 ? 'Play! →' : 'Next →'}
              </button>
            </div>
          </div>

          <div style="display:flex;justify-content:center">
            <div class="keys-hint">Arrows ← / → switch lessons · Space / phone swing to practice · Esc exits</div>
          </div>
        </div>
        ${this.tutorialNailedTimerMs > 0 ? `<div class="tut-nailed">NAILED IT! ✓</div>` : ''}
      `;

      this.overlayRoot.querySelectorAll('.tutorial-dot').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number((btn as HTMLElement).dataset.idx ?? 0);
          this.selectTutorialLesson(idx);
        });
      });
      this.overlayRoot.querySelector('#tut-prev')?.addEventListener('click', () => {
        this.selectTutorialLesson(this.tutorialIndex - 1);
      });
      this.overlayRoot.querySelector('#tut-next')?.addEventListener('click', () => {
        if (this.tutorialIndex === TUTORIAL_LESSONS.length - 1) {
          this.courtScene.setKitchenHighlight(false);
          this.courtScene.clearTrajectoryArc();
          this.startSelectedMode();
        } else {
          this.selectTutorialLesson(this.tutorialIndex + 1);
        }
      });
      this.overlayRoot.querySelector('#tut-try')?.addEventListener('click', () => {
        this.toggleTutorialPractice(!this.tutorialPracticing);
      });
      this.overlayRoot.querySelector('#tut-exit')?.addEventListener('click', () => {
        this.guestReady=this.p1Ready=false;
        this.phase = 'lobby';
        this.ball.active = false;
        this.courtScene.setKitchenHighlight(false);
        this.courtScene.clearTrajectoryArc();
        this.courtScene.setRuleset(this.ruleset);
        this.broadcastState();
        this.overlayDirty = true;
        this.hudStateDirty = true;
      });
      return;
    }

    if (this.phase === 'lobby' || this.phase === 'setup') {
      const p1 = this.players.find((p) => p.slot === 1);
      const isHttps = this.controllerUrl.startsWith('https://');
      const phoneLink = this.getLinkBadgeInfo();
      const myChar = this.getCharProfile(this.playerCharacter);
      const rivalChar = this.getCharProfile(this.cpuCharacter);
      const allThemes: CourtTheme[] = ['sakura', 'fjord', 'orbit', 'coastline', 'skyline', 'baseline'];

      const qrBlock = this.qrDataUrl
        ? `<div class="qr-box lobby-qr-box"><img src="${this.qrDataUrl}" alt="Join room ${this.roomCode}" /></div>`
        : `<div class="qr-box lobby-qr-box" style="width:212px;height:212px;display:flex;align-items:center;justify-content:center;color:#0a2030;font-weight:800">Connecting...</div>`;

      const phoneGuide=p1?.connected ? `
        <div class="paired-badge">✓</div>
        <strong>${p1.ready?'Paddle ready':'Phone connected'}</strong>
        <p class="setup-phone">${p1.ready?'Watch the court. The glowing arrow marks the next hitter.':'On your phone, allow motion and set your grip, or choose tap controls.'}</p>
        <small data-phone-status>${phoneLink.text || 'Connected'}</small>` : `
        <strong>Swing your phone to hit</strong>
        ${qrBlock}
        <div class="room-code-big">${this.roomCode || '----'}</div>
        <ol class="pair-steps"><li>Scan with your phone camera.</li>
        <li>Open the link and tap Connect.</li>
        <li>Allow motion and set your grip.</li></ol>
        <details class="pair-help"><summary>Can’t scan?</summary>Open <b>${location.host}/controller</b> on your phone and enter the four letters above.</details>`;
      const keyboardGuide='<div class="keyboard-guide">Or use the keyboard<br><kbd>Space</kbd> Swing &nbsp; <kbd>A</kbd> <kbd>D</kbd> Aim</div>';
      const charStripHtml = GAME_CONFIG.characters
        .map(
          (c) => `
            <button type="button" class="char-chip ${this.playerCharacter === c.id ? 'selected' : ''}" data-char="${c.id}" ${xp() < unlockXP[c.id] ? 'disabled' : ''} style="--char-color:${c.accentColor}" title="${c.name} — ${passives[c.id]}${xp()<unlockXP[c.id]?' · '+(unlockXP[c.id]-xp())+' XP to unlock':''}">
              <img class="player-portrait" alt="" width="88" height="76" crossorigin="anonymous" src="${imageUrl(`/portraits/${c.id}.webp`)}">
              <span class="name">${c.name}</span><span class="endurance">Energy ${capacity[c.id]}</span>${xp() < unlockXP[c.id] ? `<span class="lock-level">${unlockXP[c.id]-xp()} XP left</span>` : ''}
            </button>`,
        )
        .join('');

      if (this.isOnlineGuest) {
        const peerInfo = this.getPeerBadgeInfo();
        this.overlayRoot.innerHTML = `
          <div class="overlay-backdrop">
            <div class="lobby-grid">
              <div class="panel-card">
                <div class="lobby-head">
                  <div>
                    <h1 class="logo-title">Online 1v1</h1><button class="profile-link" data-account>${accountLabel()}</button>
                    <p class="subtitle">Room <strong style="color:#56c6ff">${this.onlineHostCode}</strong> · Player 2 · ${this.bestOf===1?'Single game':'Best of '+this.bestOf}</p>
                  </div>
                  <span class="lobby-pill ${peerInfo.isP2p ? 'live' : ''}">${this.guestHostConnected ? `<span data-peer-status>${peerInfo.text || 'Linking…'}</span>` : 'Waiting…'}</span>
                </div>

                <div class="lobby-head"><div class="section-label">Your character</div>${unlockHint(xp())}${ruleButton}</div>
                <div class="char-strip">${charStripHtml}</div>
                <div class="passive-hint">Passive · ${passives[myChar.id]}</div>
                <div class="char-summary-bar">
                  <span><strong>${myChar.name}</strong> · ${myChar.styleTag} · P${myChar.displayStats.pwr} S${myChar.displayStats.spd} SPN${myChar.displayStats.spn}</span>
                  <span style="color:#ffd34e;font-weight:800">⚡ ${myChar.superName}</span>
                </div>

                <div class="quick-opts">
                  ${movementPicker(this.p2MovementMode,'tv')}
                  <span class="lobby-pill">vs ${rivalChar.name} · ${GAME_CONFIG.themes[this.theme].label} · To ${this.targetScore}</span>
                </div>

                ${this.guestJoinError ? `<div class="warn-pill">${this.guestJoinError}</div>` : ''}
                ${this.guestBanner ? `<div class="warn-pill">${this.guestBanner}</div>` : ''}

                <div class="row-2" style="margin-top:auto">
                  <button type="button" class="btn ${this.guestLocalReady ? 'btn-sun' : 'btn-primary'}" id="guest-ready-btn">
                    ${this.guestLocalReady ? '✓ Ready! Waiting for Host' : 'Mark Ready'}
                  </button>
                  <button type="button" class="btn btn-outline" id="guest-leave-btn">Leave 1v1</button>
                </div>
              </div>

              <div class="panel-card qr-card">
                <div class="section-label">Your paddle · Optional</div>
                ${phoneGuide}${keyboardGuide}
              </div>
            </div>
          </div>
        `;
        this.overlayRoot.querySelectorAll('[data-char]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const charId = (btn as HTMLElement).dataset.char as CharacterId | undefined;
            if (charId) this.setPlayerCharacter(charId);
          });
        });
        this.overlayRoot.querySelector('#move-auto')?.addEventListener('click', () => this.setMovementMode('auto'));
        this.overlayRoot.querySelector('#move-assisted')?.addEventListener('click', () => this.setMovementMode('assisted'));
        this.overlayRoot.querySelector('#guest-ready-btn')?.addEventListener('click', () => {
          this.guestLocalReady = !this.guestLocalReady;
          this.sendGuestReadyState();
          this.overlayDirty = true;
        });
        this.overlayRoot.querySelector('#guest-leave-btn')?.addEventListener('click', () => this.leaveOnlineMatch());
        return;
      }

      const peerInfo = this.getPeerBadgeInfo();
      const inviteUrl = this.getInviteUrl();
      const previous = this.overlayRoot.querySelector<HTMLElement>('.setup-panel');
      const rosterOffset=previous?.querySelector('.char-strip')?.scrollLeft ?? 0;
      const lastPick=previous?.querySelector<HTMLElement>('.char-chip.selected')?.dataset.char;
      const expanded = previous?.querySelector('details[open]');
      const scroll = previous?.scrollTop ?? 0;
      const sensors = this.overlayRoot.querySelector('.lobby-details[open]');
      const pairingOpen=this.overlayRoot.querySelector('.pair-again[open]');
      const restoreCode=rememberCode(previous?.querySelector<HTMLInputElement>('#join-code-input')??null);

      this.overlayRoot.innerHTML = `
        <div class="overlay-backdrop">
          <div class="lobby-grid">
            <div class="panel-card setup-panel">
              <div class="lobby-head">
                <div>
                  <h1 class="logo-title">${GAME_CONFIG.appName}</h1>
                  <button class="profile-link" data-account>${accountLabel()}</button>
                </div>
                <div class="player-nav"><button class="chip-btn" data-rivals>${friendsLabel()}</button>
                <button class="chip-btn" data-customize>Customize</button>${ruleButton}</div>
              </div>

              <div class="setup-guide">${this.mode==='online_1v1'?'Invite a friend or enter their code below. Each player uses their own screen.':this.mode==='wall_rally'?'Practise solo against a wall. Try to keep the ball in play.':'Start a match with the defaults or choose a player below.'}</div>
              <div class="mode-tabs">
                <button type="button" class="mode-tab ${this.mode === 'match' ? 'active' : ''}" id="pick-match">Vs AI</button>
                <button type="button" class="mode-tab ${this.mode === 'online_1v1' ? 'active' : ''}" id="pick-online">Online 1v1</button>
                <button type="button" class="mode-tab" id="pick-doubles" ${this.guestConnected?'disabled':''}>2v2 &amp; King</button>
                <button type="button" class="mode-tab ${this.mode === 'wall_rally' ? 'active' : ''}" id="pick-wall">Wall Rally</button>
              </div>

              <div>
                <div class="roster-title">
                  <span class="section-label">Character</span>
                  ${unlockHint(xp())}
                </div>
                <div class="lineup">
                  <button class="roster-prev" aria-label="Previous characters">‹</button>
                  <div class="char-strip">${charStripHtml}</div>
                  <button class="roster-next" aria-label="More characters">›</button>
                </div>
                <div class="passive-hint">Passive · ${passives[myChar.id]}</div>
                <div class="char-summary-bar" style="margin-top:6px">
                  <span><strong style="color:${myChar.accentColor}">${myChar.name}</strong> · ${myChar.styleTag} · <span style="color:#ffd34e;font-weight:800">${myChar.superName}</span></span>
                  ${this.mode === 'match' ? `<button type="button" class="seg-btn" id="btn-cycle-rival" style="background:rgba(255,255,255,0.08);color:#fff">Opponent · ${rivalChar.name} ↻</button>` : ''}
                </div>
              </div>

                ${
                  this.mode === 'match'
                    ? `
                  <div class="setup-choice"><span class="section-label">Difficulty</span><div class="seg-group">
                    <button type="button" class="seg-btn ${this.difficulty === 'easy' ? 'selected' : ''}" id="pick-easy">Easy</button>
                    <button type="button" class="seg-btn ${this.difficulty === 'medium' ? 'selected' : ''}" id="pick-medium">Medium</button>
                    <button type="button" class="seg-btn ${this.difficulty === 'hard' ? 'selected' : ''}" id="pick-hard">Hard</button>
                  </div></div>`
                    : ''
                }
              ${this.mode==='online_1v1' ? `<div class="setup-choice"><span class="section-label">Play to</span><div class="seg-group">
                ${GAME_CONFIG.rules.targetScoreOptions.map(n=>`<button class="seg-btn ${this.targetScore===n?'selected':''}" data-score="${n}">${n===5?'Quick · 5':n}</button>`).join('')}
              </div></div>
              <div class="setup-choice"><span class="section-label">Format</span><div class="seg-group">
                ${[1,3,5].map(n=>`<button class="seg-btn ${this.bestOf===n?'selected':''}" data-best="${n}">${n===1?'Single game':'Best of '+n}</button>`).join('')}
              </div></div>` : ''}
              <details class="setup-options"  ${expanded?'open':''}>
                <summary><strong>Settings</strong><span>${GAME_CONFIG.themes[this.theme].label} · ${this.movementMode==='auto'?'Auto':'Assisted'}${this.mode==='wall_rally'?'':' · '+(this.ruleset==='classic'?'Classic':'Glass')+' · To '+this.targetScore}</span></summary>
              <div>
                <div class="section-label" style="margin-bottom:6px;display:flex;justify-content:space-between;align-items:center">
                  <span>Arena</span>
                  ${this.loadingArenaTheme ? `<span style="color:#ffd34e;font-size:0.72rem;text-transform:none">Loading ${GAME_CONFIG.themes[this.loadingArenaTheme].label}…</span>` : this.arenaLoadError ? `<span style="color:#ff8a97;font-size:0.72rem;text-transform:none">${this.arenaLoadError}</span>` : ''}
                </div>
                <div class="arena-grid">
                  ${allThemes
                    .map(
                      (th) =>
                        `<button type="button" class="arena-chip ${this.theme === th ? 'selected' : ''}" data-theme="${th}"><img class="arena-view" loading="lazy" crossorigin="anonymous" src="${imageUrl(`/courts/${th}.webp`)}" alt="">${GAME_CONFIG.themes[th].label}</button>`,
                    )
                    .join('')}
                </div>
              </div>

              <div class="settings-list">
                ${this.mode==='wall_rally'?'':'<small>Only the server scores. Win a return rally to take the serve. Win by 2.</small>'}
                <div class="setup-choice"><span>Movement</span>${movementPicker(this.movementMode,'tv')}</div>
                ${this.courtScene.graphicsPicker}
                ${
                  this.mode !== 'wall_rally'
                    ? `
                  <div class="setup-choice"><span>Court rules</span><div class="seg-group">
                    <button type="button" class="seg-btn ${this.ruleset === 'classic' ? 'selected' : ''}" id="rule-classic">Classic</button>
                    <button type="button" class="seg-btn ${this.ruleset === 'padel_walls' ? 'selected' : ''}" id="rule-glass">Glass</button>
                  </div></div>
${this.mode === 'online_1v1' ? '' : `
                  <div class="setup-choice"><span>Play to</span><div class="seg-group">
                    ${GAME_CONFIG.rules.targetScoreOptions
                      .map(
                        (pts) =>
                          `<button type="button" class="seg-btn ${this.targetScore === pts ? 'selected' : ''}" data-score="${pts}">${pts}</button>`,
                      )
                      .join('')}
                  </div></div>`}`
                    : ''
                }

              </div>

                <div class="char-summary-bar">
                  <span>${myChar.name} · Power ${myChar.displayStats.pwr} · Speed ${myChar.displayStats.spd} · Spin ${myChar.displayStats.spn}</span>
                  <button type="button" class="seg-btn" id="btn-test-lab">Shot lab</button>
                </div>
              </details>
              ${this.arenaLoadError && !expanded ? `<div class="warn-pill">${this.arenaLoadError}</div>` : ''}

              ${
                this.mode === 'online_1v1'
                  ? `
              <div style="width:100%;border-top:1px solid rgba(255,255,255,0.1);padding-top:10px">
                <div class="section-label" style="margin-bottom:6px">Join with a friend’s code</div>
                <div class="join-row">
                  <input id="join-code-input" class="join-input" type="text" maxlength="4" placeholder="CODE" value="${this.guestJoinInput}" />
                  <button type="button" class="btn btn-outline btn-compact" data-paste-code>Paste</button>
                  <button type="button" class="btn btn-outline btn-compact" id="btn-join-online" style="padding:0 14px">Join</button>
                </div>
                ${this.guestJoinError ? `<div style="color:#ff8a97;font-size:0.74rem;margin-top:4px">${this.guestJoinError}</div>` : ''}
              </div>
                <div class="invite-bar">
                  <code>${inviteUrl ? 'Host · '+this.roomCode : 'Connecting…'}</code>
                  <button type="button" class="seg-btn selected" id="btn-copy-invite">${this.inviteCopied ? '✓ Copied' : 'Copy invite'}</button>
                  <span class="lobby-pill ${this.guestConnected ? 'live' : ''}">${this.guestConnected ? (this.guestReady ? `P2 Ready · <span data-peer-status>${peerInfo.text || 'P2P'}</span>` : `P2 Joined · <span data-peer-status>${peerInfo.text || '…'}</span>`) : 'Waiting for friend'}</span>
                </div>`
                  : ''
              }

              <div class="play-row" style="margin-top:auto">
                <button type="button" class="btn btn-primary" id="btn-start" ${this.mode==='online_1v1' && (!this.guestConnected || !this.guestReady)?'disabled':''} style="padding:14px 20px;font-size:1.12rem">
                  ${this.mode === 'wall_rally' ? 'Start practice' : this.mode === 'online_1v1' ? (!this.guestConnected?'Waiting for friend':this.guestReady?'Start 1v1':'Friend getting ready') : 'Start match'}
                </button>
                <button type="button" class="btn btn-outline btn-compact" id="btn-tutorial" style="padding:0 14px">Tutorial</button>
              </div>
            </div>

            <aside class="panel-card scouting" style="--kit:${myChar.accentColor}">
              <div class="section-label">${myChar.styleTag}</div>
              <h2>${myChar.name}</h2>
              <div class="model-stage"><img crossorigin="anonymous" src="${imageUrl(`/portraits/${myChar.id}.webp`)}" alt=""></div>
              <strong>⚡ ${myChar.superName}</strong>
              ${Object.entries({Power:myChar.displayStats.pwr,Speed:myChar.displayStats.spd,Spin:myChar.displayStats.spn}).map(([name,value])=>
                `<div class="skill-stat">${name}<span><i style="width:${value*10}%"></i></span>${value}</div>`).join('')}
            </aside>
            <div class="panel-card qr-card" style="gap:10px">
              <div class="section-label">Phone paddle · Optional</div>
              ${phoneGuide}
              ${p1?.connected ? `<details class="pair-again" ${pairingOpen?"open":""}><summary>Show pairing code</summary>${qrBlock}<div class="room-code-big">${this.roomCode}</div></details>` : ''}
              ${keyboardGuide}
              <details class="lobby-details" ${p1?.connected?"":"hidden"} ${sensors?'open':''} style="width:100%;text-align:left">
                <summary>Sensor details</summary>
                <div id="live-telemetry" class="telemetry-box" style="margin-top:6px;padding:8px 10px;font-size:0.74rem">
                  <div id="telemetry-body" style="color:#b5d5e6">Connect your phone to preview live motion bars.</div>
                </div>
              </details>
              ${
                !isHttps && this.roomCode
                  ? `<div class="warn-pill" style="font-size:0.74rem">Open the game over HTTPS for motion controls.</div>`
                  : ''
              }
            </div>
          </div>
        </div>
      `;


      const panel = this.overlayRoot.querySelector<HTMLElement>('.setup-panel')!;
      panel.scrollTop = scroll;
      const strip=panel.querySelector<HTMLElement>('.char-strip')!;
      const picked=strip.querySelector<HTMLElement>('.selected');
      strip.scrollLeft=lastPick!==myChar.id && picked ? picked.offsetLeft-(strip.clientWidth-picked.clientWidth)/2 : rosterOffset;
      for(const [dir,step] of [['prev',-1],['next',1]] as const) {
        panel.querySelector('.roster-'+dir)?.addEventListener('click',()=>{
          strip.scrollBy({left:step*strip.clientWidth*.8,behavior:'smooth'});
        });
      }
      this.courtScene.attachPreview(this.overlayRoot.querySelector<HTMLElement>('.model-stage')!);

      this.overlayRoot.querySelectorAll('[data-char]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const charId = (btn as HTMLElement).dataset.char as CharacterId | undefined;
          if (charId) this.setPlayerCharacter(charId);
        });
      });
      this.overlayRoot.querySelectorAll('[data-theme]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const th = (btn as HTMLElement).dataset.theme as CourtTheme | undefined;
          if (th) this.setTheme(th);
        });
      });
      this.overlayRoot.querySelector('#rule-classic')?.addEventListener('click', () => {
        this.setRuleset('classic');
      });
      this.overlayRoot.querySelector('#rule-glass')?.addEventListener('click', () => {
        this.setRuleset('padel_walls');
      });
      this.overlayRoot.querySelectorAll<HTMLElement>('[data-best]').forEach(btn=>btn.onclick=()=>{
        this.guestReady=false;this.bestOf=formatOf(Number(btn.dataset.best));this.sendHostState();this.broadcastState();this.overlayDirty=true;
      });
      this.overlayRoot.querySelectorAll('[data-score]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const pts = Number((btn as HTMLElement).dataset.score);
          if (Number.isFinite(pts) && pts > 0) this.setTargetScore(pts);
        });
      });
      this.overlayRoot.querySelector('#pick-doubles')?.addEventListener('click',()=>this.openDoubles());
      this.overlayRoot.querySelector('#pick-match')?.addEventListener('click', () => {
        this.mode = 'match';
        this.courtScene.setMode('match');
        this.broadcastState();
        this.overlayDirty = true;
      });
      this.overlayRoot.querySelector('#pick-online')?.addEventListener('click', () => {
        this.mode = 'online_1v1';
        this.courtScene.setMode('match');
        this.ensureHostPeerLink();
        this.broadcastState();
        this.sendHostState();
        this.overlayDirty = true;
      });
      this.overlayRoot.querySelector('#pick-wall')?.addEventListener('click', () => {
        this.mode = 'wall_rally';
        this.courtScene.setMode('wall_rally');
        this.broadcastState();
        this.overlayDirty = true;
      });
      this.overlayRoot.querySelector('#btn-copy-invite')?.addEventListener('click', () => {
        const url = this.getInviteUrl();
        if (!url) return;
        void navigator.clipboard?.writeText(url);
        this.inviteCopied = true;
        this.overlayDirty = true;
        window.setTimeout(() => {
          this.inviteCopied = false;
          if (this.phase === 'lobby' && this.mode === 'online_1v1') this.overlayDirty = true;
        }, 1600);
      });
      const joinInput = this.overlayRoot.querySelector('#join-code-input') as HTMLInputElement | null;
      if(joinInput) {
        restoreCode(joinInput);
        bindRoomCode(joinInput,false,code=>{this.guestJoinInput=code;});
      }
      this.overlayRoot.querySelector('#btn-join-online')?.addEventListener('click', () => {
        this.joinOnlineMatch(joinInput?.value ?? this.guestJoinInput);
      });
      this.overlayRoot.querySelector('#move-auto')?.addEventListener('click', () => {
        this.setMovementMode('auto');
      });
      this.overlayRoot.querySelector('#move-assisted')?.addEventListener('click', () => {
        this.setMovementMode('assisted');
      });
      this.overlayRoot.querySelector('#pick-easy')?.addEventListener('click', () => {
        this.difficulty = 'easy';
        this.broadcastState();
        this.overlayDirty = true;
      });
      this.overlayRoot.querySelector('#pick-medium')?.addEventListener('click', () => {
        this.difficulty = 'medium';
        this.broadcastState();
        this.overlayDirty = true;
      });
      this.overlayRoot.querySelector('#pick-hard')?.addEventListener('click', () => {
        this.difficulty = 'hard';
        this.broadcastState();
        this.overlayDirty = true;
      });
      this.overlayRoot.querySelector('#btn-cycle-rival')?.addEventListener('click', () => {
        this.cycleRivalCharacter();
      });
      this.overlayRoot.querySelector('#btn-tutorial')?.addEventListener('click', () => {
        this.startTutorial(0);
      });
      this.overlayRoot.querySelector('#btn-test-lab')?.addEventListener('click', () => {
        this.startTestLab();
      });
      this.overlayRoot.querySelector('#btn-start')?.addEventListener('click', () => {
        this.startSelectedMode();
      });
      this.updateTelemetryDom();
      return;
    }

    if (this.phase === 'paused') {
      const isGuest = this.isOnlineGuest;
      const myMove = isGuest ? this.p2MovementMode : this.movementMode;
      const showQr = this.pausedByDisconnect && this.qrDataUrl && this.mode !== 'online_1v1';
      this.overlayRoot.innerHTML = `
        <div class="overlay-backdrop">
          <div class="panel-card narrow">
            <div class="lobby-head" style="width:100%"><h2 style="margin:0;font-size:2rem">Paused</h2>${ruleButton}</div>
            ${this.pausedByDisconnect ? `<div class="warn-pill">${this.mode === 'online_1v1' ? (isGuest ? 'Host disconnected — waiting...' : 'Opponent disconnected — waiting for them to rejoin...') : `Phone disconnected — scan the QR code or unlock your phone to rejoin room <strong>${this.roomCode}</strong>.`}</div>` : ''}
            ${showQr ? `<div class="qr-box"><img src="${this.qrDataUrl}" alt="Rejoin ${this.roomCode}" style="width:170px;height:170px" /></div><div class="room-code-big" style="font-size:2rem">${this.roomCode}</div>` : ''}
            <button type="button" class="btn btn-compact" id="p-commentary">
              Commentary · ${this.audio.commentaryLabel}
            </button>
            <div class="section-label">Movement Mode</div>
            ${movementPicker(myMove,'pause')}
            ${this.courtScene.graphicsPicker}
            <button type="button" class="btn btn-outline btn-compact" data-network>Network stats · N</button>
            <div class="row-2">
              <button type="button" class="btn btn-primary" id="p-resume">Resume</button>
              ${isGuest ? `<button type="button" class="btn btn-outline" id="p-quit">Leave 1v1</button>` : this.mode==='online_1v1'?'':`<button type="button" class="btn btn-sun" id="p-restart">Restart</button>`}
            </div>
            ${
              !isGuest
                ? `<div class="row-2" style="width:100%">
                     <button type="button" class="btn btn-outline" id="p-tutorial">🎓 Tutorial</button>
                     <button type="button" class="btn btn-outline" id="p-quit">Lobby</button>
                   </div>`
                : ''
            }
          </div>
        </div>
      `;
      this.overlayRoot.querySelector('#p-commentary')?.addEventListener('click', () => {
        this.audio.toggleCommentary();
        this.hudStateDirty = true;
        this.overlayDirty = true;
      });
      this.overlayRoot.querySelector('#p-resume')?.addEventListener('click', () => {
        if (this.isOnlineGuest) {
          this.peerLink?.send({ type: 'guest_action', action: 'resume' });
          return;
        }
        this.phase = this.phaseBeforePause;
        this.pausedByDisconnect = false;
        this.broadcastState();
        if (this.mode === 'online_1v1') this.sendHostState();
        this.overlayDirty = true;
      });
      this.overlayRoot.querySelector('#p-move-auto')?.addEventListener('click', () => {
        this.setMovementMode('auto');
      });
      this.overlayRoot.querySelector('#p-move-assisted')?.addEventListener('click', () => {
        this.setMovementMode('assisted');
      });
      this.overlayRoot.querySelector('#p-restart')?.addEventListener('click', () => {
        this.startSelectedMode();
      });
      this.overlayRoot.querySelector('#p-tutorial')?.addEventListener('click', () => {
        this.startTutorial(0);
      });
      this.overlayRoot.querySelector('#p-quit')?.addEventListener('click', () => {
        if (this.isOnlineGuest) {
          this.leaveOnlineMatch();
          return;
        }
        this.guestReady=this.p1Ready=false;
        this.phase = 'lobby';
        this.ball.active = false;
        this.courtScene.setMode('match');
        this.broadcastState();
        if (this.mode === 'online_1v1') {
          this.sendHostBallEvent('clear');
          this.sendHostState();
        }
        this.overlayDirty = true;
        this.hudStateDirty = true;
      });
      return;
    }

    if (this.phase === 'result') {
      const isGuest = this.isOnlineGuest;
      const isOnline = this.mode === 'online_1v1';
      const mySlot: PlayerSlot = isGuest ? 2 : 1;
      const won = this.rules.winner === mySlot;
      const myWins = isGuest ? this.series.p2 : this.series.p1;
      const rivalWins = isGuest ? this.series.p1 : this.series.p2;
      const accepted=isOnline && (isGuest?this.guestLocalReady:this.p1Ready);
      const requested=isOnline && (isGuest?this.p1Ready:this.guestReady);
      const complete=isOnline && seriesWon(this.bestOf,myWins,rivalWins);
      const serveNext = ((myWins + rivalWins) % 2 === 1) === isGuest;
      const myName = this.getCharProfile(this.playerCharacter).name;
      const oppName = isOnline ? this.getCharProfile(this.cpuCharacter).name : this.getCharProfile(this.cpuCharacter).name;
      const st = isGuest && this.guestHostStats ? this.guestHostStats : this.buildOnlineStats();
      const myHits = isGuest ? st.p2Hits : st.p1Hits;
      const myPerf = isGuest ? st.p2PerfectHits : st.p1PerfectHits;
      const myWin = isGuest ? st.p2Winners : st.p1Winners;
      const myFault = isGuest ? st.p2Faults : st.p1Faults;
      const perfectPct = myHits > 0 ? Math.round((myPerf / myHits) * 100) : 0;
      const topShots = Object.entries(st.shotCounts)
        .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
        .slice(0, 5)
        .map(([shot, count]) => `<span class="stat-shot-chip">${shot.toUpperCase()} ${count}</span>`)
        .join('');

      this.overlayRoot.innerHTML = `
        <div class="overlay-backdrop">
          <div class="panel-card narrow" style="width:min(620px,100%)">
            <div class="section-label">${myName} vs ${oppName} · ${this.ruleset === 'padel_walls' ? 'Padel Glass' : 'Classic'} · To ${this.targetScore} · Win by 2</div>
            <h2 style="margin:0;font-size:3rem;color:${won ? '#38e29d' : '#ff6b4a'}">${won ? 'You Win!' : `${oppName} Wins`}</h2>
            <button class="profile-link" data-account id="xp-result"></button>
            ${unlockHint(xp())}
            ${isOnline ? `<div class="lobby-pill">${this.bestOf===1?'Rematch series':'Best of '+this.bestOf} · You ${myWins} – ${rivalWins} Rival · ${complete?(myWins>rivalWins?'Series won!':'Series lost'):serveNext?'You serve next':'Rival serves next'}</div>` : ''}
            <div class="xp-line"><span>Level ${level(xp())}</span><div><i style="width:${xp()%100}%"></i></div>${xp()%100} / 100 XP</div>
            <div class="result-score final-score"><img crossorigin="anonymous" src="${imageUrl(`/portraits/${this.playerCharacter}.webp`)}" alt="">${isGuest ? this.rules.p2 : this.rules.p1} – ${isGuest ? this.rules.p1 : this.rules.p2}<img crossorigin="anonymous" src="${imageUrl(`/portraits/${this.cpuCharacter}.webp`)}" alt=""></div>
            <div class="stats-grid">
              <div class="stat-tile"><span>Longest Rally</span><strong>${this.rules.longestRally}${this.rules.longestRally>=GAME_CONFIG.juices.blazingThreshold?' · Blazing':this.rules.longestRally>=GAME_CONFIG.juices.onFireThreshold?' · On fire':''}</strong></div>
              <div class="stat-tile"><span>Fastest Shot</span><strong>${st.fastestShotKmh} km/h</strong></div>
              <div class="stat-tile"><span>Perfect %</span><strong>${perfectPct}%</strong></div>
              <div class="stat-tile"><span>Winners / Faults</span><strong>${myWin} / ${myFault}</strong></div>
            </div>
            ${topShots ? `<div class="shot-breakdown">${topShots}</div>` : ''}
            <button type="button" class="btn review-game" id="r-analysis">Match analysis &amp; heatmaps</button>
            <div class="row-2">
              <button type="button" class="btn btn-primary" id="r-rematch"  ${accepted?'disabled':''}>${accepted?'Waiting for rival':requested?'Accept & play':complete?'New series':isOnline && this.bestOf>1?'Next game':'Rematch'}</button>
              <button type="button" class="btn btn-outline" id="r-lobby">${isGuest ? 'Leave 1v1' : 'Lobby'}</button>
            </div>
          </div>
        </div>
      `;
      this.overlayRoot.querySelector('#xp-result')!.textContent = this.record.message || 'Match history';
      this.overlayRoot.querySelector('#r-analysis')?.addEventListener('click',()=>showAnalysis(this.analysis,[
        {label:'You · '+myName,seats:[isGuest?2:0]},
        {label:(isOnline?'Rival':'AI')+' · '+oppName,seats:[isGuest?0:2]}
      ]));
      this.overlayRoot.querySelector('#r-rematch')?.addEventListener('click', () => {
        if(isOnline) this.requestNextGame(mySlot);
        else this.startSelectedMode();
      });
      this.overlayRoot.querySelector('#r-lobby')?.addEventListener('click', () => {
        if (this.isOnlineGuest) {
          this.leaveOnlineMatch();
          return;
        }
        this.guestReady=this.p1Ready=false;
        this.phase = 'lobby';
        this.ball.active = false;
        this.broadcastState();
        if (this.mode === 'online_1v1') {
          this.sendHostBallEvent('clear');
          this.sendHostState();
        }
        this.overlayDirty = true;
        this.hudStateDirty = true;
      });
    }
  }

  private lastTelemetryPaint = 0;
  private updateTelemetryDom(): void {
    const body = document.getElementById('telemetry-body');
    if (!body || !this.latestSensor || !body.closest('details[open]')) return;
    if (performance.now()-this.lastTelemetryPaint < 66) return;
    this.lastTelemetryPaint = performance.now();
    if (performance.now() - this.latestSensorAt > 4000) return;

    const s = this.latestSensor;
    const aMag = Math.hypot(s.ax, s.ay, s.az);
    const rMag = Math.hypot(s.ra, s.rb, s.rg);
    const aPct = Math.min(100, (aMag / 30) * 100);
    const rPct = Math.min(100, (rMag / 500) * 100);
    const tiltPct = Math.min(100, Math.max(0, ((s.gz + 12) / 24) * 100));

    body.innerHTML = `
      <div class="bar-row"><span>Accel</span><div class="bar-track"><div class="bar-fill" style="width:${aPct}%"></div></div><span>${aMag.toFixed(1)}</span></div>
      <div class="bar-row"><span>Rotation</span><div class="bar-track"><div class="bar-fill rot" style="width:${rPct}%"></div></div><span>${rMag.toFixed(0)}°/s</span></div>
      <div class="bar-row"><span>Tilt Z</span><div class="bar-track"><div class="bar-fill tilt" style="width:${tiltPct}%"></div></div><span>${s.gz.toFixed(1)}</span></div>
      <div style="color:#9ac0d6;font-size:0.78rem">a=(${s.ax.toFixed(1)}, ${s.ay.toFixed(1)}, ${s.az.toFixed(1)}) · r=(${s.ra.toFixed(0)}, ${s.rb.toFixed(0)}, ${s.rg.toFixed(0)})</div>
    `;
  }
}

if (typeof document !== 'undefined') void boot(() => new PhonePadelScreenApp());
