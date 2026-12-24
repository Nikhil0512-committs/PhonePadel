import { clientAddress, renderOrigin, renderRequest, loopback, RateLimit, SocketLimits } from './limits.js';
import { turnEnabled } from './turn.js';
import { attachDoubles } from './doubles.js';
import { accountRoutes, connectDatabase, sessionKey } from './accounts.js';
import { AccountConnection } from './recovery.js';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import { WebSocketServer, type WebSocket } from 'ws';
import { GAME_CONFIG } from '../src/shared/config.js';
import {
  validateIncomingMessage,
  type ClientToServerMessage,
  type ServerToClientMessage,
} from '../src/shared/protocol.js';
import { RoomManager, type SocketSender } from './roomManager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Works from both tsx (server/index.ts) and compiled JS (dist-server/server/index.js)
const projectRoot = fs.existsSync(path.resolve(__dirname, '../dist'))
  ? path.resolve(__dirname, '..')
  : path.resolve(__dirname, '../..');
const distDir = path.join(projectRoot, 'dist');
const warmHashPath=path.join(distDir,'warmup.sha256');
const warmScript=fs.existsSync(warmHashPath) ? " 'sha256-"+fs.readFileSync(warmHashPath,'utf8').trim()+"'" : '';
const port = Number(process.env.PORT ?? GAME_CONFIG.server.defaultPort);
const publicUrlEnv = renderOrigin() || process.env.PUBLIC_URL?.replace(/\/+$/, '') || null;

function getLanAddresses(): string[] {
  const results: string[] = [];
  const nets = os.networkInterfaces();
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        results.push(net.address);
      }
    }
  }
  return results;
}

function resolveRequestOrigin(req: Request): string {
  if (publicUrlEnv) return publicUrlEnv;
  return req.protocol+'://'+(req.headers.host ?? 'localhost:'+port);
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', loopback);
app.set('env','production');
const requests=new RateLimit(180,20);
const sockets=new SocketLimits();
app.use((req,res,next)=>{
  if(!requests.take(clientAddress(req))) {
    res.set('Retry-After','1').status(429).json({error:'Please slow down.'});
    return;
  }
  res.set('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'" + warmScript + "; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://nikhil0512-committs.github.io/PhonePadel/media/; connect-src 'self' blob: https://nikhil0512-committs.github.io/PhonePadel/media/; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  next();
});
app.use((_req,res,next)=>{
  res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','X-Frame-Options':'DENY'});
  next();
});

const roomManager = new RoomManager();
const accounts=new AccountConnection(connectDatabase);
const localKey=process.platform==='win32' && process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA,'PhonePadel/neon.dpapi') : undefined;
const configured=()=>!!process.env.PHONEPADEL_DATABASE_URL || !!(localKey && fs.existsSync(localKey));
if(localKey && !process.env.PHONEPADEL_DATABASE_URL) {
  fs.watchFile(localKey,{interval:2000,persistent:false},(stat,prev)=>{
    if(stat.size>0 && stat.mtimeMs!==prev.mtimeMs) void accounts.start(true);
  });
}
if(configured()) void accounts.start();
// Render checks the web process. Database outages must not evict the only
// instance serving the landing page, reconnect screen and existing sockets.
app.get('/healthz', (_req,res)=>{
  res.set('Cache-Control','no-store').json({ready:true,accountsReady:accounts.available});
});
app.use('/api/account', (_req,res,next)=>{
  if(!accounts.available && configured()) {
    res.set({'Cache-Control':'no-store','Retry-After':'3'}).status(503)
      .json({error:'Reconnecting to player accounts. Please retry shortly.'});
    return;
  }
  next();
},accountRoutes(roomManager,()=>accounts.available ? accounts : undefined));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    rooms: roomManager.getRoomCount(),
    uptimeSec: Math.round(process.uptime()),
  });
});

app.get('/api/info', (req: Request, res: Response) => {
  const origin = resolveRequestOrigin(req);
  const lanIps = loopback(req.socket.remoteAddress) && !req.headers['cf-connecting-ip'] && !req.secure ? getLanAddresses() : [];
  const isHttps = origin.startsWith('https://');
  res.json({
    appName: GAME_CONFIG.appName,
    origin,
    publicUrl: publicUrlEnv,
    turnEnabled: turnEnabled(),
    isHttps,
    lanUrls: lanIps.map((ip) => `http://${ip}:${port}`),
    rooms: roomManager.getRoomCount(),
  });
});

