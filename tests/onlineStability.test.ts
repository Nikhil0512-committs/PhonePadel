import {SwingProfile} from '../src/controller/swingProfile';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {createDefaultCalibration} from '../src/shared/swingDetector';
import {loadSavedCalibration,saveCalibration} from '../src/controller/calibrationStore';
import {ScreenPeerLink} from '../src/shared/peerLink';
import {validateIncomingMessage, type HostSnapMessage} from '../src/shared/protocol';
import {AvatarTrack, SnapshotClock, PacketTiming} from '../src/screen/playback';
import {Stamina} from '../src/shared/stamina';
import {PhonePadelScreenApp} from '../src/screen/main';
import {bindRoomCode,rememberCode,pastedCode} from '../src/ui/roomCode';

afterEach(()=>vi.unstubAllGlobals());
const vec={x:0,y:0,z:0};
const snap:HostSnapMessage={
  type:'host_snap',seq:5,sampledAt:520,rallyId:1,ballFlightId:3,
  ballActive:true,ballPos:vec,ballVel:vec,topspin:0,sidespin:0,
  p1Pos:{...vec,z:5},p2Pos:{...vec,z:-5},p1Speed:1,p2Speed:2,p1VelX:0,p2VelX:0,energy:[94,82],
};

describe('online movement',()=>{
  it('relays both seats and energy when direct transport is unavailable',()=>{
    const sendSignal=vi.fn();
    const link=new ScreenPeerLink('host',{sendSignal,onState:vi.fn(),onData:vi.fn(),onRtt:vi.fn()});
    const host=Object.assign(Object.create(PhonePadelScreenApp.prototype),snap,{
      peerLink:link,phase:'match',mode:'online_1v1',guestConnected:true,lastSnapSentAt:0,
      onlineSnapSeq:5,ball:{active:true,pos:vec,vel:vec,topspin:0,sidespin:0},energyLevels:()=>[94,82]
    });
    host.sendHostSnapIfDue(520);
    host.sendHostSnapIfDue(530);
    expect(sendSignal).toHaveBeenCalledTimes(1);
    const message=validateIncomingMessage(sendSignal.mock.calls[0]![0]);
    expect(message).toMatchObject({ok:true,value:{type:'peer_relay',payload:snap}});
  });

  it('uses only one path, drops congested snapshots and resumes relay after disconnect',()=>{
    const sendSignal=vi.fn(),send=vi.fn();
    const fast={send,readyState:'open',bufferedAmount:0};
    const peer=Object.assign(new ScreenPeerLink('host',{sendSignal,onState:vi.fn(),onData:vi.fn(),onRtt:vi.fn()}) as any,{fast});
    peer.send(snap);
    fast.bufferedAmount=90000;
    peer.send(snap);
    expect(send).toHaveBeenCalledTimes(1);
    expect(sendSignal).not.toHaveBeenCalled();
    peer.pc={connectionState:'disconnected'};
    peer.send(snap);
    expect(sendSignal).toHaveBeenCalledTimes(1);
  });

  it('keeps top speed continuous at 60 Hz from 20 Hz samples and shows depth immediately',()=>{
    const track=new AvatarTrack(),p={...vec};
    for(let i=0;i<54;i++) {
      const old=p.x;
      if(i%3===0)track.receive(p,{...vec,x:i*6.8/60},.05,true);
      track.advance(p,1/60,0,i===53?.08:0);
      if(i>12) {
        expect(p.x-old).toBeGreaterThan(.08);
        expect(p.x-old).toBeLessThan(.14);
      }
    }
    expect(p.z).toBeCloseTo(.08);
  });

  it('measures excess packet age across different browser time origins',()=>{
    const clock=new SnapshotClock();
    expect(clock.age(10000,100)).toBe(0);
    expect(clock.age(10050,200)).toBeCloseTo(.05,2);
    expect(clock.age(10100,201)).toBeLessThan(.001);
    expect(clock.age(10150,501)).toBe(.12);
    expect(clock.age(12000,2100)).toBe(0);
  });

  it('limits rescue snapshots when the direct channel is backed up',()=>{
    const sendSignal=vi.fn();
    const peer=new ScreenPeerLink('host',{sendSignal,relayReady:()=>true,onState:vi.fn(),onData:vi.fn(),onRtt:vi.fn()});
    Object.assign(peer,{fast:{readyState:'open',bufferedAmount:90000}});
    peer.send(snap);
    peer.send(snap);
    expect(sendSignal).toHaveBeenCalledTimes(1);
  });

  it.each([30,80,150,250])('keeps rendering between jittery updates at %i ms simulated RTT',rtt=>{
    const timing=new PacketTiming(),track=new AvatarTrack(),pos={...vec};
    let next=0,previous=0,steps=0;
    for(let frame=0;frame<90;frame++){
      const time=frame/60;
      while(next<21 && time>=next*.05+rtt/2000+(next%2)*.018){
        timing.sample(.05,time);
        track.receive(pos,{...vec,x:next*.1},.05,true);
        next++;
      }
      track.advance(pos,1/60,timing.jitter);
      if(pos.x>previous+.001) steps++;
      expect(Math.abs(pos.x-previous)).toBeLessThan(.21);
      previous=pos.x;
    }
    expect(steps).toBeGreaterThan(40);
    expect(pos.x).toBeLessThan(2.15);
    track.receive(pos,{...vec,x:-2},.6,false);
    expect(pos.x).toBe(-2);
  });

  it('bounds doubles backlog after a slow render without going past the server',()=>{
    const clock=new PacketTiming();
    expect(clock.advance(.5,1,.05,.033)).toBeGreaterThan(.92);
    expect(clock.advance(.99,1,.05,.033)).toBeLessThanOrEqual(1);
  });
});

