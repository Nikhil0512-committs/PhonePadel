const failed=()=>window.dispatchEvent(new Event('pp-start-error'));
const params = new URLSearchParams(location.search);
if (location.pathname.startsWith('/play') || params.has('join') || params.has('doubles')) {
  document.body.style.backgroundColor = '#071b22';
  document.title = 'PhonePadel';
  void import('./screen/main.js').catch(failed);
} else {
  void import('./landing/home.js').then(()=>window.dispatchEvent(new Event('pp-ready'))).catch(failed);
}
