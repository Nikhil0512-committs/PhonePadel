import { it, expect, vi } from 'vitest';
import { PhonePadelScreenApp } from '../src/screen/main';
import { GAME_CONFIG } from '../src/shared/config';
import { createBallState, stepBallPhysics } from '../src/shared/physics';
import { createRulesState, processGroundBounce, recordServe, recordLegalHit } from '../src/shared/rules';
import { planShot } from '../src/shared/shotPlanner';
import { shotPresets } from '../src/shared/shotPresets';
import type { Difficulty, ShotHint } from '../src/shared/types';

function run(level:Difficulty, shotHint:ShotHint, aimX:number, serve:boolean, odd:boolean, fps=60, startX=0) {
  const rules=createRulesState();
  rules.p1=odd?1:0;
  const ball=createBallState();
  const noop=()=>{};
  const app=Object.assign(Object.create(PhonePadelScreenApp.prototype),{
    rules, ball, keysDown:new Set(), phase:'match', mode:'match', ruleset:'classic',
    playerCharacter:'jake', cpuCharacter:'ryan', movementMode:'auto',difficulty:level,
    courtScene:{setShotColor:noop,triggerSwingAnim:noop,spawnBurst:noop},
    commentary:{shot:noop},audio:{playPaddleHit:noop},showShotPopup:noop,
    triggerCallout:noop,broadcastState:noop,matchStats:{fastestShotKmh:0},ballFlightId:0,
    rallyHistory:[],p1VelX:0,p2VelX:0,
  });
  app.positionAvatarsForServe();
  for(let k=0;k<fps*2;k++) app.updateAutoMovement(1/fps,false);
  const initialX=app.p2Pos.x;
  if(!serve) {app.p2Pos={x:startX,y:0,z:-5.5};app.p1Pos={x:0,y:0,z:5.5};}
  ball.pos={...app.p1Pos,y:.92};
  const shot=planShot({hitter:1,ballPos:ball.pos,isServe:serve,serveSide:odd?'left':'right',
    timingOffsetMs:0,swing:{seq:1,time:0,side:'forehand',...shotPresets[shotHint],shotHint,faceAngle:aimX,aimX}});
  Object.assign(ball,{vel:shot.velocity,topspin:shot.topspin,sidespin:shot.sidespin,active:true});
  recordServe(rules);
  if(!serve){recordLegalHit(rules,2);recordLegalHit(rules,1);}
  app.cpuMoveDelayMs=GAME_CONFIG.ai[level].reactionDelayMs;
  for(let tick=0;tick<480;tick++){
    for(const e of stepBallPhysics(ball,1/120).events) {
      if(e.type==='ground_bounce'){
        app.firstBounceZ??=e.pos.z;
        if(processGroundBounce(rules,e.pos))return {hit:false,initialX};
      }
    }
    if((tick+1)%(120/fps))continue;
    app.updateAutoMovement(1/fps,false);
    app.updateCpuReturn();
    if(rules.lastHitter===2)return {hit:true,initialX};
  }
  return {hit:false,initialX};
}

it('returns routine serves and rallies across the difficulty range',()=>{
  const rng=vi.spyOn(Math,'random').mockReturnValue(.76);
  try {
    const recovered:number[]=[];
    for(const level of ['easy','medium','hard'] as const){
      const serves=[true,false].flatMap(odd=>[-1,-.5,0,.5,1].map(x=>run(level,'auto',x,true,odd)));
      const rallies=(['drive','topspin','drop','slice','lob','smash'] as const).flatMap(h=>[-1,-.5,0,.5,1].map(x=>run(level,h,x,false,false)));
      expect(serves.every(r=>r.hit)).toBe(true);
      expect(serves[0]!.initialX).toBeGreaterThan(1);
      expect(serves[5]!.initialX).toBeLessThan(-1);
      expect(rallies.filter(r=>r.hit).length).toBeGreaterThanOrEqual(level==='easy'?24:28);
      const wide=(['drive','topspin','drop','slice','smash'] as const).flatMap(h=>[.4,.6,.8,1].map(aim=>run(level,h,aim,false,false,60,-2.6)));
      recovered.push(wide.filter(r=>r.hit).length);
    }
    expect(recovered[1]).toBeLessThan(10);
    expect(recovered[0]).toBeGreaterThan(0);
    expect(recovered[1]).toBeGreaterThan(recovered[0]!);
    expect(recovered[2]).toBeGreaterThan(recovered[1]!);
    for(const fps of [30,60,120]) {
      expect(run('easy','auto',0,true,false,fps).hit).toBe(true);
    }
  } finally {rng.mockRestore();}
});
