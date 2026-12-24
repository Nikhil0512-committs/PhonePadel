import {afterEach,expect,it,vi} from 'vitest';
import express from 'express';
import {once} from 'node:events';
import {accountRoutes,sessionKey} from '../server/accounts.js';
import {RoomManager} from '../server/roomManager.js';
import {TurnIssuer,turnEnabled} from '../server/turn.js';
import {addTurnOnRetry,configureTurn,detectCandidateKind} from '../src/shared/turn.client.js';
import {ScreenPeerLink} from '../src/shared/peerLink.js';
import {ScreenRtcHub} from '../src/shared/rtcPeer.js';
import {validateIncomingMessage} from '../src/shared/protocol.js';

const url='turn:turn.cloudflare.com:3478?transport=udp';
const relay={urls:[url],username:'temporary',credential:'temporary-password'};
const env=()=>{
  vi.stubEnv('PHONEPADEL_TURN_PROVIDER',undefined);
  vi.stubEnv('TURN_KEY_ID','f'.repeat(32));
  vi.stubEnv('TURN_KEY_API_TOKEN','test-secret');
};
afterEach(()=>{
  configureTurn(false);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function useTurnix() {
  vi.stubEnv('PHONEPADEL_TURN_ENABLED','true');
  vi.stubEnv('PHONEPADEL_TURN_PROVIDER','turnix');
  vi.stubEnv('TURNIX_API_KEY','mock-turnix-key');
  vi.stubEnv('TURNIX_GEO_ROUTING',undefined);
}

const regionUrls=['turn:us-west.turnix.io:3478?transport=udp','turn:us-west.turnix.io:3478?transport=tcp',
  'turns:us-west.turnix.io:443?transport=udp','turns:us-west.turnix.io:443?transport=tcp'];

it('requires the selected provider and its own key even with Cloudflare configured',async()=>{
  env();
  useTurnix();
  const mock=vi.fn();
  vi.stubGlobal('fetch',mock);
  vi.stubEnv('TURNIX_API_KEY',' ');
  expect(turnEnabled()).toBe(false);
  vi.stubEnv('PHONEPADEL_TURN_PROVIDER','unknown');
  expect(await new TurnIssuer().issue('player')).toBeUndefined();
  expect(mock).not.toHaveBeenCalled();
});

it('requests Turnix credentials server-side and returns only approved regional relays',async()=>{
  useTurnix();
  const mock=vi.fn(async()=>Response.json({
    expiresAt:new Date(Date.now()+3600_000).toISOString(),
    iceServers:[{urls:['stun:stun.turnix.io:3478']},{...relay,extra:'discard',urls:[
      ...regionUrls,url,'turn:us.turnix.io.example.com:3478?transport=udp',
      'turn:us.turnix.io:53?transport=udp','turn:evil@us.turnix.io:3478?transport=udp']}]
  }));
  vi.stubGlobal('fetch',mock);
  const issuer=new TurnIssuer();
  expect(await issuer.issue('player','203.0.113.5')).toEqual({iceServers:[{...relay,urls:regionUrls}],ttl:3600});
  expect(mock).toHaveBeenCalledWith('https://turnix.io/api/v1/credentials/ice',{
    method:'POST',redirect:'error',signal:expect.any(AbortSignal),
    headers:{Authorization:'Bearer mock-turnix-key','Content-Type':'application/json'},body:'{"ttl":3600}'
  });
  vi.stubEnv('TURNIX_GEO_ROUTING','true');
  await issuer.issue('other','2001:db8::2');
  expect(mock).toHaveBeenLastCalledWith(expect.any(String),expect.objectContaining({
    headers:expect.objectContaining({'X-TURN-CLIENT-IP':'2001:db8::2'})
  }));
});

it.each(['expired','error','wrong-provider','echo'])('keeps gameplay on fallback for %s responses',async reason=>{
  env();
  useTurnix();
  const mock=vi.fn(async()=>Response.json({
    expiresAt:new Date(Date.now()+(reason==='expired'?-1000:3600_000)).toISOString(),
    iceServers:[{...relay,urls:reason==='wrong-provider'?[url]:regionUrls,
      credential:reason==='echo'?'mock-turnix-key':'password'}]
  },{status:reason==='error'?429:200}));
  vi.stubGlobal('fetch',mock);
  const issuer=new TurnIssuer();
  expect(await issuer.issue('a')).toBeUndefined();
  expect(await issuer.issue('b')).toBeUndefined();
  expect(mock).toHaveBeenCalledTimes(1);
});

it('requires explicit opt-in in addition to server secrets',async()=>{
  env();
  vi.stubEnv('PHONEPADEL_TURN_ENABLED',undefined);
  const fetchMock=vi.fn();
  vi.stubGlobal('fetch',fetchMock);
  expect(turnEnabled()).toBe(false);
  expect(await new TurnIssuer().issue('test')).toBeUndefined();
  expect(await addTurnOnRetry({} as RTCPeerConnection)).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();
});

it('issues only temporary Cloudflare credentials to live authenticated screens',async()=>{
  env();
  vi.stubEnv('PHONEPADEL_TURN_ENABLED','true');
  const rooms=new RoomManager();
  const query=vi.fn(async()=>({rows:[{id:'player'}]}));
  const app=express();
  app.use('/api/account',accountRoutes(rooms,()=>({query})));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  try {
    const address=server.address();
    if(!address || typeof address==='string') throw Error();
    const origin='http://127.0.0.1:'+address.port;
    const cookie='pp_session='+'d'.repeat(64);
    const request=fetch;
    const mock=vi.fn(async (_url:string,_init:RequestInit)=>Response.json({
      iceServers:[{urls:['stun:stun.cloudflare.com:3478']},
        {...relay,urls:[url,'turn:other.invalid:3478','turn:turn.cloudflare.com:53?transport=udp'],unknown:'discard'}]
    },{status:201}));
    vi.stubGlobal('fetch',mock);
    const call=(site=origin)=>request(origin+'/api/account/turn',{
      method:'POST',headers:{cookie,origin:site,'Content-Type':'application/json'},body:'{}'
    });
    const screen={sessionKey:sessionKey(cookie),send:vi.fn()};
    rooms.handleMessage(screen,{type:'create_room'});
    expect((await call()).status).toBe(403);
    const phone={send:vi.fn()};
    rooms.handleMessage(phone,{type:'join',roomCode:screen.send.mock.calls[0]![0].roomCode,playerToken:'test-phone'});
    expect((await call('https://other.invalid')).status).toBe(403);
    query.mockResolvedValueOnce({rows:[]});
    expect((await call()).status).toBe(401);
    expect(mock).not.toHaveBeenCalled();
    const res=await call();
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({iceServers:[relay],ttl:3600});
    expect(mock.mock.calls[0]?.[0]).toBe('https://rtc.live.cloudflare.com/v1/turn/keys/'+'f'.repeat(32)+'/credentials/generate-ice-servers');
    expect(mock.mock.calls[0]?.[1]).toMatchObject({body:'{"ttl":3600}',headers:{Authorization:'Bearer test-secret'}});
    await call();await call();
    expect((await call()).status).toBe(204);
    expect(mock).toHaveBeenCalledTimes(3);
    rooms.handleDisconnect(phone);
    expect((await call()).status).toBe(403);
  } finally {server.close();}
});

it('requires a recent screen retry plus the connected controller token',()=>{
  let now=100;
  const rooms=new RoomManager({now:()=>now});
  const screen={sessionKey:'signed-in',send:vi.fn()};
  rooms.handleMessage(screen,{type:'create_room'});
  const roomCode=screen.send.mock.calls[0]![0].roomCode;
  const phone={send:vi.fn()};
  rooms.handleMessage(phone,{type:'join',roomCode,playerToken:'paired-controller'});
  const owner=()=>rooms.controllerRelaySession(roomCode,'paired-controller');
  expect(owner()).toBeUndefined();
  const retry={type:'rtc_offer' as const,targetPlayer:1 as const,sdp:'offer',retry:true};
  expect(validateIncomingMessage(retry)).toMatchObject({ok:true,value:retry});
  rooms.handleMessage(screen,retry);
  expect(owner()).toBe('signed-in');
  expect(rooms.controllerRelaySession(roomCode,'wrong')).toBeUndefined();
  now+=15001;
  expect(owner()).toBeUndefined();
  rooms.handleMessage(screen,retry);
  rooms.handleDisconnect(phone);
  expect(owner()).toBeUndefined();
});

it('adds TURN only on retries, coalesces requests and never signals credentials',async()=>{
  configureTurn(true);
  const load=vi.fn(async()=>Response.json({iceServers:[relay],ttl:3600}));
  vi.stubGlobal('fetch',load);
  vi.stubGlobal('window',globalThis);
  const updates=vi.fn();
  class Peer {
    constructor(private config:RTCConfiguration) {}
    getConfiguration(){return this.config;}
    setConfiguration=updates;
    addEventListener(){}
    createDataChannel(){return {addEventListener(){},close(){}};}
    async createOffer(){return {sdp:'offer'};}
    async createAnswer(){return {sdp:'answer'};}
    async setLocalDescription(){}
    async setRemoteDescription(){}
    close(){}
  }
  vi.stubGlobal('RTCPeerConnection',Peer);
  const sendSignal=vi.fn();
  const cb={sendSignal,onState:vi.fn(),onMessage:vi.fn(),onData:vi.fn(),onRtt:vi.fn()};
  const host=new ScreenPeerLink('host',cb), guest=new ScreenPeerLink('guest',cb), phone=new ScreenRtcHub(cb);
  try {
    await host.initiateOffer();
    await phone.initiateOffer(1);
    expect(load).not.toHaveBeenCalled();
    await Promise.all([host.initiateOffer(true),phone.initiateOffer(1,true)]);
    const offer=sendSignal.mock.calls.map(c=>c[0]).find(m=>m.retry);
    expect(validateIncomingMessage(offer)).toMatchObject({ok:true,value:{type:'peer_rtc_offer',retry:true}});
    await guest.handleOffer(offer.sdp,offer.retry);
    expect(load).toHaveBeenCalledTimes(1);
    expect(updates).toHaveBeenCalledTimes(3);
    for(const [config] of updates.mock.calls) {
      expect(config.iceServers).toContainEqual(relay);
      expect(config.iceServers.some((s:RTCIceServer)=>String(s.urls).startsWith('stun:'))).toBe(true);
      expect(config.iceCandidatePoolSize).toBe(0);
    }
    expect(JSON.stringify(sendSignal.mock.calls)).not.toContain(relay.credential);
  } finally {host.close();guest.close();phone.closeAll();}
});

it('leaves direct ICE alone on provider failure or a closed peer',async()=>{
  configureTurn(true);
  const pc={setConfiguration:vi.fn(),getConfiguration:()=>({})};
  vi.stubGlobal('fetch',vi.fn().mockRejectedValueOnce(Error()).mockResolvedValueOnce(Response.json({iceServers:[relay],ttl:3600})));
  expect(await addTurnOnRetry(pc as unknown as RTCPeerConnection)).toBe(false);
  configureTurn(false);configureTurn(true);
  expect(await addTurnOnRetry({...pc,signalingState:'closed'} as unknown as RTCPeerConnection)).toBe(false);
  expect(pc.setConfiguration).not.toHaveBeenCalled();
});

it.each(['local','remote'])('recognizes a selected %s TURN candidate',async side=>{
  const stats=new Map<string,object>([
    ['transport',{type:'transport',selectedCandidatePairId:'route'}],
    ['route',{localCandidateId:'local',remoteCandidateId:'remote'}],
    ['local',{candidateType:'host'}],['remote',{candidateType:'host'}]
  ]);
  stats.set(side,{candidateType:'relay'});
  expect(await detectCandidateKind({getStats:async()=>stats} as unknown as RTCPeerConnection)).toBe('TURN');
});
