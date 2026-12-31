import { clientIp, clientAddress, renderOrigin, renderRequest, RateLimit } from './limits.js';
import { TurnIssuer, turnEnabled } from './turn.js';
import { Friends } from './friends.js';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import express from 'express';
import { Pool } from 'pg';
import { lookup } from 'node:dns/promises';
import { isIPv4, Socket, type LookupFunction } from 'node:net';
import { GAME_CONFIG } from '../src/shared/config.js';
import { coinReward, shopPrices, courtAvailable, available, reward, unlockXP, type MatchSetup } from '../src/shared/progression.js';
import type { RoomManager } from './roomManager.js';

export const migration = readFileSync('server/accounts.sql', 'utf8');
export interface Store {
  query(sql: string, args?: unknown[]): Promise<{ rows: Record<string, any>[] }>;
}

// Some local resolvers cannot resolve the Neon pooler. Only retry the public
// hostname, never the connection URL. TLS still verifies the original endpoint.
async function resolvePooler(host: string) {
  try {
    return await lookup(host, { all: true });
  } catch (error) {
    const response = await fetch('https://dns.google/resolve?type=A&name=' + encodeURIComponent(host),
      { signal: AbortSignal.timeout(3500) });
    if (!response.ok) throw error;
    const { Answer } = await response.json() as { Answer?: {type:number; data:string}[] };
    const records = Answer?.filter(a => a.type === 1 && isIPv4(a.data));
    if (!records?.length) throw error;
    return records.map(a => ({address: a.data, family: 4}));
  }
}

const neonLookup: LookupFunction = (host, options, done) => {
  void resolvePooler(host).then(addresses => {
    if (options.all) done(null, addresses);
    else done(null, addresses[0]!.address, addresses[0]!.family);
  }, error => done(error, ''));
};

function neonSocket(host: string, port: number) {
  const socket = new Socket();
  const connect = socket.connect.bind(socket);
  socket.connect = () => connect({ host, port, autoSelectFamily: true, autoSelectFamilyAttemptTimeout: 500, lookup: neonLookup });
  return socket;
}

export async function connectDatabase(): Promise<Pool> {
  let url = process.env.PHONEPADEL_DATABASE_URL;
  if (!url && process.platform === 'win32' && process.env.LOCALAPPDATA && existsSync(join(process.env.LOCALAPPDATA, 'PhonePadel/neon.dpapi'))) {
    url = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `$ErrorActionPreference = 'Stop'; Import-Module "$PSHOME\\Modules\\Microsoft.PowerShell.Security"; $pw = Get-Content -LiteralPath (Join-Path $env:LOCALAPPDATA 'PhonePadel/neon.dpapi') | ConvertTo-SecureString; [Console]::Write([Net.NetworkCredential]::new('', $pw).Password)`],
      { encoding: 'utf8', windowsHide: true });
  }
  if (!url) throw Error('No Neon connection string set');
  const endpoint = new URL(url);
  if (!['postgresql:', 'postgres:'].includes(endpoint.protocol) || !endpoint.hostname.endsWith('.neon.tech')
      || !endpoint.username || !endpoint.password || endpoint.pathname.length < 2) {
    throw Error('Invalid Neon connection string');
  }
  // Pass TLS options directly so connection string parsing cannot downgrade certificate checks.
  const port = Number(endpoint.port || 5432);
  const pool = new Pool({
    host: endpoint.hostname, port, stream: () => neonSocket(endpoint.hostname, port),
    database: decodeURIComponent(endpoint.pathname.slice(1)),
    user: decodeURIComponent(endpoint.username), password: decodeURIComponent(endpoint.password),
    ssl: { rejectUnauthorized: true, servername: endpoint.hostname },
    enableChannelBinding: true,
    max: 4, idleTimeoutMillis: 60000, connectionTimeoutMillis: 15000, statement_timeout: 10000,
    query_timeout: 20000, keepAlive: true, keepAliveInitialDelayMillis: 10000,
  });
  pool.on('error', () => console.warn('Database connection interrupted'));
  try {
    await pool.query(migration);
    return pool;
  } catch (error) {
    await pool.end();
    throw error;
  }
}

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export function sessionKey(cookie = '') {
  const token = /(?:^|;\s*)pp_session=([a-f0-9]{64})(?:;|$)/.exec(cookie)?.[1];
  return token ? hash(token) : '';
}
const derive = (password: string, salt: string) => new Promise<Buffer>((resolve, reject) =>
  scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
    (err, key) => err ? reject(err) : resolve(key)));