// Production static assets
if (fs.existsSync(distDir)) {
  const screenHtml = path.join(distDir, 'index.html');
  const controllerHtml = path.join(distDir, 'controller', 'index.html');

  app.get(['/controller', '/controller/'], (_req: Request, res: Response) => {
    res.sendFile(controllerHtml);
  });

  // Enumerate once at boot. Never compress on a gameplay tick.
  const files = new Map<string,string>();
  for (const dir of ['assets','media']) {
    const folder = path.join(distDir,dir);
    if (!fs.existsSync(folder)) continue;
    for (const file of fs.readdirSync(folder)) {
      files.set('/'+dir+'/'+file,path.join(folder,file));
    }
  }
  app.get(/^\/(?:assets|media)\//, (req,res) => {
    const file = files.get(req.path);
    if (!file || /\.(gz|br)$/.test(file)) return res.sendStatus(404);
    let suffix = '';
    if (files.has(req.path+'.br') && !req.headers.range) {
      res.vary('Accept-Encoding');
      const encoding = req.acceptsEncodings('br','gzip','identity');
      if (!encoding) return res.sendStatus(406);
      if (encoding !== 'identity') {
        suffix = encoding === 'br' ? '.br' : '.gz';
        res.set('Content-Encoding',encoding);
      }
    }
    // Express treats any value containing "/" as a literal MIME type on Linux.
    res.type(path.extname(file));
    res.sendFile(file+suffix,{immutable:true,maxAge:'1y'});
  });
  app.use((_req,res,next) => {
    res.set('Cache-Control','no-cache');
    next();
  });
  app.use(express.static(distDir));

  app.get('/', (_req: Request, res: Response) => {
    res.sendFile(screenHtml);
  });

  // Fallback for SPA navigation
  app.use((req: Request, res: Response, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
      next();
      return;
    }
    if (req.path.startsWith('/controller')) {
      res.sendFile(controllerHtml);
      return;
    }
    res.sendFile(screenHtml);
  });
}

const server = http.createServer({
  headersTimeout:65000,requestTimeout:90000,keepAliveTimeout:60000,
},app);
server.maxConnections=1024;
const wss = new WebSocketServer({
  server,
  path: '/ws',
  verifyClient({req},done) {
    if(!sockets.accept(clientAddress(req))) return done(false,429,'Too many connections');
    const origin=req.headers.origin;
    if(renderOrigin()) {
      if(!renderRequest(req.headers) || origin!==renderOrigin()) return done(false,403,'Use the game origin');
    } else if(origin && origin!==((loopback(req.socket.remoteAddress) && req.headers['x-forwarded-proto']==='https')?'https://':'http://')+req.headers.host)
      return done(false,403,'Use the game origin');
    done(true);
  },
  maxPayload: GAME_CONFIG.server.maxMessageBytes,
  perMessageDeflate: false, // Skip zlib overhead on tiny low-latency swing frames
});

function wrapSocket(ws: WebSocket): SocketSender {
  return {
    send(message: ServerToClientMessage) {
      if(message.type==='peer_relay' && message.payload.type==='host_snap' &&
        ws.bufferedAmount>GAME_CONFIG.online.maxSnapBufferedBytes) return;
      if(ws.bufferedAmount>512*1024) return ws.terminate();
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify(message));
      }
    },
    close(code?: number, reason?: string) {
      ws.close(code, reason);
    },
  };
}

wss.on('connection', (ws: WebSocket, req) => {
  // Disable Nagle's algorithm so tiny swing JSON frames flush immediately.
  req.socket.setNoDelay?.(true);
  const sender = wrapSocket(ws);
  if (req.headers.origin === 'https://' + req.headers.host ||
      req.headers.origin === 'http://' + req.headers.host) sender.sessionKey = sessionKey(req.headers.cookie);

  else if(req.headers.origin) { ws.close(1008,'Use the game origin'); return; }
  const budget=sockets.track(clientAddress(req));
  ws.once('close',budget.release);
  if (req.url === '/ws?doubles') return attachDoubles(ws, accounts.available ? accounts : undefined, sender.sessionKey,budget);
  let alive=true;
  const heartbeat=setInterval(()=>{
    if(!alive) return ws.terminate();
    alive=false;
    ws.ping();
  },30000);
  ws.on('pong',()=>{alive=true;});
  ws.once('close',()=>clearInterval(heartbeat));
  ws.on('message', (data, isBinary) => {
    if(!budget.frame(Buffer.byteLength(data as Buffer))) return ws.terminate();
    if (isBinary) {
      sender.send({
        type: 'error',
        code: 'BINARY_NOT_SUPPORTED',
        message: 'Only JSON text frames are accepted.',
      });
      return;
    }
    const text = data.toString();
    if (text.length > GAME_CONFIG.server.maxMessageBytes) {
      sender.send({
        type: 'error',
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Message exceeds maximum allowed size.',
      });
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      sender.send({
        type: 'error',
        code: 'INVALID_JSON',
        message: 'Message could not be parsed as JSON.',
      });
      return;
    }

    const result = validateIncomingMessage(parsed);
    if (!result.ok) {
      sender.send({
        type: 'error',
        code: 'INVALID_MESSAGE',
        message: result.error,
      });
      return;
    }

    roomManager.handleMessage(sender, result.value as ClientToServerMessage);
  });

  ws.on('close', () => {
    roomManager.handleDisconnect(sender);
  });

  ws.on('error', () => {
    roomManager.handleDisconnect(sender);
  });
});

const cleanupTimer = setInterval(() => {
  roomManager.cleanupExpiredRooms();
}, GAME_CONFIG.server.cleanupIntervalMs);
cleanupTimer.unref();

server.listen(port, '0.0.0.0', () => {
  const lanIps = getLanAddresses();
  console.log(`PhonePadel relay server listening on http://localhost:${port} (ws: /ws)`);
  if (publicUrlEnv) {
    console.log(`Public URL configured: ${publicUrlEnv}`);
  } else if (lanIps.length > 0) {
    console.log(`LAN URLs: ${lanIps.map((ip) => `http://${ip}:${port}`).join(', ')}`);
  }
  if (!fs.existsSync(distDir)) {
    console.log('Note: dist/ not built yet — use Vite dev server for frontend during development.');
  }
});
