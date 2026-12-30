import { Victory } from './victory.js';
import { shadowFalloff, graphicsOptions, renderRatio, graphicsPicker, quality, type Quality } from './finish.js';
import { PaddlePreview, type PaddlePose } from '../shared/paddlePose.js';
import { loadModel } from './loadModel.js';
import { finishes, defaultGear, type Gear } from '../shared/progression.js';
import { batchAvatarParts } from './avatarGeometry.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GAME_CONFIG } from '../shared/config.js';
import { getNetHeightAt } from '../shared/physics.js';
import type { ArenaHandle } from './arenaKit.js';
import { isGlbArenaTheme, loadGlbArena } from './glbArenas.js';
import { buildDestination } from './destinationArenas.js';
import type {
  CharacterId,
  CourtRuleset,
  CourtSide,
  CourtTheme,
  Handedness,
  PlayerSlot,
  ShotType,
  SwingSide,
  Vec3,
} from '../shared/types.js';

export const SHOT_COLORS: Record<ShotType, string> = {
  serve: '#ffe938',
  dink: '#38e29d',
  drop: '#5ce6b8',
  drive: '#ffd34e',
  topspin: '#c87dff',
  slice: '#4adfff',
  volley: '#ff9e4a',
  lob: '#ffffff',
  bandeja: '#36c9f2',
  smash: '#ff4858',
};

interface ArticulatedRigData {
  actor: THREE.Object3D;
  joints: Record<string, THREE.Object3D>;
  rest: Record<string, THREE.Quaternion>;
  paddleSocket: THREE.Object3D | null;
  paddleBasePos: THREE.Vector3;
  paddleBaseRot: THREE.Euler;
}



export interface AvatarRig {
  preview?: PaddlePreview;
  root: THREE.Group;
  upperPivot: THREE.Group;
  body: THREE.Object3D;
  head: THREE.Object3D | null;
  rightArm: THREE.Object3D;
  leftArm: THREE.Object3D | null;
  armPivot: THREE.Object3D;
  offArmPivot: THREE.Object3D | null;
  paddleGroup: THREE.Object3D;
  paddleBasePos: THREE.Vector3;
  paddleBaseRot: THREE.Euler;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  isGlb: boolean;
  articulated?: ArticulatedRigData;
  facingZ: -1 | 1;
  baseUpperY: number;
  baseArmRot: THREE.Euler;
  baseOffArmRot: THREE.Euler;
  characterId?: CharacterId;
  swingTimer: number;
  swingDuration: number;
  swingSide: SwingSide;
  swingShot: ShotType;
  hand: Handedness;
  walkPhase: number;
  stepSpeed?: number;
  cadence?: number;
  lateral?: number;
  forward?: number;
  plant?: number;
  contactRotation?: THREE.Quaternion;
  follow?:number;
  contact?: Vec3;
  reach?: number;
  bend?: number;
}

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface Ripple {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

function createNetTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(20, 32, 42, 0.72)';
  ctx.lineWidth = 4;
  for (let i = 0; i <= 128; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 128);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(128, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 3);
  return tex;
}

function createPickleballTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffe938';
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = '#d4b800';
  const holes = [
    [16, 16], [48, 16], [80, 16], [112, 16],
    [32, 32], [64, 32], [96, 32],
    [16, 48], [48, 48], [80, 48], [112, 48],
  ];
  for (const [x, y] of holes) {
    ctx.beginPath();
    ctx.arc(x!, y!, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }
  return new THREE.CanvasTexture(canvas);
}

export type TimingRingState = 'hidden' | 'approaching' | 'window' | 'perfect';

export class CourtScene {
  private victory?:Victory;
  celebrate(wins:number){
    if(this.victory)return false;
    const rig=this.rig(this.viewPlayer);
    const name=GAME_CONFIG.characters.find(c=>c.id===rig.characterId)?.name;
    if(!name)return false;
    this.victory=new Victory(rig,wins,name);
    this.triggerCrowdCheer(1);
    return true;
  }
  endCelebration(){
    if(!this.victory)return;
    this.victory.dispose();
    this.victory=undefined;
    this.lastShadowMs=-Infinity;
  }

  private quality:Quality=(()=>{
    const preset=window.innerWidth>=1280?'Auto':'Performance';
    try {return quality(localStorage.getItem('phonepadel.graphics')??preset);} catch {return preset;}
  })();
  get graphicsMode(){return this.quality;}
  nextGraphics(){
    const choices=graphicsOptions;
    this.chooseGraphics(choices[(choices.indexOf(this.quality)+1)%choices.length]!);
  }
  get graphicsPicker() {return graphicsPicker(this.quality);}
  chooseGraphics(value:string) {
    const next=quality(value);
    // MSAA is fixed at context creation. Recreate only across the Low boundary.
    if ((next==='Low') !== (this.quality==='Low')) {
      const previous=this.renderer;
      this.renderer=this.makeRenderer(next==='Low',previous.toneMappingExposure);
      previous.domElement.replaceWith(this.renderer.domElement);
      this.scene.traverse(o=>{
        if(o instanceof THREE.DirectionalLight && o.shadow.map) {
          o.shadow.map.dispose();
          o.shadow.map=null;
        }
      });
      previous.dispose();
      previous.forceContextLoss();
      this.lastShadowMs=-Infinity;
      this.warmEffects=true;
    }
    this.quality=next;
    try {localStorage.setItem('phonepadel.graphics',this.quality);} catch { /* session only */ }
    this.pendingScale=undefined;
    this.shakeStrength=0;
    this.fastHistory=this.fastFrames=this.lateFrames=0;
    this.smoothWindows=this.sampleSeconds=this.sampleFrames=this.slowFrames=0;
    this.renderScale=1;
    this.effectLevel=this.minimumLoad;
    this.resizeRenderer();
  }
  private get minimumLoad() {
    // Spend the 2K budget on detail while retaining the steady Performance camera.
    if(this.quality==='Low') return 3;
    if(this.quality==='Performance'||this.quality==='2K') return 2;
    return this.quality==='Balanced'?1:0;
  }

  renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;

  private turnMarker?: THREE.Sprite;

  private showTurn(pos:Vec3|undefined) {
    if(!pos) {
      if(this.turnMarker) this.turnMarker.visible=false;
      return;
    }
    if(!this.turnMarker) {
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=128;
      const ctx=canvas.getContext('2d')!;
      ctx.beginPath();
      ctx.moveTo(25,39);ctx.lineTo(64,51);ctx.lineTo(103,39);
      ctx.lineTo(64,94);ctx.closePath();
      ctx.shadowColor='#35ffbd';ctx.shadowBlur=17;
      ctx.fillStyle='#5affca';ctx.fill();ctx.fill();
      ctx.shadowBlur=0;
      ctx.lineJoin='round';ctx.lineWidth=7;ctx.strokeStyle='#063e42';ctx.stroke();
      ctx.lineWidth=3;ctx.strokeStyle='#e5fff3';ctx.stroke();
      const map=new THREE.CanvasTexture(canvas);
      map.colorSpace=THREE.SRGBColorSpace;
      this.turnMarker=new THREE.Sprite(new THREE.SpriteMaterial({
        map,transparent:true,depthWrite:false,toneMapped:false
      }));
      this.turnMarker.scale.setScalar(.70);
      this.scene.add(this.turnMarker);
    }
    this.turnMarker.visible=true;
    this.turnMarker.position.set(pos.x,2.26+.045*Math.sin(performance.now()*.005),pos.z);
  }

  private ballMesh: THREE.Mesh;
  private shadowMesh: THREE.Mesh;
  private readonly footShadows=new THREE.InstancedMesh(
    new THREE.PlaneGeometry(.78,.64).rotateX(-Math.PI/2),
    new THREE.MeshBasicMaterial({map:shadowFalloff(),color:0x031525,
      opacity:.33,transparent:true,depthWrite:false}),8);
  private readonly footTransform=new THREE.Matrix4();

  private groundPlayers(first:Vec3,second:Vec3,partners?:readonly {pos:Vec3}[]){
    const shadows=this.footShadows;
    shadows.count=this.mode==='wall_rally'?2:partners?8:4;
    for(let i=0;i<shadows.count/2;i++){
      const p=i===0?first:i===1?second:partners![i-2]!.pos;
      const rig=i===0?this.p1Avatar:i===1?this.p2Avatar:this.partners[i-2]!;
      const jump=Math.max(0,rig.root.position.y);
      for(let foot=0;foot<2;foot++){
        const leg=foot===0?rig.leftLeg:rig.rightLeg;
        const side=foot===0?1:-1;
        const weight=(rig.plant??0)*side;
        const scale=1-.6*jump+.12*weight;
        const x=p.x+rig.facingZ*(side*.155+.68*Math.sin(leg.rotation.z));
        const z=p.z-rig.facingZ*.7*Math.sin(leg.rotation.x);
        shadows.setMatrixAt(2*i+foot,this.footTransform.makeScale(scale,1,scale).setPosition(x,.014,z));
      }
    }
    shadows.instanceMatrix.needsUpdate=true;
  }
  private landingRing: THREE.Mesh;
  private timingRing: THREE.Mesh;
  private serveBoxHighlight: THREE.Mesh;
  private kitchenHighlightGroup: THREE.Group;
  private trajectoryLine: THREE.Line;
  private netGroup: THREE.Group;
  private wallGroup: THREE.Group;
  private fireBorderGroup: THREE.Group;
  private scoreboard?: Parameters<NonNullable<ArenaHandle['setScoreboard']>>;
  private loadingArenas = new Map<CourtTheme, Promise<ArenaHandle>>();
  private arenaCache = new Map<CourtTheme, ArenaHandle>();
  private activeArena: ArenaHandle;
  private currentRuleset: CourtRuleset = 'classic';
  private crowdCheer = 0;
  private fireLevel: 0 | 1 | 2 = 0;
  private p1Avatar: AvatarRig;
  private p2Avatar: AvatarRig;
  private partners: AvatarRig[] = [];
  private rig(slot: 1|2|3|4) {
    return slot===1 ? this.p1Avatar : slot===2 ? this.p2Avatar : this.partners[slot-3]!;
  }
  setDoubles(on: boolean) {
    if (on && !this.partners.length) {
      this.partners = [this.buildAvatar('#38e29d','#ffffff','#ffd34e',-1),
        this.buildAvatar('#785aff','#ffffff','#56c6ff',1)];
      this.scene.add(...this.partners.map(p=>p.root));
    }
    for (const p of this.partners) p.root.visible=on;
  }
  private gltfLoader = new GLTFLoader();
  private loadingCharacters = new Set<CharacterId>();
  private glbCache = new Map<CharacterId, THREE.Group>();
  private desiredCharacters: Record<1|2|3|4, CharacterId> = { 3:'maya', 4:'ryan', 1: 'jake', 2: 'maya' };
  private particles: Particle[] = [];
  private ripples: Ripple[] = [];
  private readonly trail: THREE.InstancedMesh<THREE.SphereGeometry,THREE.MeshBasicMaterial>;
  private readonly trailMatrix=new THREE.Matrix4();
  private readonly trailPoint=new THREE.Vector3();
  private readonly trailPool=Array.from({length:16},()=>new THREE.Vector3());
  private trailPositions: THREE.Vector3[] = [];
  private trailElapsed=0;
  private lastTrailPoint=new THREE.Vector3();
  private trailColor = new THREE.Color('#ffe938');
  private particleGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
  private lastShadowMs = -Infinity;
  private lastSceneryMs = -Infinity;
  private warmEffects=true;
  private shakeStrength = 0;
  private cameraTargetPos = new THREE.Vector3();
  private cameraTargetLook = new THREE.Vector3();
  private mode: 'match' | 'wall_rally' = 'match';
  private viewPlayer: PlayerSlot = 1;
  private themeRequestId = 0;
  private desiredTheme: CourtTheme = 'sakura';
  private onArenaStatus?: (theme: CourtTheme, loading: boolean, failed?: boolean) => void;

