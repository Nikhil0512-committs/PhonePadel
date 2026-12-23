import { describe,it,expect,vi } from 'vitest';
import { SwingProfile } from '../src/controller/swingProfile';
import { createDefaultCalibration } from '../src/shared/swingDetector';
import type { SwingEvent } from '../src/shared/types';
import { PacketTiming } from '../src/screen/playback';
import { DoublesClient } from '../src/screen/doublesClient';
import { OpponentRead } from '../src/screen/opponent';
import { MatchCommentary } from '../src/screen/commentary';

describe('adaptive play',()=>{
  it('absorbs bursty arrivals, settles back and never projects into an unseen flight',()=>{
    const timing=new PacketTiming();
    let now=0, cursor=0;
    const run=(burst:boolean)=>{
      for(let i=0;i<90;i++){
        now+=burst ? (i%2?.06:.006) : .033;
        timing.sample(.033,now);
        const next=timing.advance(cursor,now,.033,.033);
        expect(next).toBeGreaterThanOrEqual(cursor);
        expect(next).toBeLessThanOrEqual(now);
        cursor=next;
      }
      return now-cursor;
    };
    const stable=run(false), noisy=run(true), recovered=run(false);
    expect(noisy).toBeGreaterThan(stable+.02);
    expect(recovered).toBeCloseTo(stable,2);
  });

  it('plays exactly one sound and pose when the displayed ball reaches contact',()=>{
    const update=vi.fn(), hit=vi.fn(), sound=vi.fn(), bounce=vi.fn();
    const scene={update,clearTrail:vi.fn(),setArenaScoreboard:vi.fn(),triggerSwingAnim:hit,
      setShotColor:vi.fn(),spawnBounceRipple:vi.fn()};
    const client:any=new DoublesClient(scene as any,{playPaddleHit:sound,playBounce:bounce} as any,
      {} as any,{} as any,'auto',vi.fn(),vi.fn(),vi.fn());
    client.lobby={me:0};
    const pos={x:1,y:1,z:3};
    const frame={time:1,ball:{...pos,x:0},positions:Array(4).fill(pos),rules:{awaitingServe:false}};
    client.frame(frame);
    const struck={...frame,time:1.06,hit:{id:1,seat:3,pos,shot:'drive',side:'forehand'}};
    client.frame(struck);
    const tick=()=>client.update(.016,0,'','',false,'local');
    tick();
    expect(sound).not.toHaveBeenCalled();
    for(let i=0;i<5 && !sound.mock.calls.length;i++) tick();
    expect(update.mock.calls.at(-1)![0].ballPos).toEqual(pos);
    expect(hit).toHaveBeenCalledWith(4,'forehand','drive',pos);
    client.frame({...struck,time:1.1,bounce:{id:1,pos}});
    client.frame({...struck,time:1.14,bounce:{id:1,pos}});
    for(let i=0;i<12;i++) tick();
    expect(sound).toHaveBeenCalledTimes(1);
    expect(bounce).toHaveBeenCalledTimes(1);
    expect(hit).toHaveBeenCalledTimes(1);
  });

  it('learns ordinary returns per side and resets after calibration',()=>{
    const profile=new SwingProfile(),cal=createDefaultCalibration();
    const input:SwingEvent={seq:1,time:1,side:'forehand',power:.42,source:'sensor',aimX:.6,
      faceAngle:.6,lift:0,spinIntent:-.4,peakRot:90,peakAccel:15};
    for(let i=0;i<18;i++) profile.apply(input,cal);
    const tuned=profile.apply(input,cal);
    expect(tuned.power).toBeGreaterThan(.42);
    expect(tuned.power).toBeLessThan(.46);
    expect(tuned.spinIntent).toBeLessThan(-.4);
    expect(tuned.aimX).toBe(.6);
    for(const power of [.1,1]) expect(profile.apply({...input,power},cal).power).toBe(power);
    expect(profile.apply({...input,side:'backhand'},cal).power).toBe(.42);
    expect(profile.apply(input,{...cal})).toEqual(input);
  });

  it('learns wide, short returns but loses the read when the player changes sides',()=>{
    const bot=new OpponentRead(),easy=new OpponentRead();
    const pos={x:2,y:0,z:-2};
    for(let i=0;i<5;i++){bot.observe(pos,'medium');easy.observe(pos,'easy');}
    expect(easy.x).toBe(0);
    expect(bot.x).toBe(.36);
    expect(bot.z).toBeGreaterThan(0);
    for(let i=0;i<2;i++) bot.observe({...pos,x:-2,z:-6},'medium');
    expect([bot.x,bot.z]).toEqual([0,0]);
  });

  it('calls a real rivalry and a reversal of the previous result',()=>{
    const mic=new MatchCommentary();
    expect(mic.opening(1,'Jake','Maya',5,{mine:3,theirs:5,wins:2,losses:4})).toMatch(/4 to 2.*5 to 3/);
    expect(mic.point(5000,{p1:5,p2:2,winner:1,pointsToWin:5},
      {winner:1,scored:true,reason:'Out of bounds'},'Jake')).toMatch(/turns the tables/);
  });
});
