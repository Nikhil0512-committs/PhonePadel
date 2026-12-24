import { isIP } from 'node:net';
import { RateLimit } from './limits.js';

const ttl=3600;
const turnixRelay=/^(?:turn:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.turnix\.io:3478|turns:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.turnix\.io:443)\?transport=(?:udp|tcp)$/;
const cloudflareRelay=/^(?:turn:turn\.cloudflare\.com:(?:3478|443|80)\?transport=(?:udp|tcp)|turns:turn\.cloudflare\.com:(?:443|5349)\?transport=tcp)$/;

// Provider selection is server-only. Never switch providers on a failed request.
function settings() {
  if(process.env.PHONEPADEL_TURN_ENABLED!=='true') return;
  const provider=process.env.PHONEPADEL_TURN_PROVIDER ?? 'cloudflare';
  if(provider==='turnix') {
    const secret=process.env.TURNIX_API_KEY?.trim();
    if(!secret || /\s/.test(secret)) return;
    return {provider,secret,allowed:turnixRelay,endpoint:'https://turnix.io/api/v1/credentials/ice'};
  }
  const {TURN_KEY_ID,TURN_KEY_API_TOKEN}=process.env;
  if(provider!=='cloudflare' || !TURN_KEY_ID || !TURN_KEY_API_TOKEN ||
     !/^[a-f0-9]{32}$/i.test(TURN_KEY_ID)) return;
  return {provider,secret:TURN_KEY_API_TOKEN,allowed:cloudflareRelay,
    endpoint:'https://rtc.live.cloudflare.com/v1/turn/keys/'+TURN_KEY_ID+'/credentials/generate-ice-servers'};
}
export const turnEnabled=()=>!!settings();

export class TurnIssuer {
  // Limit credential requests, not bytes. These limits are not a billing cap.
  private byPlayer=new RateLimit(3,1/600);
  private total=new RateLimit(20,1/10);
  private retryAfter=0;

  async issue(player:string, clientIp?:string) {
    const key=settings();
    if(!key || Date.now()<this.retryAfter || !this.byPlayer.take(player) || !this.total.take('all')) return;
    try {
      const headers:Record<string,string>={Authorization:'Bearer '+key.secret,'Content-Type':'application/json'};
      if(key.provider==='turnix' && process.env.TURNIX_GEO_ROUTING==='true' &&
         clientIp && isIP(clientIp) && !clientIp.includes('%')) {
        headers['X-TURN-CLIENT-IP']=clientIp;
      }
      const res=await fetch(key.endpoint,{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(2200),
        headers,
        body:JSON.stringify({ttl})
      });
      if(!res.ok) throw Error();
      const {iceServers,expiresAt}=await res.json() as {iceServers:unknown[];expiresAt?:string};
      if(!Array.isArray(iceServers)) throw Error();
      // The client caches for half an hour. Reject short or expired grants.
      if(key.provider==='turnix' && expiresAt!==undefined &&
         !(Date.parse(expiresAt)>Date.now()+1800_000)) throw Error();
      for(const item of iceServers) {
        if(!item || typeof item!=='object') continue;
        const {urls,username,credential}=item as Record<string,unknown>;
        if(!Array.isArray(urls) || typeof username!=='string' || !username ||
           typeof credential!=='string' || !credential) continue;
        if(username===key.secret || credential===key.secret) continue;
        const safe=urls.filter((url):url is string=>typeof url==='string' && key.allowed.test(url));
        if(safe.length) return {iceServers:[{urls:safe,username,credential}],ttl};
      }
    } catch { /* Never log upstream secrets or relay credentials. */ }
    this.retryAfter=Date.now()+30000;
  }
}
