// Grant access to an authenticated screen and its paired controller.
export interface PhonePair {roomCode:string;playerToken:string}
// A healthy first connection never needs a credential request.
let enabled=false;
export const canTryTurn=()=>enabled;
let cached:RTCIceServer[]=[];
let refreshAt=0;
let pending:Promise<RTCIceServer[]>|undefined;
export function configureTurn(value:boolean) {
  enabled=value;
  if(!enabled) { cached=[]; refreshAt=0; }
}

async function loadRelay(pair?:PhonePair):Promise<RTCIceServer[]> {
  try {
    const response=await fetch('/api/account/turn',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(pair??{}),
      credentials:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(3000)
    });
    if(response.ok && response.status!==204) {
      const {iceServers,ttl}=await response.json();
      if((enabled || pair) && Array.isArray(iceServers) && iceServers.length && ttl===3600) {
        // Reuse a grant for at most half its lifetime, in this tab only.
        refreshAt=performance.now()+(ttl/2)*1000;
        return cached=iceServers;
      }
    }
  } catch { /* Retry direct ICE while WebSocket gameplay continues. */ }
  refreshAt=performance.now()+30000;
  return cached=[];
}

export async function addTurnOnRetry(pc:RTCPeerConnection,pair?:PhonePair) {
  if(!enabled && !pair) return false;
  const relay=performance.now()<refreshAt ? cached :
    await (pending??=loadRelay(pair).finally(()=>{pending=undefined;}));
  if((!enabled && !pair) || !relay.length || pc.signalingState==='closed') return false;
  try {
    const config=pc.getConfiguration();
    pc.setConfiguration({...config,iceServers:[...(config.iceServers??[]),...relay]});
    return true;
  } catch { return false; }
}

// A relay on either end counts, even if this browser used a host candidate.
export async function detectCandidateKind(pc:RTCPeerConnection, reflexive='P2P'):Promise<string> {
  try {
    const stats=await pc.getStats();
    let selected='', nominated='';
    stats.forEach(report=>{
      if(report.type==='transport' && report.selectedCandidatePairId) selected=report.selectedCandidatePairId;
      if(report.type==='candidate-pair' && report.nominated && report.state==='succeeded') nominated=report.id;
    });
    const pair=stats.get(selected||nominated);
    if(!pair) return 'P2P';
    const local=stats.get(pair.localCandidateId)?.candidateType;
    const remote=stats.get(pair.remoteCandidateId)?.candidateType;
    if(local==='relay'||remote==='relay') return 'TURN';
    if(local==='srflx'||remote==='srflx') return reflexive;
    if(local==='host' && remote==='host') return 'LAN';
  } catch { /* Diagnostic only. */ }
  return 'P2P';
}
