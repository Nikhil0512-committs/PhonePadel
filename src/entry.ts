const params = new URLSearchParams(location.search);
if (location.pathname.startsWith('/play') || params.has('join') || params.has('doubles')) {
  document.body.style.backgroundColor = '#071b22';
  document.title = 'PhonePadel';
  void import('./screen/main.js');
} else {
  void import('./landing/home.js');
}
