import type { IncomingHttpHeaders } from 'node:http';
import { isIP } from 'node:net';

export function loopback(address?:string) {
  return address==='127.0.0.1' || address==='::1' || address==='::ffff:127.0.0.1';
}

// Render terminates TLS at its public edge. Pin the public hostname to
// platform configuration, never to a forwarded host supplied by a client.
export function renderOrigin() {
  const host=process.env.RENDER_EXTERNAL_HOSTNAME;
  if(process.env.RENDER!=='true' || !host || !/^[a-z0-9-]+\.onrender\.com$/.test(host)) return undefined;
  return 'https://'+host;
}

export function renderRequest(headers:IncomingHttpHeaders) {
  const origin=renderOrigin();
  return !!origin && origin==='https://'+headers.host;
}
export function clientIp(req:{socket:{remoteAddress?:string};headers:IncomingHttpHeaders}) {
  const peer=req.socket.remoteAddress ?? '';
  const cf=req.headers['cf-connecting-ip'];
  const chain=req.headers['x-forwarded-for'];
  const forwarded=renderRequest(req.headers) && typeof chain==='string' ? chain.split(',').pop()?.trim() : undefined;
  const address=forwarded && isIP(forwarded) ? forwarded :
    loopback(peer) && typeof cf==='string' && isIP(cf) ? cf : peer;
  return address;
}

export function clientAddress(req:Parameters<typeof clientIp>[0]) {
  const address=clientIp(req);
  if(isIP(address)!==6) return address;
  // Group IPv6 privacy addresses under their /64, including compressed IPs.
  const canonical=new URL('http://['+address.split('%')[0]+']/').hostname.slice(1,-1);
  if(canonical.startsWith('::ffff:')) {
    const bytes=canonical.slice(7).split(':').map(x=>parseInt(x,16));
    return bytes.flatMap(x=>[x>>8,x&255]).join('.');
  }
  const [left='',right='']=canonical.split('::');
  const a=left ? left.split(':') : [], b=right ? right.split(':') : [];
  return [...a,...Array(8-a.length-b.length).fill('0'),...b].slice(0,4).join(':')+'::/64';
}

export class RateLimit {
  private entries=new Map<string,{tokens:number;at:number}>();
  private nextSweep=0;
  constructor(private burst:number,private perSecond:number,private maxKeys=12000) {}
  take(key:string,cost=1,now=performance.now()) {
    if(now>=this.nextSweep) {
      this.nextSweep=now+30000;
      const expired=now-Math.max(60000,this.burst/this.perSecond*1000);
      for(const [ip,b] of this.entries) if(b.at<expired) this.entries.delete(ip);
    }
    let b=this.entries.get(key);
    if(!b) {
      if(this.entries.size>=this.maxKeys) return false;
      b={tokens:this.burst,at:now};
      this.entries.set(key,b);
    }
    b.tokens=Math.min(this.burst,b.tokens+Math.max(0,now-b.at)*this.perSecond/1000);
    b.at=now;
    if(b.tokens<cost) return false;
    b.tokens-=cost;
    return true;
  }
}

export class SocketLimits {
  private attempts=new RateLimit(32,1);
  private active=new Map<string,number>();
  private total=0;
  private messages=new RateLimit(900,480);
  private rooms=new RateLimit(24,.5);
  private creates=new RateLimit(12,.15);
  private globalCreates=new RateLimit(80,2);
  accept(ip:string) {
    return this.total<512 && (this.active.get(ip)??0)<24 && this.attempts.take(ip);
  }
  track(ip:string) {
    this.active.set(ip,(this.active.get(ip)??0)+1);
    this.total++;
    const socket=new RateLimit(220,120,1);
    return {
      frame:(bytes:number)=> {
        const cost=Math.max(1,Math.ceil(bytes/2048));
        return socket.take('',cost) && this.messages.take(ip,cost);
      },
      room:(type:string)=>type==='create_room' || type==='create'
        ? this.creates.take(ip) && this.globalCreates.take('')
        : !['join','join_guest_screen'].includes(type) || this.rooms.take(ip),
      release:()=>{
        const remaining=(this.active.get(ip)??1)-1;
        if(remaining) this.active.set(ip,remaining); else this.active.delete(ip);
        this.total--;
      }
    };
  }
}
export type SocketBudget=ReturnType<SocketLimits['track']>;

