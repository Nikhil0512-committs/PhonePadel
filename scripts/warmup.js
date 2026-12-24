// Also runs inside the service worker's self-contained navigation fallback.
(() => {
  const panel=document.getElementById('pp-warm');
  const message=panel.querySelector('p'), button=panel.querySelector('button');
  const fallback=!document.getElementById('app');
  let tries=0, timer, busy=false, done=false;
  const key='phonepadel.startup.reload';
  function stop() {
    done=true;
    clearTimeout(timer);
    window.removeEventListener('online',retry);
    window.removeEventListener('pp-start-error',retry);
    window.removeEventListener('pp-accounts',stop);
  }
  window.addEventListener('pp-ready',()=>{
    stop();
    panel.remove();
    try {sessionStorage.removeItem(key);} catch {}
  },{once:true});
  // Once the game has loaded the account screen owns its retry cycle.
  window.addEventListener('pp-accounts',stop);
  window.addEventListener('pp-start-error',retry);
  window.addEventListener('online',retry);
  button.onclick=()=>{tries=0;retry(true);};
  async function retry(manual=false) {
    if(busy || done) return;
    clearTimeout(timer);
    button.hidden=false;
    button.disabled=true;
    busy=true;
    message.textContent='Reconnecting to your court…';
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),10000);
    try {
      const result=await fetch('/healthz',{signal:controller.signal,cache:'no-store',redirect:'error'});
      if(!result.ok || (await result.json()).ready!==true || done) return;
      // Never replace a running match. Bound reloads if a broken deployment
      // returns a healthy process but the page itself still cannot start.
      let recent=0;
      try {
        const saved=JSON.parse(sessionStorage.getItem(key) || 'null');
        if(saved && Date.now()-saved.at<120000) recent=saved.count;
        sessionStorage.setItem(key,JSON.stringify({at:Date.now(),count:manual===true?1:recent+1}));
      } catch { if(!fallback) recent=3; }
      if(recent>=3 && manual!==true) { tries=9; return; }
      stop();
      location.reload();
    } catch { /* Offline, timeout or an edge error page. */ }
    finally {
      clearTimeout(timeout);
      busy=false;
      if(!done) {
        button.disabled=false;
        if(tries>=9) message.textContent='Still unable to connect. Check your connection and try again.';
        else {
          const seconds=Math.min(15,2**(++tries));
          message.textContent=(navigator.onLine?'The court is still waking up.':'You appear to be offline.')+
            ' Retrying in '+seconds+' seconds.';
          timer=setTimeout(retry,seconds*1000);
        }
      }
    }
  }
  timer=setTimeout(retry,fallback?1200:18000);
})();
