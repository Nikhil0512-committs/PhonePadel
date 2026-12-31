import { expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { accountRoutes, migration, sessionKey } from '../server/accounts.js';
import { RoomManager } from '../server/roomManager.js';

it('saves completed CPU and online matches once, applies locks and isolates accounts', async () => {
  const db = new PGlite();
  await db.exec(migration);
  const app = express();
  const rooms = new RoomManager();
  app.use('/api/account',accountRoutes(rooms,()=>db));
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('No server');
  const origin = 'http://127.0.0.1:' + address.port;
  const request = async (path:string,cookie = '',body?:object,status=200) => {
    const r = await fetch(origin + '/api/account/' + path,{
      method:body?'POST':'GET',headers:{'content-type':'application/json',origin,cookie},
      body:body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json();
    expect(r.status,JSON.stringify(data)).toBe(status);
    return {data,cookie:r.headers.get('set-cookie')?.split(';')[0] ?? ''};
  };
  try {
    const password = randomUUID();
    const alice = {name:'alice',password};
    const first = await request('signup','',alice);
    await request('logout',first.cookie,{});
    expect((await request('me',first.cookie)).data).toBeNull();
    await request('login','',{name:'alice',password:randomUUID()},401);
    const host = (await request('login','',alice)).cookie;
    const guest = (await request('signup','',{name:'bob',password})).cookie;
    let room = '', screenToken = '', pin='';
    rooms.handleMessage({sessionKey:sessionKey(host),send(m){
      if (m.type === 'room_created') { room=m.roomCode; screenToken=m.screenToken;pin=m.pin!; }
    }},{type:'create_room'});
    const phone={send(){}},token=randomUUID();
    rooms.handleMessage(phone,{type:'join',roomCode:room,playerToken:token});
    const remote=async(path:string,body?:object,auth={room,pin,token})=>fetch(origin+'/api/account/'+path,{
      method:body?'POST':'GET',headers:{origin,cookie:guest,'cf-connecting-ip':'192.0.2.10','Content-Type':'application/json','X-PP-Controller':JSON.stringify(auth)},
      body:body?JSON.stringify(body):undefined
    });
    expect((await remote('me',undefined,{room,pin:'000000',token})).status).toBe(403);
    expect((await remote('me',undefined,{room,pin,token:randomUUID()})).status).toBe(403);
    expect((await remote('purchase',{item:'lime'})).status).toBe(403);
    expect((await remote('logout',{})).status).toBe(403);
    expect((await (await remote('me?offset=0')).json()).name).toBe('alice');
    const invite={action:'invite',name:'bob',room,screenToken};
    await request('friends','',undefined,401);
    await request('friends',host,invite,400);
    await request('friends',host,{name:'alice',action:'request'},400);
    expect((await remote('friends',{name:'Bob',action:'request'})).status).toBe(200);
    await request('friends',host,{name:'bob',action:'accept'},400);
    await request('friends',guest,{name:'alice',action:'request'},400);
    expect((await request('friends',guest)).data).toEqual([{name:'alice',status:'incoming',online:false,sent:false}]);
    await request('friends',guest,{name:'alice',action:'accept'});
    await request('friends',host,{...invite,screenToken:'wrong'},400);
    expect((await remote('friends',{name:'bob',action:'invite'})).status).toBe(200);
    expect((await (await remote('friends')).json())[0].sent).toBe(true);
    expect((await request('friends',guest)).data).toEqual([{name:'alice',status:'friend',online:true,invite:room,sent:false}]);
    await request('friends',guest,{name:'alice',action:'dismiss'});
    expect((await request('friends',guest)).data[0].invite).toBeUndefined();
    await request('friends',guest,{name:'alice',action:'remove'});
    expect((await request('friends',host)).data).toEqual([]);
    rooms.handleMessage({sessionKey:sessionKey(guest),send(){}},{type:'join_guest_screen',roomCode:room,guestToken:randomUUID()});
    const setup = {room,screenToken,id:randomUUID(),online:false,target:5,theme:'sakura',difficulty:'easy',
      ruleset:'classic',player:'jake',opponent:'maya'};
    const stats = {id:setup.id,p1:5,p2:3,rally:8,speed:64,smash1:61,smash2:53,hits1:14,hits2:7,perfect1:3,perfect2:2};
    await request('begin',host,{...setup,player:'rowan'},403);
    await request('begin',host,setup);
    await request('finish',host,{...stats,p2:4},400);
    await request('finish',guest,stats,404);
    await request('finish',host,stats);
    await request('finish',host,stats);
    expect((await request('me',host)).data.xp).toBe(100);
    expect((await request('me',guest)).data.xp).toBe(0);
    for (const [online,p1,p2] of [[false,1,5],[true,2,5],[true,5,2]] as const) {
      const id = randomUUID();
      await request('begin',host,{...setup,id,online});
      await request('finish',host,{...stats,id,p1,p2});
    }
    expect((await request('me',host)).data).toMatchObject({xp:330,wins:2,losses:2,mastery:{jake:2}});
    const rivals=(await request('rivals',host)).data;
    expect(rivals).toHaveLength(1);
    expect(await (await remote('rivals')).json()).toEqual(rivals);
    rooms.handleDisconnect(phone);
    expect((await remote('me')).status).toBe(403);
    expect(rivals[0]).toMatchObject({name:'bob',wins:1,losses:1,margin:3,rally:8,avatar:'maya',streak:1,form:'WL',weekly_wins:1,weekly_losses:1,speed:64,closest:'5–2',smash:61});
    expect((await request('rivals',guest)).data[0]).toMatchObject({name:'alice',streak:-1,smash:53});
    await request('gear',host,{paddle:5,trail:1,impact:2},403);
    await request('gear',host,{paddle:3,trail:1,impact:2});
    expect((await request('me',host)).data.gear).toEqual({paddle:3,trail:1,impact:2});
    const other = (await request('me',guest)).data;
    expect(other).toMatchObject({xp:200,wins:1,losses:1,mastery:{maya:1}});
    expect(other.history[0]).toMatchObject({mine:2,theirs:5,xp:50,player:'maya',hits:7,rival:'alice'});
    await request('begin',host,{...setup,id:randomUUID(),player:'marcus'});
    // Two wins and two losses, including a duplicate finish request.
    expect((await request('me',host)).data).toMatchObject({coins:140,owned:[]});
    expect(other.coins).toBe(70);
    await request('purchase','',{item:'lime'},401);
    await request('purchase',host,{item:'free'},400);
    await request('purchase',host,{item:'tokyo',price:0},409);
    await request('begin',host,{...setup,id:randomUUID(),theme:'tokyo'},403);
    await request('gear',host,{paddle:6,trail:6,impact:6},403);
    const id=randomUUID();
    await request('begin',host,{...setup,id});
    await request('finish',host,{...stats,id});
    const buy=()=>request('purchase',host,{item:'tokyo',price:0});
    expect((await buy()).data).toEqual({coins:40,owned:['tokyo']});
    expect((await buy()).data).toEqual({coins:40,owned:['tokyo']});
    await request('begin',host,{...setup,id:randomUUID(),theme:'tokyo'});
    await request('purchase',host,{item:'lime'},409);
    const next=randomUUID();
    await request('begin',host,{...setup,id:next});
    await request('finish',host,{...stats,id:next});
    await request('purchase',host,{item:'lime'});
    await request('gear',host,{paddle:6,trail:6,impact:6});
    expect((await request('me',host)).data).toMatchObject({coins:10,owned:['tokyo','lime'],gear:{paddle:6}});
    expect((await request('me',guest)).data).toMatchObject({coins:70,owned:[]});
  } finally {
    server.close();
    await db.close();
  }
},30000);
