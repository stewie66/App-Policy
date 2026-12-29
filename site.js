// Counts page views for the private dashboard. Sets no cookies and stores nothing on the device.
(() => {
  if (!/^(apps\.sdmail\.net|localhost)$/.test(location.hostname) || navigator.globalPrivacyControl) return;
  const send = (data) => navigator.sendBeacon('/api/hit', JSON.stringify(data));
  const id = crypto.randomUUID();
  const touch = navigator.maxTouchPoints || 0;
  const path = location.pathname;
  send({ type: 'view', id, path, touch, ref: document.referrer, utm: new URLSearchParams(location.search).get('utm_source') || '' });

  // Time the page was actually on screen.
  let shown = document.hidden ? 0 : Date.now(), total = 0;
  const pause = () => {
    if (!shown) return;
    total += Date.now() - shown;
    shown = 0;
    send({ type: 'time', id, secs: Math.round(total / 1000) });
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else shown = Date.now(); });
  addEventListener('pagehide', pause);
  addEventListener('pageshow', (event) => { if (event.persisted && !shown) shown = Date.now(); });

  // App Store and TestFlight links. Mac downloads are counted by the server.
  document.addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href]');
    if (link && /^(apps|testflight)\.apple\.com$/.test(link.hostname)) send({ type: 'click', id: crypto.randomUUID(), path, touch, url: link.href });
  });
})();