const uuid = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(v);
const validSetup = (m: MatchSetup) => uuid(m.id) && typeof m.online === 'boolean' &&
  GAME_CONFIG.rules.targetScoreOptions.some(t => t === m.target) &&
  Object.hasOwn(GAME_CONFIG.themes, m.theme) && ['classic','padel_walls'].includes(m.ruleset) &&
  ['easy','medium','hard'].includes(m.difficulty) && [m.player,m.opponent].every(c =>
    typeof c === 'string' && Object.hasOwn(unlockXP,c));

export async function member(db: Store, key: string) {
  if (!key) return;
  const {rows} = await db.query(`select p.id,p.name,p.gear,p.owned,p.spent,
    bool_or(r.setup->>'stage'='2' and r.setup->>'cleared'='true') is true solar,coalesce(sum(r.xp),0)::int xp,
    count(*) filter(where mine>theirs)::int wins,count(*) filter(where mine<theirs)::int losses
    from phonepadel.sessions s join phonepadel.players p on s.player=p.id
    left join phonepadel.results r on r.player=p.id where token=$1 and expires>now() group by p.id`, [key]);
  const user=rows[0];
  if(user) user.coins=user.wins*coinReward(true)+user.losses*coinReward(false)-user.spent;
  return user;
}

export function accountRoutes(rooms: RoomManager, getStore: () => Store | undefined) {
  const router = express.Router();
  const friends=new Friends(rooms);
  const turn=new TurnIssuer();
  const turnIps=new RateLimit(8,1/60);
  const attempts=new RateLimit(12,.2);
  let active = 0;
  const apiLimit=new RateLimit(60,5);
  router.use((req,res,next)=>{
    if(!apiLimit.take(clientAddress(req))) {
      res.set({'Retry-After':'1','Cache-Control':'no-store'}).status(429).json({error:'Please slow down.'});
      return;
    }
    next();
  });
  router.use(express.json({limit:'8kb',inflate:false}));
  router.use(async (req, res) => {
    res.set('Cache-Control','no-store');
    const fail = (status:number, error:string) => { res.status(status).json({error}); };
    const db = getStore();
    if (!db) {
      res.status(503).json({error:'Account service offline. No XP will be saved.',practice:true});
      return;
    }
    let key = sessionKey(req.headers.cookie);
    let b = req.body ?? {};
    // Never fall back to a browser cookie for delegated controller requests.
    const delegated=req.get('X-PP-Controller');
    if(delegated!==undefined){
      const read=req.method==='GET' && ['/me','/friends','/rivals','/paired'].includes(req.path);
      if(!read && !(req.method==='POST' && req.path==='/friends'))return fail(403,'Use the game screen.');
      let auth;
      try{auth=JSON.parse(delegated);}catch{return fail(400,'Invalid controller.');}
      const paired=rooms.pairedAccount(auth?.room,auth?.token,auth?.pin);
      if(!paired)return fail(403,'Check the TV PIN and phone connection.');
      if(req.path==='/paired'){res.json({ok:true});return;}
      key=paired.key;
      if(!read)b={action:b.action,name:b.name,room:paired.room,screenToken:paired.screenToken};
    }
    try {
      if(req.method==='GET' && req.path==='/friends'){
        const player=(await db.query('select player id from phonepadel.sessions where token=$1 and expires>now()',[key])).rows[0];
        if(!player) return fail(401,'Sign in to see friends.');
        res.json(await friends.list(db,player.id));return;
      }
      if(req.method==='GET' && req.path==='/rivals') {
        const user=await member(db,key);
        if(!user) return fail(401,'Sign in to see your rivals.');
        const {rows}=await db.query(`with games as (
          select r.*,row_number() over(partition by rival order by finished desc,id) n
          from phonepadel.results r where player=$1 and rival is not null
        )
        select p.name, count(*) filter(where mine>theirs)::int wins,
          count(*) filter(where mine<theirs)::int losses,
          max((stats->>'speed')::int) speed,
          max((case when flipped then stats->>'smash2' else stats->>'smash1' end)::int) smash,
          (array_agg(mine::text||'–'||theirs::text order by mine-theirs,finished desc) filter(where mine>theirs))[1] closest,
          count(*) filter(where mine>theirs and finished>=date_trunc('week',now(),'UTC'))::int weekly_wins,
          count(*) filter(where mine<theirs and finished>=date_trunc('week',now(),'UTC'))::int weekly_losses,
          greatest(0,max(mine-theirs)) margin,max((stats->>'rally')::int) rally,
          max(case when flipped then setup->>'player' else setup->>'opponent' end) filter(where n=1) avatar,
          max(mine) filter(where n=1) mine,max(theirs) filter(where n=1) theirs,
          string_agg(case when mine>theirs then 'W' else 'L' end,'' order by n) filter(where n<=5) form,
          case when max(mine) filter(where n=1)>max(theirs) filter(where n=1)
            then coalesce(min(n) filter(where mine<theirs)-1,count(*))
            else -coalesce(min(n) filter(where mine>theirs)-1,count(*)) end::int streak
        from games join phonepadel.players p on p.id=games.rival group by p.name order by max(finished) desc`,[user.id]);
        res.json(rows);return;
      }
      if (req.method === 'GET' && req.path === '/me') {
        const user = await member(db,key);
        if (!user) { res.json(null); return; }
        const offset = Math.max(0,Math.min(1000000,Number(req.query.offset) || 0));
        const {rows} = await db.query(`select r.*,p.name rival_name,
          (select jsonb_object_agg(hero,wins) from (
            select case when flipped then setup->>'opponent' else setup->>'player' end hero,
              count(*)::int wins from phonepadel.results
            where player=$1 and mine>theirs group by 1
          ) totals where hero is not null) mastery
          from phonepadel.results r
          left join phonepadel.players p on p.id=r.rival where player=$1 order by finished desc limit 20 offset $2`,[user.id,offset]);
        const history = rows.map(r => ({
          ...r.setup, id:r.id, played:r.finished, mine:r.mine, theirs:r.theirs, xp:r.xp,
          player:r.flipped?r.setup.opponent:r.setup.player, opponent:r.flipped?r.setup.player:r.setup.opponent,
          rival:r.setup.doubles?.rivals ?? r.rival_name ?? 'AI', rally:r.stats.rally, speed:r.stats.speed,
          hits:r.flipped?r.stats.hits2:r.stats.hits1, perfect:r.flipped?r.stats.perfect2:r.stats.perfect1,
        }));
        res.json({name:user.name, coins:user.coins, owned:user.owned, gear:user.gear, solar:user.solar, xp:user.xp, wins:user.wins, losses:user.losses, mastery:rows[0]?.mastery??{}, history});
        return;
      }
      if (req.method !== 'POST' || !req.is('application/json') ||
          (renderOrigin() ? !renderRequest(req.headers) || req.headers.origin!==renderOrigin() :
            req.headers.origin !== req.protocol + '://' + req.headers.host)) return fail(403,'Use the game screen.');
      const secure = renderRequest(req.headers) || req.secure || req.hostname.endsWith('.trycloudflare.com');
      if (!secure && !['localhost','127.0.0.1'].includes(req.hostname)) return fail(403,'Sign in over HTTPS.');
      if (req.path === '/turn') {
        if (!turnEnabled()) { res.status(204).end(); return; }
        if (!turnIps.take(clientAddress(req))) return fail(429,'Please retry later.');
        // The controller has no login cookie. Allow only the paired phone
        // during a short retry window opened by its authenticated screen.
        const session=()=>b.playerToken!==undefined
          ? rooms.controllerRelaySession(b.roomCode,b.playerToken)
          : rooms.hasRelayPeer(key) ? key : undefined;
        const owner=session();
        if (!owner) return fail(403,'Connect a second device first.');
        const player=(await db.query('select player id from phonepadel.sessions where token=$1 and expires>now()',[owner])).rows[0];
        if (!player) return fail(401,'Sign in to use the relay.');
        const grant=await turn.issue(player.id,renderRequest(req.headers) ? clientIp(req) : undefined);
        if (!grant || session()!==owner) { res.status(204).end(); return; }
        res.json(grant);
        return;
      }
      if (req.path === '/logout') {
        await db.query('delete from phonepadel.sessions where token=$1',[key]);
        res.clearCookie('pp_session',{path:'/'}).json({ok:true});
        return;
      }
      if (req.path === '/login' || req.path === '/signup') {
        if (!attempts.take(clientAddress(req)) || active >= 4) return fail(429,'Please wait a minute and try again.');
        if (typeof b.name !== 'string' || !/^[a-zA-Z0-9_]{3,20}$/.test(b.name) ||
            typeof b.password !== 'string' || b.password.length < 10 || b.password.length > 128)
          return fail(400,'Use 3–20 letters, numbers or underscores and a password of 10–128 characters.');
        const name = b.name.toLowerCase();
        active++;
        try {
          const signup = req.path === '/signup';
          const user = signup ? null : (await db.query('select id,salt,digest from phonepadel.players where name=$1',[name])).rows[0];
          const salt = user?.salt ?? randomBytes(16).toString('hex');
          const digest = await derive(b.password,salt);
          const id = user?.id ?? randomUUID();
          if (signup) {
            await db.query('insert into phonepadel.players(id,name,salt,digest) values($1,$2,$3,$4)',
              [id,name,salt,digest.toString('hex')]);
          } else if (!user || !timingSafeEqual(Buffer.from(user.digest,'hex'),digest)) {
            return fail(401,'Incorrect username or password.');
          }
          const token = randomBytes(32).toString('hex');
          await db.query('insert into phonepadel.sessions(token,player) values($1,$2)', [hash(token),id]);
          res.cookie('pp_session',token,{httpOnly:true,sameSite:'lax',secure,path:'/',maxAge:2592000000}).json({ok:true});
        } finally { active--; }
        return;
      }
      const user = await member(db,key);
      if (!user) return fail(401,'Sign in again to save matches.');
      if(req.path==='/friends'){
        const problem=await friends.change(db,user.id,key,b);
        if(problem) return fail(400,problem);
        res.json({ok:true});return;
      }
      if(req.path==='/purchase'){
        const price=shopPrices.get(b.item);
        if(!price) return fail(400,'Unknown shop item.');
        if(user.owned.includes(b.item)){res.json({coins:user.coins,owned:user.owned});return;}
        if(user.coins<price) return fail(409,'Not enough Court Coins.');
        // Compare-and-swap prevents two tabs spending the same earnings.
        const updated=await db.query(`update phonepadel.players
          set spent=spent+$1, owned=array_append(owned,$2::text)
          where id=$3 and spent=$4 and not ($2=any(owned)) returning owned`,
          [price,b.item,user.id,user.spent]);
        if(!updated.rows.length) return fail(409,'Balance changed. Reopen the shop.');
        res.json({coins:user.coins-price,owned:updated.rows[0]!.owned});return;
      }
      if(req.path==='/gear'){
        const {paddle,trail,impact}=b;
        if(![paddle,trail,impact].every(id=>available(id,user.xp,user.solar,user.owned))) return fail(403,'Finish locked.');
        await db.query('update phonepadel.players set gear=$1 where id=$2',[JSON.stringify({paddle,trail,impact}),user.id]);
        res.json({ok:true});return;
      }
      if (req.path === '/begin') {
        if (!validSetup(b)) return fail(400,'Invalid match settings.');
        if(!courtAvailable(b.theme,user.owned)) return fail(403,'Court locked.');
        const pair = rooms.matchSessions(b.room,b.screenToken);
        if (!pair || pair.host !== key) return fail(403,'Reconnect the game screen.');
        const guest = b.online ? await member(db,pair.guest) : null;
        if (b.online && (!guest || guest.id === user.id)) return fail(409,'Online XP requires two different signed-in players.');
        if (unlockXP[b.player as MatchSetup['player']] > user.xp ||
            (guest && unlockXP[b.opponent as MatchSetup['player']] > guest.xp)) return fail(403,'Character locked.');
        const {id,online,target,theme,ruleset,difficulty,player,opponent} = b;
        const setup = {id,online,target,theme,ruleset,difficulty,player,opponent};
        await db.query('insert into phonepadel.matches(id,host,guest,setup) values($1,$2,$3,$4)',
          [id,user.id,guest?.id ?? null,JSON.stringify(setup)]);
        res.json({ok:true});
        return;
      }
      if (req.path !== '/finish' || !uuid(b.id)) return fail(400,'Invalid match.');
      const row = (await db.query('select * from phonepadel.matches where id=$1 and host=$2',[b.id,user.id])).rows[0];
      if (!row) return fail(404,'Match not found.');
      if (row.finished) { res.json({xp:row.xp1}); return; }
      const {p1,p2,rally,speed,hits1,hits2,perfect1,perfect2,smash1=0,smash2=0} = b;
      const max = Math.max(p1,p2);
      const {target,online} = row.setup;
      if (smash1>speed || smash2>speed || ![p1,p2,rally,speed,hits1,hits2,perfect1,perfect2,smash1,smash2].every(n=>Number.isInteger(n)&&n>=0&&n<=100000) ||
          max < target || Math.abs(p1-p2) < 2 || (max > target && Math.abs(p1-p2) !== 2) ||
          perfect1>hits1 || perfect2>hits2) return fail(400,'Invalid final score or stats.');
      const stats = JSON.stringify({rally,speed,hits1,hits2,perfect1,perfect2,smash1,smash2});
      // One conditional write commits both players' results. XP is summed from finished rows.
      const saved = await db.query(`update phonepadel.matches set finished=now(),p1=$1,p2=$2,xp1=$3,xp2=$4,stats=$5
        where id=$6 and host=$7 and finished is null returning xp1`,
        [p1,p2,reward(online,p1>p2),online?reward(true,p2>p1):null,stats,b.id,user.id]);
      if (!saved.rows.length) return fail(409,'Match already recorded.');
      res.json({xp:saved.rows[0]!.xp1});
    } catch (err) {
      if ((err as {code?:string}).code === '23505') return fail(409,'That username or match already exists.');
      res.status(503).json({error:'Account service unavailable. Try again.'});
    }
  });
  return router;
}