  private makeRenderer(low:boolean,exposure:number) {
    const renderer=new THREE.WebGLRenderer({antialias:!low,powerPreference:'high-performance'});
    renderer.shadowMap.enabled=!low;
    renderer.shadowMap.autoUpdate=false;
    renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure=exposure;
    return renderer;
  }

  constructor(container: HTMLElement) {
    this.renderer=this.makeRenderer(this.quality==='Low',1.08);
    this.effectLevel=this.minimumLoad;
    this.resizeRenderer();
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#141a26');
    this.scene.fog = new THREE.Fog('#141a26', 52, 135);

    this.camera = new THREE.PerspectiveCamera(
      GAME_CONFIG.camera.fov,
      window.innerWidth / window.innerHeight,
      0.1,
      650, // Room for sky domes beyond the court.
    );
    const camPos = GAME_CONFIG.camera.singlesPos;
    this.camera.position.set(camPos.x, camPos.y, camPos.z);
    this.cameraTargetPos.set(camPos.x, camPos.y, camPos.z);
    const look = GAME_CONFIG.camera.singlesLookAt;
    this.cameraTargetLook.set(look.x, look.y, look.z);
    this.camera.lookAt(this.cameraTargetLook);

    this.activeArena = this.getOrCreateArena('sakura');
    this.scene.add(this.activeArena.group);
    this.scene.background=new THREE.Color(this.activeArena.sky.bg);
    this.scene.fog=new THREE.Fog(...this.activeArena.sky.fog);
    this.netGroup = this.buildNet();
    this.wallGroup = this.buildPracticeWall();
    this.wallGroup.visible = false;
    this.fireBorderGroup = this.buildFireBorder();
    this.fireBorderGroup.visible = false;

    this.p1Avatar = this.buildAvatar('#ff6b4a', '#ffffff', '#ffd34e', -1);
    this.p1Avatar.root.position.set(0, 0, GAME_CONFIG.hitting.playerContactZ);
    this.scene.add(this.p1Avatar.root);

    this.p2Avatar = this.buildAvatar('#2d7dff', '#f0f7ff', '#38e29d', 1);
    this.p2Avatar.root.position.set(0, 0, -GAME_CONFIG.hitting.playerContactZ);
    this.scene.add(this.p2Avatar.root);

    // Ball (slightly oversized for 3 m TV readability)
    const visualBallRadius = GAME_CONFIG.ball.radius * 1.48;
    this.ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(visualBallRadius, 20, 14),
      new THREE.MeshStandardMaterial({
        map: createPickleballTexture(),
        roughness: 0.32,
        metalness: 0.05,
        emissive: '#ffd900',
        emissiveIntensity: 0.25,
      }),
    );
    // Keep the silhouette readable against pale skies without a bloom pass.
    (this.ballMesh.material as THREE.MeshStandardMaterial).onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
        float rim = 1.0 - clamp(dot(normalize(vViewPosition),normal),0.0,1.0);
        outgoingLight *= 1.0 - 0.82*smoothstep(0.32,0.84,rim);
        #include <opaque_fragment>
      `);
    };
    // The projected contact shadow tracks every displayed position. A second
    // shadow baked into a throttled light pass looks like a stationary ball.
    this.ballMesh.castShadow = false;
    this.scene.add(this.ballMesh);

    // Color-coded glowing ball trail
    const trailGeo = new THREE.SphereGeometry(visualBallRadius * 0.88, 10, 8);
    // One draw call for all beads. Opacity is constant per instance.
    const material=new THREE.MeshBasicMaterial({transparent:true,depthWrite:false});
    material.color=this.trailColor;
    const alpha=Float32Array.from({length:15},(_,i)=>.32*Math.max(0,1-i/8)**2);
    trailGeo.setAttribute('trailAlpha',new THREE.InstancedBufferAttribute(alpha,1));
    material.onBeforeCompile=shader=>{
      shader.vertexShader='attribute float trailAlpha; varying float fadeAlpha;\n'+
        shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nfadeAlpha=trailAlpha;');
      shader.fragmentShader='varying float fadeAlpha;\n'+
        shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.a*=fadeAlpha;');
    };
    this.trail=new THREE.InstancedMesh(trailGeo,material,15);
    this.trail.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.trail.frustumCulled=false;
    this.trail.visible=false;
    this.scene.add(this.trail);

    // Soft contact shadow
    this.shadowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(visualBallRadius * 4.6,visualBallRadius * 4.6),
      new THREE.MeshBasicMaterial({
        map:shadowFalloff(),
        color: '#062030',
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      }),
    );
    this.shadowMesh.rotation.x = -Math.PI / 2;
    this.shadowMesh.position.y = 0.017;
    this.scene.add(this.shadowMesh);
    // A single batch keeps shoes grounded even between shadow-map updates.
    this.footShadows.frustumCulled=false;
    this.footShadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.footShadows.count=0;
    this.scene.add(this.footShadows);

    // Landing prediction ring marker
    this.landingRing = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.34, 28),
      new THREE.MeshBasicMaterial({
        color: '#ffe938',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.landingRing.rotation.x = -Math.PI / 2;
    this.landingRing.position.y = 0.026;
    this.landingRing.visible = false;
    this.scene.add(this.landingRing);

    // Diegetic timing ring around Player 1 (shows sweet spot right on court!)
    this.timingRing = new THREE.Mesh(
      new THREE.RingGeometry(0.72, 0.86, 36),
      new THREE.MeshBasicMaterial({
        color: '#56c6ff',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.timingRing.rotation.x = -Math.PI / 2;
    this.timingRing.position.y = 0.03;
    this.timingRing.visible = false;
    this.scene.add(this.timingRing);

    // Legal diagonal service box highlight (visible while awaiting serve)
    const boxW = GAME_CONFIG.court.halfWidth;
    const boxL = GAME_CONFIG.court.halfLength - GAME_CONFIG.court.kitchenDepth;
    this.serveBoxHighlight = new THREE.Mesh(
      new THREE.PlaneGeometry(boxW - 0.12, boxL - 0.12),
      new THREE.MeshBasicMaterial({
        color: '#ffe938',
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.serveBoxHighlight.rotation.x = -Math.PI / 2;
    this.serveBoxHighlight.position.y = 0.012;
    this.serveBoxHighlight.visible = false;
    this.scene.add(this.serveBoxHighlight);

    // Kitchen (NVZ) highlight overlay for tutorial rule lessons
    this.kitchenHighlightGroup = new THREE.Group();
    const nvzHighlightMat = new THREE.MeshBasicMaterial({
      color: '#ff6b4a',
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const nvzW = GAME_CONFIG.court.width;
    const nvzD = GAME_CONFIG.court.kitchenDepth;
    for (const zSign of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(nvzW, nvzD), nvzHighlightMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(0, 0.014, zSign * (nvzD / 2));
      this.kitchenHighlightGroup.add(m);
    }
    this.kitchenHighlightGroup.visible = false;
    this.scene.add(this.kitchenHighlightGroup);

    // Smooth 3D trajectory arc ribbon (used in Tutorial demos!)
    const arcGeo = new THREE.BufferGeometry();
    arcGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(2 * 3), 3));
    this.trajectoryLine = new THREE.Line(
      arcGeo,
      new THREE.LineBasicMaterial({
        color: '#ffe938',
        transparent: true,
        opacity: 0.9,
      }),
    );
    this.trajectoryLine.visible = false;
    this.scene.add(this.trajectoryLine);

    this.initParticles();
    this.initRipples();

    window.addEventListener('resize', this.handleResize);
  }

  dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
  }

  setArenaStatusListener(
    fn: (theme: CourtTheme, loading: boolean, failed?: boolean) => void,
  ): void {
    this.onArenaStatus = fn;
  }

  private getOrCreateProceduralArena(theme: Parameters<typeof buildDestination>[0]): ArenaHandle {
    const cached = this.arenaCache.get(theme);
    if (cached) return cached;
    const created = buildDestination(theme);
    this.arenaCache.set(theme, created);
    return created;
  }

  private getOrCreateArena(theme: CourtTheme): ArenaHandle {
    if (isGlbArenaTheme(theme)) {
      return this.arenaCache.get(theme) ?? this.getOrCreateProceduralArena('sakura');
    }
    return this.getOrCreateProceduralArena(theme);
  }

  setMode(mode: 'match' | 'wall_rally'): void {
    if (this.mode !== mode) this.clearTrail();
    this.mode = mode;
    this.netGroup.visible = mode === 'match' && !this.activeArena.hasBuiltInNet;
    this.wallGroup.visible = mode === 'wall_rally';
    this.p2Avatar.root.visible = mode === 'match';
    this.syncEnclosureVisibility();
  }

  private styles:Record<1|2|3|4,Gear>={1:defaultGear,2:defaultGear,3:defaultGear,4:defaultGear};
  private blades=new Map<number,THREE.MeshStandardMaterial>();
  private originals=new WeakMap<THREE.Mesh,THREE.Material|THREE.Material[]>();
  private lastStroke:1|2|3|4=1;

  setGear(gear:Gear,slot:1|2|3|4=this.viewPlayer) {
    const repaint=this.styles[slot].paddle!==gear.paddle;
    this.styles[slot]=gear;
    if(repaint) this.paintPaddle(slot);
  }
  private paintPaddle(slot:1|2|3|4) {
    const rig=this.rig(slot);
    if(!rig?.isGlb || rig.paddleGroup===rig.rightArm) return;
    const id=this.styles[slot].paddle, color=finishes[id]?.color;
    let blade=this.blades.get(id);
    if(color && !blade){
      blade=new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:.22,roughness:.4,metalness:.12});
      this.blades.set(id,blade);
    }
    rig.paddleGroup.traverse(child=>{
      if(!(child instanceof THREE.Mesh)) return;
      if(!this.originals.has(child)) this.originals.set(child,child.material);
      child.material=blade??this.originals.get(child)!;
    });
  }
  setViewPlayer(slot: PlayerSlot): void {
    this.viewPlayer=slot;
  }

  setRuleset(ruleset: CourtRuleset): void {
    this.currentRuleset = ruleset;
    this.syncEnclosureVisibility();
  }

  setTheme(theme: CourtTheme): void {
    if (this.desiredTheme === theme &&
        (this.loadingArenas.has(theme) || this.arenaCache.get(theme) === this.activeArena)) return;
    this.desiredTheme = theme;
    const reqId = ++this.themeRequestId;
    const cached = this.arenaCache.get(theme);
    if (cached) {
      this.applyArena(theme, cached);
      this.onArenaStatus?.(theme, false);
      return;
    }
    if (!isGlbArenaTheme(theme)) {
      this.applyArena(theme, this.getOrCreateProceduralArena(theme));
      this.onArenaStatus?.(theme, false);
      return;
    }
    this.onArenaStatus?.(theme, true);
    const pending = this.loadingArenas.get(theme) ?? loadGlbArena(theme, this.gltfLoader);
    this.loadingArenas.set(theme, pending);
    void pending
      .finally(() => this.loadingArenas.delete(theme))
      .then((arena) => {
        this.arenaCache.set(theme, arena);
        if (this.themeRequestId === reqId && this.desiredTheme === theme) {
          this.applyArena(theme, arena);
          this.onArenaStatus?.(theme, false);
        }
      })
      .catch(() => {
        if (this.themeRequestId === reqId) {
          this.onArenaStatus?.(theme, false, true);
        }
      });
  }

  private applyArena(theme: CourtTheme, next: ArenaHandle): void {
    this.lastShadowMs = -Infinity;
    if (this.activeArena !== next) {
      this.warmEffects=true;
      this.scene.remove(this.activeArena.group);
      this.activeArena = next;
      this.scene.add(this.activeArena.group);
    }
    if (this.scoreboard) next.setScoreboard?.(...this.scoreboard);
    const t = GAME_CONFIG.themes[theme];
    this.scene.background = new THREE.Color(next.sky.bg);
    this.scene.fog = new THREE.Fog(next.sky.fog[0], next.sky.fog[1], next.sky.fog[2]);
    this.renderer.toneMappingExposure = t.exposure;
    this.netGroup.visible = this.mode === 'match' && !next.hasBuiltInNet;
    this.syncEnclosureVisibility();
  }

  private syncEnclosureVisibility(): void {
    this.activeArena.setRuleset(this.currentRuleset, this.mode === 'wall_rally');
  }

  triggerCrowdCheer(strength = 1.0): void {
    this.crowdCheer = Math.max(this.crowdCheer, Math.min(1, strength));
  }

  setArenaScoreboard(
    p1Name: string,
    p1Score: number,
    p2Name: string,
    p2Score: number,
    subtitle?: string,
  ): void {
    this.scoreboard = [p1Name, p1Score, p2Name, p2Score, subtitle];
    this.activeArena.setScoreboard?.(...this.scoreboard);
  }

  setFireLevel(level: 0 | 1 | 2): void {
    this.fireLevel = level;
    this.fireBorderGroup.visible = level > 0;
  }

  setCustomTrailColor(hex: string, slot:PlayerSlot=1): void {
    this.lastStroke=slot;
    this.trailColor.set(hex);
  }

  spawnGlassRipple(pos: Vec3, wall: 'back' | 'side'): void {
    for (const r of this.ripples) {
      if (r.life > 0) continue;
      r.life = 0.4;
      r.maxLife = 0.4;
      r.mesh.visible = true;
      r.mesh.position.set(pos.x, Math.max(0.25, pos.y), pos.z);
      r.mesh.rotation.set(0, wall === 'side' ? Math.PI / 2 : 0, 0);
      r.mesh.scale.setScalar(0.35);
      (r.mesh.material as THREE.MeshBasicMaterial).color.set('#7beeff');
      break;
    }
  }

  setKitchenHighlight(visible: boolean): void {
    this.kitchenHighlightGroup.visible = visible;
  }

  setTrajectoryArc(points: Vec3[], colorHex = '#ffe938'): void {
    if (points.length < 2) {
      this.trajectoryLine.visible = false;
      return;
    }
    const arr = new Float32Array(points.length * 3);
    for (let i = 0; i < points.length; i++) {
      const pt = points[i]!;
      arr[i * 3] = pt.x;
      arr[i * 3 + 1] = Math.max(0.03, pt.y);
      arr[i * 3 + 2] = pt.z;
    }
    this.trajectoryLine.geometry.dispose();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    this.trajectoryLine.geometry = geo;
    (this.trajectoryLine.material as THREE.LineBasicMaterial).color.set(colorHex);
    this.trajectoryLine.visible = true;
  }

  clearTrajectoryArc(): void {
    this.trajectoryLine.visible = false;
  }

  setShotColor(shot: ShotType, slot:1|2|3|4=1): void {
    this.lastStroke=slot;
    this.trailColor.set(finishes[this.styles[slot].trail]?.color || SHOT_COLORS[shot]);
  }

  clearTrail(): void {
    this.trailPositions.length=0;
    this.trailElapsed=0;
    this.trail.visible=false;
  }

  sweetSpot(pos:Vec3) {
    this.spawnBurst(pos,'#ffe37e',12,2.8);
    this.spawnBurst(pos,'#fffbe8',6,1.6);
  }

  previewPaddle(slot:1|2|3|4,pose:PaddlePose) {
    const rig=this.rig(slot);
    (rig.preview??=new PaddlePreview()).receive(pose,performance.now());
  }

  triggerSwingAnim(slot: 1|2|3|4, side: SwingSide, shot: ShotType = 'drive', contact?: Vec3): void {
    const rig = this.rig(slot);
    const durationMap: Record<ShotType, number> = {
      serve: 0.48,
      dink: 0.34,
      drop: 0.38,
      drive: 0.38,
      topspin: 0.4,
      slice: 0.4,
      volley: 0.24,
      lob: 0.44,
      bandeja: 0.46,
      smash: 0.44,
    };
    rig.swingDuration = durationMap[shot];
    // Confirmed hits arrive on the impact frame. Only practice/miss
    // animations should start from the backswing.
    rig.contact=contact ? {...contact} : undefined;
    rig.swingTimer = rig.swingDuration * (contact ? (rig.articulated ? .4 : .66) : 1);
    rig.swingSide = side;
    rig.swingShot = shot;
  }

  setAvatarHand(slot: 1|2|3|4, hand: Handedness): void {
    const rig = this.rig(slot);
    if (rig.hand === hand) return;
    rig.hand = hand;
    if (rig.articulated) {
      const targetElbow = rig.articulated.joints[hand === 'left' ? 'Elbow_L' : 'Elbow_R'];
      const socket = rig.articulated.paddleSocket;
      if (targetElbow && socket) {
        targetElbow.add(socket);
        socket.position.set(
          hand === 'left' ? -rig.articulated.paddleBasePos.x : rig.articulated.paddleBasePos.x,
          rig.articulated.paddleBasePos.y,
          rig.articulated.paddleBasePos.z,
        );
        socket.rotation.set(
          rig.articulated.paddleBaseRot.x,
          hand === 'left' ? -rig.articulated.paddleBaseRot.y : rig.articulated.paddleBaseRot.y,
          hand === 'left' ? -rig.articulated.paddleBaseRot.z : rig.articulated.paddleBaseRot.z,
        );
      }
      return;
    }
    if (rig.isGlb && rig.leftArm) {
      // Reparent paddle cleanly to the chosen hand & mirror local X offset/tilt!
      const targetArm = hand === 'left' ? rig.leftArm : rig.rightArm;
      const offArm = hand === 'left' ? rig.rightArm : rig.leftArm;
      targetArm.add(rig.paddleGroup);
      rig.paddleGroup.position.set(
        hand === 'left' ? -rig.paddleBasePos.x : rig.paddleBasePos.x,
        rig.paddleBasePos.y,
        rig.paddleBasePos.z,
      );
      rig.paddleGroup.rotation.set(
        rig.paddleBaseRot.x,
        hand === 'left' ? -rig.paddleBaseRot.y : rig.paddleBaseRot.y,
        hand === 'left' ? -rig.paddleBaseRot.z : rig.paddleBaseRot.z,
      );
      rig.armPivot = targetArm;
      rig.offArmPivot = offArm;
      rig.armPivot.rotation.order = 'YXZ';
      if (rig.offArmPivot) rig.offArmPivot.rotation.order = 'YXZ';
    } else if (!rig.isGlb) {
      rig.armPivot.position.x = (hand === 'right' ? 1 : -1) * 0.34;
    }
  }

  setCharacter(slot: 1|2|3|4, charId: CharacterId): void {
    this.desiredCharacters[slot] = charId;
    const cached = this.glbCache.get(charId);
    if (cached) {
      this.applyGlbCharacter(slot, charId, cached);
      return;
    }
    const profile = GAME_CONFIG.characters.find(c => c.id === charId);
    if (!profile || this.loadingCharacters.has(charId)) return;
    this.loadingCharacters.add(charId);
    void loadModel(this.gltfLoader, profile.modelUrl).then(gltf => {
      this.loadingCharacters.delete(charId);
      batchAvatarParts(gltf.scene);
      this.glbCache.set(charId,gltf.scene);
      // A selection can change while the model is loading; share one request across seats.
      for (const seat of [1,2,3,4] as const) {
        if (seat > 2 && !this.partners.length) continue;
        if (this.desiredCharacters[seat] === charId) this.applyGlbCharacter(seat,charId,gltf.scene);
      }
    }).catch(() => this.loadingCharacters.delete(charId));
  }

  private applyGlbCharacter(slot: 1|2|3|4, charId: CharacterId, template: THREE.Group): void {
    const oldRig = this.rig(slot);
    if (oldRig.characterId === charId) return;
    const facingZ: -1 | 1 = slot === 1 || slot === 3 ? -1 : 1;

    const root = new THREE.Group();
    root.position.copy(oldRig.root.position);
    root.visible = oldRig.root.visible;

    const modelClone = template.clone(true);
    // GLB characters face +Z natively; P1 faces -Z across the net (rotate 180 deg around Y).
    modelClone.rotation.y = facingZ === -1 ? Math.PI : 0;
    modelClone.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    root.add(modelClone);

    // Detect the new Blender-authored articulated rig (`kai`, `mira`, `rowan`) via `asset_role === 'player'`.
    let actor: THREE.Object3D | null = null;
    modelClone.traverse((o) => {
      if (o.userData?.asset_role === 'player') actor = o;
    });
    if (actor) {
      const actorObj = actor as THREE.Object3D;
      const joints: Record<string, THREE.Object3D> = {};
      const rest: Record<string, THREE.Quaternion> = {};
      const prefix = `${actorObj.name}_`;
      actorObj.traverse((o) => {
        if (o === actorObj || (o as THREE.Mesh).isMesh) return;
        const suffix = o.name.startsWith(prefix) ? o.name.slice(prefix.length) : o.name;
        if (!suffix.endsWith('_mesh')) {
          joints[suffix] = o;
          rest[suffix] = o.quaternion.clone();
        }
      });
      const paddleSocket = joints.PaddleSocket ?? null;
      const placeholder = new THREE.Object3D();
      const newRig: AvatarRig = {
        root,
        upperPivot: new THREE.Group(),
        body: actorObj,
        head: joints.Head ?? null,
        rightArm: joints.Shoulder_R ?? placeholder,
        leftArm: joints.Shoulder_L ?? null,
        armPivot: joints.Shoulder_R ?? placeholder,
        offArmPivot: joints.Shoulder_L ?? null,
        paddleGroup: paddleSocket ?? placeholder,
        paddleBasePos: paddleSocket ? paddleSocket.position.clone() : new THREE.Vector3(),
        paddleBaseRot: paddleSocket ? paddleSocket.rotation.clone() : new THREE.Euler(),
        leftLeg: joints.Hip_L ?? placeholder,
        rightLeg: joints.Hip_R ?? placeholder,
        isGlb: true,
        articulated: {
          actor: actorObj,
          joints,
          rest,
          paddleSocket,
          paddleBasePos: paddleSocket ? paddleSocket.position.clone() : new THREE.Vector3(),
          paddleBaseRot: paddleSocket ? paddleSocket.rotation.clone() : new THREE.Euler(),
        },
        facingZ,
        baseUpperY: 0.92,
        baseArmRot: new THREE.Euler(),
        baseOffArmRot: new THREE.Euler(),
        characterId: charId,
        swingTimer: 0,
        swingDuration: 0.38,
        swingSide: 'forehand',
        swingShot: 'drive',
        hand: 'right',
        walkPhase: oldRig.walkPhase,
      };
      this.scene.remove(oldRig.root);
      this.scene.add(root);
      if (slot === 1) this.p1Avatar = newRig;
      else if (slot===2) this.p2Avatar = newRig; else this.partners[slot-3]=newRig;
    this.paintPaddle(slot);
      if (oldRig.hand === 'left') {
        this.setAvatarHand(slot, 'left');
      }
      return;
    }

    const body = modelClone.getObjectByName('body') ?? modelClone;
    const leftLeg = modelClone.getObjectByName('legL') ?? new THREE.Object3D();
    const rightLeg = modelClone.getObjectByName('legR') ?? new THREE.Object3D();
    const head = modelClone.getObjectByName('head') ?? null;
    const rightArm = modelClone.getObjectByName('armR') ?? body;
    const leftArm = modelClone.getObjectByName('armL') ?? null;
    const paddleGroup = modelClone.getObjectByName('paddle') ?? rightArm;

    // Reparent legs directly under modelClone so upper-body lean & waist twist NEVER tilt shoes off the floor!
    const waistY = 0.93;
    const upperPivot = new THREE.Group();
    upperPivot.rotation.order = 'YXZ';
    upperPivot.position.set(0, waistY, 0);
    modelClone.add(leftLeg);
    modelClone.add(rightLeg);
    modelClone.add(upperPivot);
    body.position.y -= waistY;
    upperPivot.add(body);

    rightArm.rotation.order = 'YXZ';
    if (leftArm) leftArm.rotation.order = 'YXZ';
    if (head) head.rotation.order = 'YXZ';

    const paddleBasePos = paddleGroup.position.clone();
    const paddleBaseRot = paddleGroup.rotation.clone();

    const newRig: AvatarRig = {
      root,
      upperPivot,
      body,
      head,
      rightArm,
      leftArm,
      armPivot: rightArm,
      offArmPivot: leftArm,
      paddleGroup,
      paddleBasePos,
      paddleBaseRot,
      leftLeg,
      rightLeg,
      isGlb: true,
      facingZ,
      baseUpperY: waistY,
      baseArmRot: rightArm.rotation.clone(),
      baseOffArmRot: leftArm ? leftArm.rotation.clone() : new THREE.Euler(),
      characterId: charId,
      swingTimer: 0,
      swingDuration: 0.38,
      swingSide: 'forehand',
      swingShot: 'drive',
      hand: 'right',
      walkPhase: oldRig.walkPhase,
    };

    this.scene.remove(oldRig.root);
    this.scene.add(root);
    if (slot === 1) this.p1Avatar = newRig;
    else if (slot===2) this.p2Avatar = newRig; else this.partners[slot-3]=newRig;
    this.paintPaddle(slot);
    if (oldRig.hand === 'left') {
      this.setAvatarHand(slot, 'left');
    }
  }

  triggerShake(amount: number): void {
    if(this.minimumLoad<2) this.shakeStrength = Math.max(this.shakeStrength, amount*.5);
  }

  spawnBounceRipple(pos: Vec3, colorHex = '#ffe938'): void {
    if(colorHex!=='#ff4f64') colorHex=finishes[this.styles[this.lastStroke].impact]?.color || colorHex;
    for (const r of this.ripples) {
      if (r.life > 0) continue;
      r.life = 0.42;
      r.maxLife = 0.42;
      r.mesh.visible = true;
      r.mesh.rotation.set(-Math.PI / 2, 0, 0);
      r.mesh.position.set(pos.x, 0.024, pos.z);
      r.mesh.scale.setScalar(0.35);
      (r.mesh.material as THREE.MeshBasicMaterial).color.set(colorHex);
      break;
    }
  }

  spawnBurst(pos: Vec3, colorHex: string, count = 10, speed = 3.5): void {
    count=Math.max(1,Math.round(count*this.burstScales[this.effectLevel]!));
    let spawned = 0;
    for (const p of this.particles) {
      if (p.life > 0) continue;
      p.life = 0.42 + Math.random() * 0.24;
      p.maxLife = p.life;
      p.mesh.visible = true;
      p.mesh.position.set(pos.x, Math.max(0.08, pos.y), pos.z);
      (p.mesh.material as THREE.MeshBasicMaterial).color.set(colorHex);
      p.vel.set(
        (Math.random() - 0.5) * speed * 2,
        1.2 + Math.random() * speed,
        (Math.random() - 0.5) * speed * 2,
      );
      spawned += 1;
      if (spawned >= count) break;
    }
  }

  update(params: {
    dt: number;
    result?:boolean;
    ballPos: Vec3;
    ballActive: boolean;
    ballTrailEnabled?: boolean;
    ballTopspin?: number;
    ballSidespin?: number;
    ballVelZ?: number;
    paused?: boolean;
    landingPos: Vec3 | null;
    landingInBounds: boolean;
    timingRingState: TimingRingState;
    timingRingProgress: number; // 0 = far, 1 = sweet spot
    turnPosition?: Vec3;
    serveHighlight?: { server: PlayerSlot; side: CourtSide } | null;
    tutorialCamera?: boolean;
    partners?: {pos:Vec3; speed:number; vx:number}[];
    p1Pos: Vec3;
    p2Pos: Vec3;
    p1Speed: number;
    p2Speed: number;
    p1VelX?: number;
    p2VelX?: number;
    focusX: number;
  }): void {
    const {
      dt,
      ballPos,
      ballActive,
      ballTrailEnabled = true,
      ballTopspin = 0,
      ballSidespin = 0,
      ballVelZ = 0,
      paused = false,
      landingPos,
      landingInBounds,
      timingRingState,
      timingRingProgress,
      serveHighlight,
      p1Pos,
      p2Pos,
      p1Speed,
      p2Speed,
    } = params;
    const fxDt = paused ? 0 : dt;
    if(this.netTime>0) {
      this.netTime=Math.max(0,this.netTime-fxDt);
      const elapsed=.42-this.netTime;
      const wave=Math.sin(elapsed*41)*this.netTime*this.netTime*this.netDirection;
      const mesh=this.netWeb;
      for(let i=0;i<mesh.count;i++){
        const y=mesh.getY(i);
        const dist=mesh.getX(i)-this.netX;
        mesh.setZ(i,wave*Math.sin(Math.PI*(y-.04)/(getNetHeightAt(mesh.getX(i))-.04))*Math.exp(-2*dist*dist));
      }
      mesh.needsUpdate=true;
    }

    // Ball & shadow (real spin-driven rotation!)
    this.ballMesh.visible = ballActive;
    this.shadowMesh.visible = ballActive;
    if (ballActive) {
      const visualPos = this.ballMesh.position.set(
        ballPos.x,
        Math.max(GAME_CONFIG.ball.radius * 1.48, ballPos.y),
        ballPos.z,
      );
      const travelSign = ballVelZ < -0.5 ? -1 : ballVelZ > 0.5 ? 1 : 0;
      const rollRate = Math.abs(ballTopspin) > 0.4 ? ballTopspin * 4.5 : 8.0;
      this.ballMesh.rotation.x += fxDt * rollRate * (travelSign === 0 ? 1 : travelSign);
      this.ballMesh.rotation.y += fxDt * ballSidespin * 5.0;
      this.ballMesh.rotation.z += fxDt * ballSidespin * 2.5;

      this.shadowMesh.position.set(ballPos.x, 0.017, ballPos.z);
      const heightFactor = Math.max(0.32, 1 - ballPos.y * 0.12);
      this.shadowMesh.scale.setScalar(1+(1-heightFactor)*.78);
      (this.shadowMesh.material as THREE.MeshBasicMaterial).opacity = 0.56 * heightFactor * heightFactor;

      if (ballTrailEnabled && !paused) {
        // Sample in seconds, not frames. The tail keeps a consistent length
        // across 30/60/120 Hz and doesn't stretch when a frame arrives late.
        const interval=1/120;
        if(!this.trailPositions.length) {
          this.lastTrailPoint.copy(visualPos);
          this.trailPositions.push(this.trailPool[0]!.copy(visualPos));
        }
        this.trailElapsed+=fxDt;
        while(this.trailElapsed>=interval) {
          this.trailElapsed-=interval;
          const recycled=this.trailPositions.length===16 ? this.trailPositions.pop()! : this.trailPool[this.trailPositions.length]!;
          this.trailPositions.unshift(recycled.lerpVectors(
            this.lastTrailPoint,visualPos,1-this.trailElapsed/fxDt));
        }
        this.lastTrailPoint.copy(visualPos);
        const speed=this.trailPositions.length>1 ? this.trailPositions[0]!.distanceTo(this.trailPositions[1]!)/interval : 0;
        const trailWeight=.54+.46*Math.min(1,speed/14);
        this.trail.count=Math.min(this.trailPositions.length-1,Math.round(Math.min(8,speed*.7)));
        this.trail.visible=this.trail.count>0;
        for(let i=1;i<=this.trail.count;i++){
          const size=(.24+(1-i/9)*.57)*trailWeight;
          this.trailPoint.lerpVectors(this.trailPositions[i]!,this.trailPositions[i-1]!,this.trailElapsed/interval);
          this.trail.setMatrixAt(i-1,this.trailMatrix.makeScale(size,size,size).setPosition(this.trailPoint));
        }
        this.trail.instanceMatrix.needsUpdate=true;
      } else if (!ballTrailEnabled) {
        this.clearTrail();
      }
    } else {
      this.clearTrail();
    }

    // Predicted landing ring marker
    if (ballActive && ballTrailEnabled && landingPos) {
      this.landingRing.visible = true;
      this.landingRing.position.set(landingPos.x, 0.026, landingPos.z);
      const pulse = 1 + Math.sin(performance.now() * 0.012) * 0.12;
      this.landingRing.scale.setScalar(pulse);
      (this.landingRing.material as THREE.MeshBasicMaterial).color.set(
        landingInBounds ? this.trailColor.getStyle() : '#ff4f64',
      );
    } else {
      this.landingRing.visible = false;
    }

    // Diegetic court timing ring around the viewing player (P1 on Host, P2 on Guest)
    const viewerPos = this.viewPlayer === 2 && this.mode === 'match' ? p2Pos : p1Pos;
    if (timingRingState === 'hidden') {
      this.timingRing.visible = false;
    } else {
      this.timingRing.visible = true;
      this.timingRing.position.set(viewerPos.x, 0.03, viewerPos.z);
      const mat = this.timingRing.material as THREE.MeshBasicMaterial;
      const scale =
        timingRingState === 'perfect'
          ? 1.0 + Math.sin(performance.now() * 0.02) * 0.08
          : 1.85 - Math.min(1, Math.max(0, timingRingProgress)) * 0.85;
      this.timingRing.scale.setScalar(scale);
      if (timingRingState === 'perfect') {
        mat.color.set('#ffe938');
        mat.opacity = 0.95;
      } else if (timingRingState === 'window') {
        mat.color.set('#38e29d');
        mat.opacity = 0.9;
      } else {
        mat.color.set('#56c6ff');
        mat.opacity = 0.52;
      }
    }

    // Diagonal serve target box highlight
    if (serveHighlight && this.mode === 'match') {
      const boxCenterZAbs = (GAME_CONFIG.court.kitchenDepth + GAME_CONFIG.court.halfLength) / 2;
      const receiverIsP2 = serveHighlight.server === 1;
      const targetZ = receiverIsP2 ? -boxCenterZAbs : boxCenterZAbs;
      const targetXSign = receiverIsP2
        ? serveHighlight.side === 'right' ? -1 : 1
        : serveHighlight.side === 'right' ? 1 : -1;
      this.serveBoxHighlight.visible = true;
      this.serveBoxHighlight.position.set(
        targetXSign * (GAME_CONFIG.court.halfWidth * 0.5),
        0.012,
        targetZ,
      );
      (this.serveBoxHighlight.material as THREE.MeshBasicMaterial).opacity =
        0.16 + Math.sin(performance.now() * 0.005) * 0.08;
    } else {
      this.serveBoxHighlight.visible = false;
    }

    this.showTurn(params.turnPosition);
    // Avatars (athletic ready stance, waist twist, ball-tracking head, 3-phase 10-shot animations!)
    const lookTarget = ballActive ? ballPos : null;
    params.partners?.forEach((p,i)=>this.updateAvatar(this.partners[i]!,p.pos,p.speed,p.vx,fxDt,lookTarget));
    this.updateAvatar(this.p1Avatar, p1Pos, p1Speed, params.p1VelX ?? 0, fxDt, lookTarget);
    this.updateAvatar(this.p2Avatar, p2Pos, p2Speed, params.p2VelX ?? 0, fxDt, lookTarget);

    this.groundPlayers(p1Pos,p2Pos,params.partners);

    // Active arena animations (waves/boats/palms/Ferris wheel/DJ/crowd) — frozen cleanly on pause!
    if (!paused) {
      const timeSec = performance.now() * 0.001;
      if (this.crowdCheer > 0) {
        this.crowdCheer = Math.max(0, this.crowdCheer - dt * 0.55);
      }
      // Background animation uses absolute time. Keep the ball, avatars and
      // camera at display rate while limiting decorative CPU and GPU work.
      const sceneryHz=this.effectLevel>=2 ? 15 : 30;
      if(timeSec*1000-this.lastSceneryMs>=1000/sceneryHz-1) {
        this.activeArena.update(timeSec);
        this.activeArena.updateCrowd(timeSec, this.crowdCheer);
        this.lastSceneryMs=timeSec*1000;
      }
    }

    // Particles
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      if (paused) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      p.vel.y -= 9.0 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      const s = Math.max(0.01, p.life / p.maxLife);
      p.mesh.scale.setScalar(s);
    }

    // Bounce ripples
    for (const r of this.ripples) {
      if (r.life <= 0) continue;
      if (paused) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.mesh.visible = false;
        continue;
      }
      const p = 1 - r.life / r.maxLife;
      r.mesh.scale.setScalar(0.35 + p * 1.65);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.85;
    }

    // Camera smooth framing (wider 3/4 side-angle during Tutorial; flips behind P2 on Guest Online 1v1!)
    const tutorialView = Boolean(params.tutorialCamera);
    const camCfg = params.partners
      ? {pos:{x:0,y:5.85,z:this.viewPlayer===1?12.5:-12.5},look:{x:0,y:.65,z:0}}
      : tutorialView
      ? { pos: { x: 6.2, y: 3.95, z: 7.2 }, look: { x: -0.4, y: 0.85, z: -0.7 } }
      : this.mode === 'wall_rally'
        ? { pos: GAME_CONFIG.camera.wallRallyPos, look: GAME_CONFIG.camera.wallRallyLookAt }
        : this.viewPlayer === 2
          ? this.activeArena.camP2 ?? {
              pos: { x: 0, y: 4.65, z: -11.35 },
              look: { x: 0, y: 0.72, z: 1.1 },
            }
          : { pos: GAME_CONFIG.camera.singlesPos, look: GAME_CONFIG.camera.singlesLookAt };
    const focus=Math.sign(params.focusX)*Math.max(0,Math.abs(params.focusX)-.2);
    const shiftX = tutorialView ? 0 : focus * GAME_CONFIG.camera.followXFactor * (this.minimumLoad>=2?.4:.8);
    // Give the near baseline enough room for the serving arm and feet.
    const clearance=!tutorialView && this.mode==='match' && !params.partners ? .8 : 0;
    this.cameraTargetPos.set(camCfg.pos.x+shiftX,camCfg.pos.y,camCfg.pos.z+Math.sign(camCfg.pos.z)*clearance);

    const alpha = 1 - Math.exp(-GAME_CONFIG.camera.followLerp * dt);
    // Cut directly to the other baseline on a seat change. Panning through
    // the net on entry made a newly joined player briefly face the wrong end.
    if(this.camera.position.z*this.cameraTargetPos.z<0) {
      this.camera.position.copy(this.cameraTargetPos);
    } else {
      this.camera.position.lerp(this.cameraTargetPos, alpha);
    }

    // Track the same smoothed lateral shift for both camera and gaze.
    const trackedShift=this.camera.position.x-camCfg.pos.x;
    this.cameraTargetLook.set(camCfg.look.x+trackedShift*.45,camCfg.look.y,camCfg.look.z);

    if (this.kitchenHighlightGroup.visible) {
      const mat = (this.kitchenHighlightGroup.children[0] as THREE.Mesh)
        .material as THREE.MeshBasicMaterial;
      mat.opacity = 0.16 + Math.sin(performance.now() * 0.005) * 0.09;
    }

    if (this.fireBorderGroup.visible) {
      const mat = (this.fireBorderGroup.children[0] as THREE.Mesh)
        .material as THREE.MeshBasicMaterial;
      const pulseSpeed = this.fireLevel === 2 ? 0.015 : 0.008;
      mat.color.set(this.fireLevel === 2 ? '#ff6a2b' : '#ffd34e');
      mat.opacity = (this.fireLevel === 2 ? 0.55 : 0.38) + Math.sin(performance.now() * pulseSpeed) * 0.18;
    }

    // Keep impact vibration out of the next frame's camera tracking position.
    const baseX = this.camera.position.x;
    const baseY = this.camera.position.y;
    if (this.shakeStrength > 0.005) {
      const t = performance.now() * 0.08;
      this.camera.position.x += Math.sin(t) * this.shakeStrength * 0.18;
      this.camera.position.y += Math.cos(t) * this.shakeStrength * 0.12;
      this.shakeStrength *= Math.exp(-dt * GAME_CONFIG.visuals.shakeDecay * 2);
    }

    this.camera.lookAt(this.cameraTargetLook);
    // Render the court and ball every frame. Extra shadow passes
    // compete with gameplay for GPU time on high refresh rate displays.
    const shadowNow = performance.now();
    if (this.renderer.shadowMap.enabled && shadowNow - this.lastShadowMs >= this.shadowIntervals[this.effectLevel]!) {
      this.renderer.shadowMap.needsUpdate = true;
      this.lastShadowMs = shadowNow;
    }
    if(this.warmEffects && !ballTrailEnabled) this.prepareEffects();
    let posing=false;
    if(this.victory){
      const other=this.viewPlayer===1?this.p2Avatar:this.p1Avatar;
      posing=!!params.result && this.victory.render(this.renderer,this.scene,this.camera.aspect,
        [other.root,...this.partners.map(p=>p.root),this.ballMesh,this.shadowMesh,this.footShadows,this.trail]);
      if(!posing)this.endCelebration();
    }
    if(!posing)this.renderer.render(this.scene, this.camera);
    if (this.preview?.renderer.domElement.isConnected) this.drawPreview(shadowNow);
    this.camera.position.x = baseX;
    this.camera.position.y = baseY;
  }

  // Hidden instanced and transparent materials otherwise compile on the
  // first serve. A one-pixel draw exercises the real light/shadow variants
  // before the visible frame. Restore all state even if WebGL is interrupted.
  private prepareEffects() {
    this.warmEffects=false;
    const objects=[this.ballMesh,this.trail,this.shadowMesh,this.timingRing,this.landingRing,
      this.serveBoxHighlight,this.particles[0]!.mesh,this.ripples[0]!.mesh];
    const prior=objects.map(o=>({visible:o.visible,frustumCulled:o.frustumCulled}));
    const renderer=this.renderer;
    const scissor=renderer.getScissor(new THREE.Vector4());
    const enabled=renderer.getScissorTest();
    const count=this.trail.count;
    try {
      for(const obj of objects) {obj.visible=true;obj.frustumCulled=false;}
      this.trail.count=1;
      renderer.setScissor(0,0,1,1);
      renderer.setScissorTest(true);
      renderer.render(this.scene,this.camera);
    } finally {
      objects.forEach((o,i)=>Object.assign(o,prior[i]));
      this.trail.count=count;
      renderer.setScissor(scissor);
      renderer.setScissorTest(enabled);
    }
  }

  private preview?: {
    scene: THREE.Scene; camera: THREE.PerspectiveCamera; renderer: THREE.WebGLRenderer;
    source?: THREE.Group; model?: THREE.Group; last: number;
  };

  attachPreview(stage: HTMLElement) {
    if (!stage.clientWidth) return;
    if (!this.preview) {
      const scene = new THREE.Scene();
      const key = new THREE.DirectionalLight(0xffefd9, 2.4);
      key.position.set(3, 4, 4);
      scene.add(new THREE.HemisphereLight(0xf3faff, 0x94b3e7, 2), key);
      const camera = new THREE.PerspectiveCamera(33, 0.8, 0.01, 40);
      try {
        const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
        renderer.setSize(360, 450, false);
        this.preview = {scene, camera, renderer, last: -Infinity};
      } catch { return; } // The portrait stays visible on devices with limited WebGL contexts.
    }
    stage.append(this.preview.renderer.domElement);
    this.drawPreview(performance.now());
  }

  private drawPreview(now: number) {
    const preview = this.preview!;
    const {scene, camera, renderer} = preview;
    if (preview.source !== this.p1Avatar.root) {
      if (preview.model) scene.remove(preview.model);
      preview.source = this.p1Avatar.root;
      const model = preview.model = preview.source.clone(true);
      model.position.set(0, 0, 0);
      model.rotation.set(0, Math.PI, 0);
      model.visible = true;
      scene.add(model);
      const box = new THREE.Box3().setFromObject(model);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      camera.position.set(0, center.y + size.y * .04, Math.max(size.y, size.x / camera.aspect) * 1.94 + size.z / 2);
      camera.lookAt(0, center.y, 0);
    } else if (now-preview.last<50 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    preview.last = now;
    preview.model!.rotation.y = Math.PI + .32 * Math.sin(now * .0009);
    renderer.render(scene, camera);
  }

  private updateAvatar(
    rig: AvatarRig,
    pos: Vec3,
    speed: number,
    velX: number,
    dt: number,
    lookTarget: Vec3 | null,
  ): void {
    // Ease out the final recovery step without changing collision positions.
    const cadence=rig.cadence ??= GAME_CONFIG.characters.find(c=>c.id===rig.characterId)?.speedMult ?? 1;
    const prior=rig.stepSpeed ?? 0;
    const dz=pos.z-rig.root.position.z;
    const turn=1-Math.exp(-dt*18);
    const lateral=rig.lateral=(rig.lateral??0)*(1-turn)+turn*THREE.MathUtils.clamp(velX/Math.max(1,speed),-1,1)*rig.facingZ;
    const forward=rig.forward=(rig.forward??0)*(1-turn)+turn*THREE.MathUtils.clamp(dz/Math.max(.001,dt*speed),-1,1)*rig.facingZ;
    speed=rig.stepSpeed=prior+(Math.min(8,speed)-prior)*(1-Math.exp(-dt*(speed>prior?24:10*cadence)));
    const intensity=Math.min(1,speed/3.2);
    if(speed>.08) rig.walkPhase=(rig.walkPhase+dt*Math.min(18,speed*3.35)*cadence)%(2*Math.PI);
    rig.plant=Math.cos(rig.walkPhase)*intensity;
    const step=.52*Math.sin(rig.walkPhase)*intensity;
    rig.preview?.advance(dt,performance.now(),!!rig.contact || rig.swingTimer>0 || dt<=0);
    const contact=rig.contact;
    if(contact) {
      const side=(contact.x-pos.x)*rig.facingZ;
      rig.reach=Math.sign(side)*Math.min(1,Math.max(0,Math.abs(side)-.28));
      rig.bend=Math.max(0,Math.min(1,1-contact.y));
    } else {
      rig.reach=(rig.reach ?? 0)*Math.exp(-dt*9);
      rig.bend=(rig.bend ?? 0)*Math.exp(-dt*9);
    }
    if (rig.articulated) {
      this.updateArticulatedAvatar(rig, rig.articulated, pos, speed, velX, dt, lookTarget);
      this.alignContact(rig,dt);
      rig.contact=undefined;
      return;
    }
    // Grounded X/Z — Y is set directly (NEVER accumulated +=) so jumps can never levitate!
    let targetJumpY = 0;
    let upperDropY = 0;
    let targetUpperRx = 0;
    let targetUpperRy = 0;
    let targetUpperRz = 0;
    let targetArmRx = rig.baseArmRot.x - 0.58; // athletic ready chest-high paddle hold
    let targetArmRy = rig.baseArmRot.y;
    let targetArmRz = rig.baseArmRot.z;
    let targetOffRx = rig.baseOffArmRot.x - 0.42;
    let targetOffRy = rig.baseOffArmRot.y;
    let targetOffRz = rig.baseOffArmRot.z;
    const reach=rig.reach ?? 0;
    const load=Math.max(Math.abs(reach)*.7,rig.bend ?? 0);
    const isMoving = speed > 0.25;

    // 1. Legs & stride (always anchored cleanly to y = 0!)
    if (isMoving && dt > 0) {
      const stride = step*forward;
      rig.leftLeg.rotation.x = stride;
      rig.rightLeg.rotation.x = -stride;
      upperDropY = Math.abs(Math.cos(rig.walkPhase)) * 0.045 - 0.025;
      targetUpperRx = 0.09; // forward sprint lean
      targetUpperRz = Math.max(-0.18, Math.min(0.18, -velX * 0.026 * (rig.facingZ === -1 ? -1 : 1)));
      targetOffRx = -0.35 - stride * 0.45;
    } else {
      const legDamp = dt > 0 ? Math.exp(-12 * dt) : 1;
      rig.leftLeg.rotation.x *= legDamp;
      rig.rightLeg.rotation.x *= legDamp;
      upperDropY = -0.015 + Math.sin(performance.now() * 0.0042) * 0.016; // athletic ready crouch bob
      targetUpperRx = 0.06;
    }

    // 2. Smooth 3-phase swing envelope (wind-up -> explosive contact whip -> follow-through hold -> recover)
    const swingLerp = (t: number): number => {
      if (t < 0.2) return -(t / 0.2) * 0.36; // coil back
      if (t < 0.52) {
        const u = (t - 0.2) / 0.32;
        const eased = 1 - Math.pow(1 - u, 3);
        return -0.36 + eased * 1.36; // whip cleanly to +1.0 through contact!
      }
      if (t < 0.78) return 1.0 - ((t - 0.52) / 0.26) * 0.14; // proud follow-through hold
      const u = (t - 0.78) / 0.22;
      return 0.86 * (1 - u); // smooth return to ready stance
    };

    const handedSign = rig.hand === 'right' ? 1 : -1;
    // Character faces +Z locally; -X is right side, +X is left side.
    const sideSign = rig.swingSide === 'forehand' ? 1 : -1;
    const sweepSign = sideSign * handedSign;

    if (rig.swingTimer > 0) {
      rig.swingTimer = Math.max(0, rig.swingTimer - dt);
      const t = 1 - rig.swingTimer / rig.swingDuration;
      const w = swingLerp(t);
      const arc = Math.sin(t * Math.PI);

      switch (rig.swingShot) {
        case 'serve': {
          // Ball toss with off-arm + calm upward underhand pendulum sweep!
          const toss = t < 0.55 ? Math.sin((t / 0.55) * Math.PI) : 0;
          targetOffRx = -0.35 - toss * 1.65;
          targetUpperRy = sweepSign * (-0.28 + w * 0.56);
          targetUpperRx = 0.1 - arc * 0.12;
          targetArmRx = -0.15 - (t < 0.2 ? -0.45 * (t / 0.2) : Math.min(1, (t - 0.2) / 0.5) * 1.35);
          targetArmRy = sweepSign * (w * 0.28);
          upperDropY = -0.04 * (1 - Math.abs(t - 0.3));
          break;
        }
        case 'dink': {
          // Soft crouched open-face kitchen scoop!
          upperDropY = -0.11 * arc;
          targetUpperRx = 0.22 * arc;
          targetUpperRy = sweepSign * (w * 0.26);
          targetArmRx = -0.45 - Math.max(0, w) * 0.55;
          targetArmRy = sweepSign * (w * 0.52);
          targetArmRz = -sweepSign * 0.22;
          targetOffRx = -0.55;
          break;
        }
        case 'drop': {
          // Soft controlled rising 3rd-shot reset arc
          upperDropY = -0.09 * (t < 0.45 ? 1 - t / 0.45 : 0.2);
          targetUpperRx = 0.14 - w * 0.08;
          targetUpperRy = sweepSign * (w * 0.32);
          targetArmRx = 0.18 - w * 1.15;
          targetArmRy = sweepSign * (w * 0.56);
          targetArmRz = -sweepSign * 0.18;
          break;
        }
        case 'topspin': {
          // Deep low-to-high aggressive brush whipping over opposite shoulder!
          upperDropY = -0.12 * (t < 0.35 ? 1 - t / 0.35 : 0);
          targetUpperRy = sweepSign * (w * 0.62);
          targetUpperRx = 0.16 - w * 0.22;
          targetArmRx = 0.38 - Math.max(-0.3, w) * 2.15;
          targetArmRy = sweepSign * (-0.38 + w * 1.48);
          targetArmRz = -sweepSign * 0.28 * arc;
          targetOffRx = -0.6 - arc * 0.45;
          targetOffRz = sweepSign * 0.32;
          break;
        }
        case 'slice': {
          // High prep carving down-and-across + off-arm counterbalance!
          targetUpperRy = sweepSign * (w * 0.44);
          targetUpperRx = -0.04 + w * 0.18;
          targetArmRx = -1.65 + w * 1.42;
          targetArmRy = sweepSign * (-0.35 + w * 1.25);
          targetArmRz = sweepSign * 0.32;
          targetOffRx = -0.45;
          targetOffRz = sweepSign * 0.65 * arc;
          break;
        }
        case 'volley': {
          // Crisp tight compact punch forward from chest ready pose!
          targetUpperRx = 0.12 + arc * 0.14;
          targetUpperRy = sweepSign * (w * 0.24);
          targetArmRx = -0.82 - w * 0.32;
          targetArmRy = sweepSign * (-0.18 + w * 0.65);
          targetOffRx = -0.7;
          break;
        }
        case 'lob': {
          // Deep knee load sweeping smoothly high skyward!
          upperDropY = -0.1 * (t < 0.4 ? 1 - t / 0.4 : 0);
          targetUpperRx = 0.16 - Math.max(0, w) * 0.26;
          targetUpperRy = sweepSign * (w * 0.28);
          targetArmRx = 0.32 - Math.max(-0.2, w) * 2.38;
          targetArmRy = sweepSign * (w * 0.42);
          targetOffRx = -0.8 - arc * 0.55;
          break;
        }
        case 'bandeja': {
          // Trophy pose + controlled hop + side overhead chop slice!
          targetJumpY = arc * 0.16;
          targetUpperRy = sweepSign * (-0.35 + w * 0.72);
          targetUpperRx = -0.14 + w * 0.22;
          targetArmRx = -2.05 + w * 1.15;
          targetArmRy = sweepSign * (-0.42 + w * 1.35);
          targetArmRz = sweepSign * 0.38;
          targetOffRx = -2.25 * (1 - t * 0.5); // points up tracking ball!
          break;
        }
        case 'smash': {
          // Explosive vertical jump + full back arch + violent overhead slam!
          targetJumpY = Math.sin(t * Math.PI) * 0.34;
          targetUpperRx = t < 0.36 ? -0.26 * (t / 0.36) : -0.26 + ((t - 0.36) / 0.64) * 0.62;
          targetUpperRy = sweepSign * (-0.3 + w * 0.68);
          targetArmRx = t < 0.34 ? -2.75 * (t / 0.34) : -2.75 + Math.min(1, (t - 0.34) / 0.35) * 3.1;
          targetArmRy = sweepSign * (w * 0.35);
          targetOffRx = -2.35 * (1 - t * 0.65);
          break;
        }
        case 'drive':
        default: {
          // Full athletic forehand / backhand coil, waist rotation, level whip, shoulder finish!
          targetUpperRy = sweepSign * (w * 0.56);
          targetUpperRx = 0.08 + arc * 0.08;
          targetArmRx = -0.78 - arc * 0.34;
          targetArmRy = sweepSign * (-0.48 + w * 1.48);
          targetOffRx = -0.58;
          targetOffRz = sweepSign * 0.38 * arc;
          break;
        }
      }
    }

    // A lateral shuffle plants one shoe while the other steps across the court.
    rig.leftLeg.rotation.z=.28*Math.max(0,reach)-step*lateral*.68;
    rig.rightLeg.rotation.z=.28*Math.min(0,reach)+step*lateral*.68;
    if(rig.isGlb){
      const sink=(leg:THREE.Object3D,side:number)=>
        .93*Math.cos(leg.rotation.x)*Math.cos(leg.rotation.z)+.07*Math.max(0,-side*rig.plant!);
      rig.leftLeg.position.y=sink(rig.leftLeg,1);
      rig.rightLeg.position.y=sink(rig.rightLeg,-1);
    }
    targetUpperRz+=.044*rig.plant;
    upperDropY-=.026*Math.abs(step)*cadence;
    targetUpperRz-=reach*.24;
    targetArmRz+=reach*.27;
    targetUpperRx+=load*.22;
    upperDropY-=load*.085;
    rig.root.position.set(pos.x, targetJumpY, pos.z);
    if(rig.preview && !rig.swingTimer && !contact) {
      const {tilt,sweep,push}=rig.preview;
      targetArmRx-=.34*push+.25*tilt;
      targetArmRy+=.48*sweep;
      targetArmRz+=.17*tilt;
    }
    const blend = contact ? 1 : rig.swingTimer > 0 ? Math.min(1, dt * 24) : Math.min(1, dt * 11);
    const lerpAngle = (cur: number, dst: number) => cur + (dst - cur) * blend;

    rig.upperPivot.position.y = rig.upperPivot.position.y + (rig.baseUpperY + upperDropY - rig.upperPivot.position.y) * blend;
    rig.upperPivot.rotation.x = lerpAngle(rig.upperPivot.rotation.x, targetUpperRx);
    rig.upperPivot.rotation.y = lerpAngle(rig.upperPivot.rotation.y, targetUpperRy);
    rig.upperPivot.rotation.z = lerpAngle(rig.upperPivot.rotation.z, targetUpperRz);

    rig.armPivot.rotation.x = lerpAngle(rig.armPivot.rotation.x, targetArmRx);
    rig.armPivot.rotation.y = lerpAngle(rig.armPivot.rotation.y, targetArmRy);
    rig.armPivot.rotation.z = lerpAngle(rig.armPivot.rotation.z, targetArmRz);

    if (rig.offArmPivot) {
      rig.offArmPivot.rotation.x = lerpAngle(rig.offArmPivot.rotation.x, targetOffRx);
      rig.offArmPivot.rotation.y = lerpAngle(rig.offArmPivot.rotation.y, targetOffRy);
      rig.offArmPivot.rotation.z = lerpAngle(rig.offArmPivot.rotation.z, targetOffRz);
    }

    this.alignContact(rig,dt);
    rig.contact=undefined;
    // Subtle live head tracking toward the ball!
    if (rig.head && lookTarget) {
      const dx = (lookTarget.x - pos.x) * rig.facingZ;
      const dz = Math.max(0.8, Math.abs(lookTarget.z - pos.z));
      const yaw = Math.max(-0.48, Math.min(0.48, Math.atan2(dx, dz)));
      const pitch = Math.max(-0.35, Math.min(0.25, -(lookTarget.y - 1.65) * 0.14));
      rig.head.rotation.y += (yaw - rig.head.rotation.y) * Math.min(1, dt * 8);
      rig.head.rotation.x += (pitch - rig.head.rotation.x) * Math.min(1, dt * 8);
    }
  }

  private readonly blade=new THREE.Vector3();
  private readonly goal=new THREE.Vector3();
  private readonly correction=new THREE.Quaternion();
  private readonly identity=new THREE.Quaternion();

  // Rotate the shoulder in its parent's coordinates. Never translate the bat
  // away from the hand or move the simulated ball to manufacture a contact.
  private alignContact(rig:AvatarRig,dt:number) {
    const shoulder=rig.articulated?.joints[rig.hand==='left'?'Shoulder_L':'Shoulder_R']??rig.armPivot;
    const parent=shoulder.parent;
    if(!parent || !rig.paddleGroup.parent)return;
    if(rig.contact) {
      const center=this.blade.set(0,rig.articulated ? -.25 : rig.isGlb ? .225 : 0,rig.isGlb ? 0 : rig.facingZ*.24);
      rig.paddleGroup.localToWorld(center);
      parent.worldToLocal(center).sub(shoulder.position);
      const target=parent.worldToLocal(this.goal.copy(rig.contact)).sub(shoulder.position);
      if(center.lengthSq()<.001 || target.lengthSq()<.001)return;
      const q=rig.contactRotation??=new THREE.Quaternion();
      q.setFromUnitVectors(center.normalize(),target.normalize());
      const angle=q.angleTo(this.identity);
      if(angle>1.55)q.slerp(this.identity,1-1.55/angle);
      shoulder.quaternion.premultiply(q);
      // Articulated joints reset to their bind pose each tick. Carry the
      // correction through the follow-through. Other rigs lerp from this pose.
      rig.follow=rig.articulated?1:0;
    } else if(rig.follow && rig.contactRotation) {
      rig.follow=Math.max(0,rig.follow-dt*8);
      shoulder.quaternion.premultiply(this.correction.slerpQuaternions(this.identity,rig.contactRotation,rig.follow));
    }
  }

  private readonly jointRotation=new THREE.Quaternion();
  private readonly jointAngles=new THREE.Euler(0,0,0,'YXZ');

  private updateArticulatedAvatar(
    rig: AvatarRig,
    art: ArticulatedRigData,
    pos: Vec3,
    speed: number,
    velX: number,
    dt: number,
    lookTarget: Vec3 | null,
  ): void {
    const rotation=this.jointRotation;
    const setJoint = (name: string, rx = 0, ry = 0, rz = 0) => {
      const j = art.joints[name];
      const base = art.rest[name];
      if (!j || !base) return;
      if(name==='Spine') { rx+=.19*load; rz-=reach*.23; }
      if(name===domSh) rz+=reach*.3;
      j.quaternion.copy(base);
      if(rx || ry || rz) j.quaternion.multiply(rotation.setFromEuler(this.jointAngles.set(rx,ry,rz,'YXZ')));
    };

    const reach=rig.reach ?? 0;
    const load=Math.max(Math.abs(reach)*.7,rig.bend ?? 0);
    const isMoving = speed > 0.25;
    let jumpY = 0;
    const step=Math.sin(rig.walkPhase)*Math.min(1,speed/3.2)*.56;
    const stride=step*(rig.forward??0);
    const shuffle=step*(rig.lateral??0)*.64;
    const plant=rig.plant??0;

    const leanZ = Math.max(-0.14, Math.min(0.14, -velX * 0.022 * (rig.facingZ === -1 ? -1 : 1)));
    const idleBob = Math.sin(performance.now() * 0.004) * 0.025;
    const domSh = rig.hand === 'left' ? 'Shoulder_L' : 'Shoulder_R';
    const domEl = rig.hand === 'left' ? 'Elbow_L' : 'Elbow_R';
    const offSh = rig.hand === 'left' ? 'Shoulder_R' : 'Shoulder_L';
    const offEl = rig.hand === 'left' ? 'Elbow_R' : 'Elbow_L';
    const handSign = rig.hand === 'right' ? 1 : -1;
    const sideSign = rig.swingSide === 'forehand' ? 1 : -1;
    const sweep = sideSign * handSign;

    // Athletic base posture
    setJoint('Hip_L', stride-.2*load, 0, .32*Math.max(0,reach)-shuffle);
    setJoint('Knee_L', Math.max(0,-plant)*.37+.38*load, 0, 0);
    setJoint('Hip_R', -stride-.2*load, 0, .32*Math.min(0,reach)+shuffle);
    setJoint('Knee_R', Math.max(0,plant)*.37+.38*load, 0, 0);
    setJoint('Spine', isMoving ? 0.1 : 0.05 + idleBob, 0, leanZ+.044*plant);
    const tilt=rig.preview?.tilt??0, lateral=rig.preview?.sweep??0, push=rig.preview?.push??0;
    setJoint(domSh, -.35+idleBob*.4-.34*push-.16*tilt, lateral*.22, handSign*.12+lateral*.39);
    setJoint(domEl, -.78-.28*tilt+.16*push, lateral*.26, handSign*tilt*.2);
    setJoint(offSh, -0.28 - stride * 0.35, 0, -handSign * 0.12);
    setJoint(offEl, -0.45, 0, 0);

    if (rig.swingTimer > 0) {
      rig.swingTimer = Math.max(0, rig.swingTimer - dt);
      const p = 1 - rig.swingTimer / rig.swingDuration;
      const s = Math.sin(Math.PI * p);
      const phase = p < 0.28 ? -Math.sin((p / 0.28) * Math.PI * 0.5) : -Math.cos(((p - 0.28) / 0.72) * Math.PI);

      if (rig.swingShot === 'smash') {
        jumpY = s * 0.32;
        setJoint('Spine', -0.22 + p * 0.52, sweep * phase * 0.52, leanZ);
        setJoint(domSh, -2.5 * (p < 0.35 ? p / 0.35 : 1 - (p - 0.35) * 1.45), 0, sweep * 0.25 * s);
        setJoint(domEl, 0.25 * s, 0, 0);
        setJoint(offSh, -1.9 * (1 - p * 0.6), 0, 0);
      } else if (rig.swingShot === 'bandeja') {
        jumpY = s * 0.15;
        setJoint('Spine', -0.1 + phase * 0.12, sweep * phase * 0.55, leanZ);
        setJoint(domSh, -1.85 + Math.max(0, phase) * 0.95, 0, sweep * phase * 1.05 * s);
        setJoint(domEl, -0.25 + s * 0.4, 0, 0);
      } else if (rig.swingShot === 'lob') {
        setJoint('Spine', 0.12 - Math.max(0, phase) * 0.22, sweep * phase * 0.34, leanZ);
        setJoint(domSh, 0.25 - Math.max(-0.2, phase) * 1.95 * s, 0, sweep * 0.3 * s);
        setJoint(domEl, -0.5 + s * 0.25, 0, 0);
      } else if (rig.swingShot === 'topspin') {
        setJoint('Spine', 0.1 - phase * 0.14, sweep * phase * 0.62, leanZ);
        setJoint(domSh, 0.25 - Math.max(-0.2, phase) * 1.75 * s, 0, sweep * phase * 1.15 * s);
        setJoint(domEl, -0.7 + s * 0.45, 0, 0);
      } else if (rig.swingShot === 'slice') {
        setJoint('Spine', -0.02 + phase * 0.12, sweep * phase * 0.46, leanZ);
        setJoint(domSh, -1.35 + Math.max(0, phase) * 1.15, 0, sweep * phase * 0.95 * s);
        setJoint(domEl, -0.3 + s * 0.3, 0, 0);
      } else if (rig.swingShot === 'serve') {
        const toss = p < 0.55 ? Math.sin((p / 0.55) * Math.PI) : 0;
        setJoint(offSh, -0.3 - toss * 1.65, 0, 0);
        setJoint('Spine', 0.08 - s * 0.08, sweep * phase * 0.42, leanZ);
        setJoint(domSh, -0.25 - Math.max(0, phase) * 1.25 * s, 0, sweep * 0.22 * s);
        setJoint(domEl, -0.55 + s * 0.3, 0, 0);
      } else if (rig.swingShot === 'dink' || rig.swingShot === 'drop') {
        setJoint('Spine', 0.16 * s, sweep * phase * 0.28, leanZ);
        setJoint(domSh, -0.35 - Math.max(0, phase) * 0.65 * s, 0, sweep * phase * 0.48 * s);
        setJoint(domEl, -0.65, 0, 0);
      } else {
        // Drive / volley
        const amp = rig.swingShot === 'volley' ? 0.65 : 1.0;
        setJoint('Spine', 0.08, sweep * 0.58 * phase * s * amp, leanZ);
        setJoint(domSh, -0.95 * s * amp - 0.25, 0, sweep * 1.25 * phase * s * amp);
        setJoint(domEl, -0.55 + 0.5 * s, 0, 0);
      }
    }

    if (lookTarget) {
      const dx = (lookTarget.x - pos.x) * rig.facingZ;
      const dz = Math.max(0.8, Math.abs(lookTarget.z - pos.z));
      const yaw = Math.max(-0.45, Math.min(0.45, Math.atan2(dx, dz)));
      const pitch = Math.max(-0.28, Math.min(0.22, -(lookTarget.y - 1.65) * 0.12));
      setJoint('Head', pitch, yaw, 0);
    } else {
      setJoint('Head', 0, 0, 0);
    }

    rig.root.position.set(pos.x, jumpY, pos.z);
  }

  private netWeb!:THREE.BufferAttribute;
  private netTime=0;
  private netX=0;
  private netDirection=1;
  flexNet(x:number,velocityZ:number) {
    if(!this.netGroup.visible) return;
    this.netTime=.42;
    this.netX=x;
    this.netDirection=Math.sign(velocityZ)||1;
  }

  private buildNet(): THREE.Group {
    const group = new THREE.Group();
    const halfSpan = GAME_CONFIG.court.halfWidth + 0.35;
    const segs = 24;
    const netGeo = new THREE.PlaneGeometry(halfSpan * 2, 1, segs, 5);
    const posAttr = this.netWeb = netGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const yNorm = posAttr.getY(i);
      const netH = getNetHeightAt(x);
      posAttr.setY(i, .04+(netH-.04)*(yNorm+.5));
    }
    netGeo.computeVertexNormals();

    group.add(
      new THREE.Mesh(
        netGeo,
        new THREE.MeshStandardMaterial({
          map: createNetTexture(),
          transparent: true,
          side: THREE.DoubleSide,
          roughness: 0.8,
        }),
      ),
    );

    const tapePoints: THREE.Vector3[] = [];
    for (let i = 0; i <= segs; i++) {
      const x = -halfSpan + (i / segs) * halfSpan * 2;
      tapePoints.push(new THREE.Vector3(x, getNetHeightAt(x), 0));
    }
    group.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tapePoints), 28, 0.032, 8, false),
        new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 }),
      ),
    );

    const postMat = new THREE.MeshStandardMaterial({ color: '#1b2c36', metalness: 0.5, roughness: 0.4 });
    const postGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.0, 10);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(side * halfSpan, 0.5, 0);
      post.castShadow = true;
      group.add(post);
    }
    this.scene.add(group);
    return group;
  }

  private buildPracticeWall(): THREE.Group {
    const group = new THREE.Group();
    const wCfg = GAME_CONFIG.wallRally;
    const width = GAME_CONFIG.court.width + 1.8;
    const height = GAME_CONFIG.ball.wallHeight;

    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, 0.3),
      new THREE.MeshStandardMaterial({ color: '#f3f7fa', roughness: 0.72 }),
    );
    wall.position.set(0, height / 2, wCfg.wallZ - 0.15);
    wall.receiveShadow = true;
    wall.castShadow = true;
    group.add(wall);

    const netBand = new THREE.Mesh(
      new THREE.PlaneGeometry(width, 0.09),
      new THREE.MeshBasicMaterial({ color: '#ff6b4a' }),
    );
    netBand.position.set(0, GAME_CONFIG.court.netHeightCenter, wCfg.wallZ + 0.01);
    group.add(netBand);

    const targetH = wCfg.targetMaxY - wCfg.targetMinY;
    const targetBand = new THREE.Mesh(
      new THREE.PlaneGeometry(GAME_CONFIG.court.width - 0.6, targetH),
      new THREE.MeshBasicMaterial({ color: '#38e29d', transparent: true, opacity: 0.25 }),
    );
    targetBand.position.set(0, wCfg.targetMinY + targetH / 2, wCfg.wallZ + 0.008);
    group.add(targetBand);

    this.scene.add(group);
    return group;
  }

  private buildFireBorder(): THREE.Group {
    const group = new THREE.Group();
    const c = GAME_CONFIG.court;
    const mat = new THREE.MeshBasicMaterial({
      color: '#ffd34e',
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const t = 0.28;
    const addStrip = (w: number, l: number, x: number, z: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.02, z);
      group.add(m);
    };
    addStrip(c.width + t * 2, t, 0, -c.halfLength - t / 2);
    addStrip(c.width + t * 2, t, 0, c.halfLength + t / 2);
    addStrip(t, c.length, -c.halfWidth - t / 2, 0);
    addStrip(t, c.length, c.halfWidth + t / 2, 0);
    this.scene.add(group);
    return group;
  }

  private buildAvatar(
    jerseyColor: string,
    shortsColor: string,
    paddleColor: string,
    facingZ: -1 | 1,
  ): AvatarRig {
    const root = new THREE.Group();
    const upperPivot = new THREE.Group();
    upperPivot.rotation.order = 'YXZ';
    const body = new THREE.Group();
    upperPivot.add(body);
    root.add(upperPivot);

    const skinMat = new THREE.MeshStandardMaterial({ color: '#f3c6a0', roughness: 0.7 });
    const jerseyMat = new THREE.MeshStandardMaterial({ color: jerseyColor, roughness: 0.55 });
    const shortsMat = new THREE.MeshStandardMaterial({ color: shortsColor, roughness: 0.7 });

    const legGeo = new THREE.BoxGeometry(0.18, 0.58, 0.18);
    const leftLeg = new THREE.Mesh(legGeo, shortsMat);
    leftLeg.position.set(-0.15, 0.29, 0);
    leftLeg.castShadow = true;
    const rightLeg = new THREE.Mesh(legGeo, shortsMat);
    rightLeg.position.set(0.15, 0.29, 0);
    rightLeg.castShadow = true;
    root.add(leftLeg, rightLeg);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.72, 0.34), jerseyMat);
    torso.position.y = 0.94;
    torso.castShadow = true;
    body.add(torso);

    const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 1), skinMat);
    head.position.y = 1.54;
    head.castShadow = true;
    body.add(head);

    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.25, 0.12, 12),
      new THREE.MeshStandardMaterial({ color: paddleColor, roughness: 0.5 }),
    );
    cap.position.y = 1.66;
    body.add(cap);
    const brim = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.04, 0.22),
      new THREE.MeshStandardMaterial({ color: paddleColor, roughness: 0.5 }),
    );
    brim.position.set(0, 1.62, facingZ * 0.24);
    body.add(brim);

    const armPivot = new THREE.Group();
    armPivot.position.set(0.34, 1.15, 0);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.46, 0.13), skinMat);
    arm.position.set(0, -0.18, facingZ * 0.18);
    arm.rotation.x = facingZ * -0.9;
    arm.castShadow = true;
    armPivot.add(arm);

    const paddleGroup = new THREE.Group();
    paddleGroup.position.set(0, -0.18, facingZ * 0.52);
    const handle = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.05, 0.2),
      new THREE.MeshStandardMaterial({ color: '#1b2c36' }),
    );
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.34, 0.03),
      new THREE.MeshStandardMaterial({ color: paddleColor, roughness: 0.35 }),
    );
    blade.position.set(0, 0, facingZ * 0.24);
    blade.castShadow = true;
    paddleGroup.add(handle, blade);
    armPivot.add(paddleGroup);
    body.add(armPivot);

    const paddleBasePos = paddleGroup.position.clone();
    const paddleBaseRot = paddleGroup.rotation.clone();
    armPivot.rotation.order = 'YXZ';

    return {
      root,
      upperPivot,
      body,
      head,
      rightArm: armPivot,
      leftArm: null,
      armPivot,
      offArmPivot: null,
      paddleGroup,
      paddleBasePos,
      paddleBaseRot,
      leftLeg,
      rightLeg,
      isGlb: false,
      facingZ,
      baseUpperY: 0,
      baseArmRot: armPivot.rotation.clone(),
      baseOffArmRot: new THREE.Euler(),
      swingTimer: 0,
      swingDuration: 0.34,
      swingSide: 'forehand',
      swingShot: 'drive',
      hand: 'right',
      walkPhase: 0,
    };
  }

  private initParticles(): void {
    const count = GAME_CONFIG.visuals.particlePoolSize;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.particles.push({ mesh, vel: new THREE.Vector3(), life: 0, maxLife: 0.5 });
    }
  }

  private initRipples(): void {
    const geo = new THREE.RingGeometry(0.22, 0.32, 28);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#ffe938',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.scene.add(mesh);
      this.ripples.push({ mesh, life: 0, maxLife: 0.42 });
    }
  }

  private readonly shadowIntervals=[32,49,82,116];
  private readonly burstScales=[1,.8,.55,.3];
  private renderScale=1;
  private effectLevel=0;
  private slowFrames=0;
  private fastFrames=0;
  private fastHistory=0;
  private lateFrames=0;
  get qualityLabel() {
    const canvas=this.renderer.domElement;
    return canvas.width+'×'+canvas.height+' · FX '+['full','high','medium','low'][this.effectLevel];
  }
  private sampleSeconds=0;
  private sampleFrames=0;
  private smoothWindows=0;
  private pendingScale?:number;

  // Lower only 3D resolution on sustained slow frames. Leave text, timing,
  // collision detection and network cadence independent of GPU load.
  trackFrameTime(seconds:number,playing:boolean,inRally:boolean) {
    // Reallocating the WebGL buffer can stall the next frame. Wait for a break.
    if(!inRally && this.pendingScale!==undefined) {
      this.renderScale=this.pendingScale;
      this.pendingScale=undefined;
      this.resizeRenderer();
    }
    if(document.hidden || seconds>.25) {
      this.fastHistory=this.fastFrames=this.lateFrames=this.sampleFrames=this.sampleSeconds=this.slowFrames=0;
      return;
    }
    if(!playing || seconds<=0)return;
    this.sampleFrames++;
    this.sampleSeconds+=seconds;
    if(seconds>1/45) this.slowFrames++;
    if(seconds<.009) this.fastFrames++;
    if(seconds>.011) this.lateFrames++;
    if(this.sampleSeconds<1) return;
    const fps=this.sampleFrames/this.sampleSeconds;
    const uneven=this.slowFrames/this.sampleFrames>.1;
    // Require evidence of high refresh in this window. A steady 60 Hz
    // display must never be classified as missing every other frame.
    this.fastHistory=this.fastFrames>=24?4:Math.max(0,(this.fastHistory??0)-1);
    const fastPanel=this.fastHistory>0 && (this.quality==='Auto' || this.quality==='Performance' || this.quality==='2K');
    const late=fastPanel && this.lateFrames>.04*this.sampleFrames;
    this.fastFrames=this.lateFrames=0;
    this.sampleFrames=this.sampleSeconds=this.slowFrames=0;
    const load=fps<40?3:fps<50 || late?2:fps<56 || uneven?1:0;
    const target=Math.max(this.minimumLoad,load);
    // Effects get cheaper immediately. Require sustained headroom to restore them.
    this.smoothWindows=load<this.effectLevel || !load ? this.smoothWindows+1 : 0;
    if(target>this.effectLevel) this.effectLevel=target;
    else if(this.smoothWindows>=4 && this.effectLevel>target) this.effectLevel--;
    const next=load>=2 ? Math.max(.7,this.renderScale-(late ? .15 : .1))
      : !load && this.smoothWindows>=6 ? Math.min(1,this.renderScale+.1) : this.renderScale;
    if(next===this.renderScale) {
      if(!load && this.smoothWindows>=4) this.pendingScale=undefined;
      return;
    }
    this.pendingScale=next;
    this.smoothWindows=0;
  }

  private resizeRenderer(): void {
    const { innerWidth: w, innerHeight: h, devicePixelRatio } = window;
    // Bound fragment work on high-DPI and 4K displays. HUD text remains native resolution.
    const ratio=renderRatio(this.quality,w,h,devicePixelRatio);
    this.renderer.setDrawingBufferSize(w, h, ratio*this.renderScale);
    this.renderer.domElement.style.width = w + 'px';
    this.renderer.domElement.style.height = h + 'px';
  }

  private handleResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.resizeRenderer();
  };
}