it('restores directional settings and explicit defaults but ignores corrupt or outdated data',()=>{
  let value:string|null=null;
  vi.stubGlobal('localStorage',{getItem:()=>value,setItem:(_:string,v:string)=>{value=v;}});
  const cal=createDefaultCalibration('left');
  for(const count of [0,12]){
    const saved={...cal,practiceCount:count,leftAimScale:1.23,screenAngleDeg:90};
    expect(saveCalibration(saved)).toBe(true);
    expect(loadSavedCalibration()).toEqual(saved);
  }
  for(const bad of [{version:1},{neutralGravity:null},{practiceCount:1},{hand:'wrong'}]){
    value=JSON.stringify({...cal,...bad});
    expect(loadSavedCalibration()).toBeNull();
  }
  value='{';
  expect(loadSavedCalibration()).toBeNull();
  vi.stubGlobal('localStorage',{setItem:()=>{throw Error('blocked');}});
  expect(saveCalibration(cal)).toBe(false);
});

it('keeps the insertion point after uppercase conversion and a lobby redraw',()=>{
  const input:any={value:'azbc',selectionStart:2,selectionEnd:2,selectionDirection:'none',addEventListener:vi.fn(),
    setSelectionRange:vi.fn(),focus:vi.fn()};
  const change=vi.fn();
  bindRoomCode(input,false,change);
  input.oninput({});
  expect(change).toHaveBeenCalledWith('AZBC');
  expect(input.setSelectionRange).toHaveBeenCalledWith(2,2);
  vi.stubGlobal('document',{activeElement:input});
  const next={...input,value:'',setSelectionRange:vi.fn()};
  rememberCode(input)(next);
  expect(next.value).toBe('AZBC');
  expect(next.setSelectionRange).toHaveBeenCalledWith(2,2,'none');
});

it('scales recovery with reserves and charges sprints consistently across refresh rates',()=>{
  for(const character of ['maya','jake','mira','axel'] as const){
    const a=new Stamina(character),b=new Stamina(character);
    a.rally(6,36);
    for(let i=0;i<720;i++) b.rally(1/120,6/120);
    expect(b.speedFactor).toBeCloseTo(a.speedFactor,8);
    const start=a.speedFactor;
    a.endRally(1);
    a.rest(1);
    expect(a.speedFactor).toBeGreaterThan(start);
    b.endRally(1);
    for(let i=0;i<120;i++) b.rest(1/120);
    expect(b.speedFactor).toBeCloseTo(a.speedFactor,8);
  }
});

it('restores learned tuning only for the calibration that produced it',()=>{
  let stored='';
  vi.stubGlobal('localStorage',{getItem:()=>stored,setItem:(_:string,v:string)=>{stored=v;}});
  const cal=createDefaultCalibration('right');
  const input={side:'forehand',seq:1,time:2,power:.42,lift:0,faceAngle:0,source:'sensor',peakAccel:15,peakRot:80} as const;
  const first=new SwingProfile();
  for(let i=0;i<15;i++) first.apply(input,cal);
  first.save();
  expect(stored).not.toContain('samples');
  const next=new SwingProfile();
  next.restore(cal);
  expect(next.apply(input,cal).power).toBeGreaterThan(.42);
  const fresh={...cal,calibratedAt:cal.calibratedAt+1};
  next.restore(fresh);
  expect(next.apply(input,fresh).power).toBe(.42);
});

it('recognizes only complete codes and the matching type of invite',()=>{
  expect(pastedCode(' https://example.org/?join=aBcD ',false)).toBe('ABCD');
  expect(pastedCode('https://example.org/?doubles=123456',true)).toBe('123456');
  expect(pastedCode('01 23 45',true)).toBe('012345');
  expect(pastedCode('https://example.org/?join=abcd',true)).toBeNull();
  expect(pastedCode('unrelated clipboard contents',false)).toBeNull();
});

describe('paired phone menus',()=>{
  it('only accepts known commands and complete game codes over the relay',()=>{
    for(const command of ['joinABCD','join123456','duo','best5','graphics','celebrate','seat3','ready','store:123456:12345678:tokyo','store:123456:12345678:607']){
      const msg={type:'menu_action',action:'remote',command};
      expect(validateIncomingMessage(msg)).toMatchObject({ok:true,value:msg});
    }
    for(const command of [undefined,'joinA','join1234','seat8','best7','start match','join1234567','store:123456:12345678:free','store:123:12345678:tokyo','store:123456:12345678:6078']){
      expect(validateIncomingMessage({type:'menu_action',action:'remote',command}).ok).toBe(false);
    }
  });

  it('keeps menu and pairing state through message validation',()=>{
    const setup={best:3,code:'123456',status:'Waiting',sound:true,graphics:'Low',voice:'Captions',
      host:true,full:false,ready:true,busy:false,seats:'M-WR'};
    const state={type:'state',phase:'lobby',mode:'online_1v1',difficulty:'medium',players:[],
      score:{p1:0,p2:0},whoServes:1,serveSide:'right',rallyCount:0,longestRally:0,bestWallRally:0,setup};
    expect(validateIncomingMessage(state)).toMatchObject({ok:true,value:{setup}});
  });
});
