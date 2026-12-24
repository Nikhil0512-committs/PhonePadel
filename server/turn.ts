import { RateLimit } from './limits.js';

// Both the server switch and the key pair are required. Never send these to a client.
function settings() {
  const {PHONEPADEL_TURN_ENABLED,TURN_KEY_ID,TURN_KEY_API_TOKEN}=process.env;
  if(PHONEPADEL_TURN_ENABLED!=='true' || !TURN_KEY_ID || !TURN_KEY_API_TOKEN ||
     !/^[a-f0-9]{32}$/i.test(TURN_KEY_ID)) return;
  return {id:TURN_KEY_ID,secret:TURN_KEY_API_TOKEN};
}
export const turnEnabled=()=>!!settings();
const ttl=3600;
const allowed=/^(?:turn:turn\.cloudflare\.com:(?:3478|443|80)\?transport=(?:udp|tcp)|turns:turn\.cloudflare\.com:(?:443|5349)\?transport=tcp)$/;

export class TurnIssuer {
  // Limit credential requests, not bytes. These limits are not a billing cap.
  private byPlayer=new RateLimit(3,1/600);
  private total=new RateLimit(20,1/10);
  private retryAfter=0;

  async issue(player:string) {
    const key=settings();
    if(!key || Date.now()<this.retryAfter || !this.byPlayer.take(player) || !this.total.take('all')) return;
    try {
      const res=await fetch('https://rtc.live.cloudflare.com/v1/turn/keys/'+key.id+'/credentials/generate-ice-servers',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(2200),
        headers:{Authorization:'Bearer '+key.secret,'Content-Type':'application/json'},
        body:JSON.stringify({ttl})
      });
      if(!res.ok) throw Error();
      const {iceServers}=await res.json() as {iceServers:unknown[]};
      for(const item of iceServers) {
        if(!item || typeof item!=='object') continue;
        const {urls,username,credential}=item as Record<string,unknown>;
        if(!Array.isArray(urls) || typeof username!=='string' || !username ||
           typeof credential!=='string' || !credential) continue;
        const safe=urls.filter((url):url is string=>typeof url==='string' && allowed.test(url));
        if(safe.length) return {iceServers:[{urls:safe,username,credential}],ttl};
      }
    } catch { /* Never log upstream secrets or relay credentials. */ }
    this.retryAfter=Date.now()+30000;
  }
}
