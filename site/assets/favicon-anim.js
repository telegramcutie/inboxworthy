// Animated tab icon (plays once on load).
// Replays the logo's own story in the favicon: three dots pop in, the fourth arrives as a dot
// and lands as the square, then the tab rests on favicon.svg. Chrome, Edge and Firefox redraw
// the icon per frame; Safari keeps the still icon. Skipped under reduced motion.
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // A temporary icon link, added last so browsers use it while it exists; the page's own
  // icon tags (favicon.ico, favicon.svg, PNGs) are never changed, so crawlers always see them.
  const link = document.createElement('link');
  link.rel = 'icon'; link.type = 'image/png';
  const S = 64, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  if (!g) return;
  // same geometry as favicon.svg: white tile, red mark scaled to 74% around the centre
  const u = S / 24, m = 0.74, k = u * m, off = 12 * u * (1 - m), R = 4.5 * k;
  const ink = '#d92b21';
  const clamp = t => Math.max(0, Math.min(1, t));
  const backOut = t => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; };
  const expoOut = t => (t >= 1 ? 1 : 1 - 2 ** (-10 * t));
  const lerp = (a, b, t) => a + (b - a) * t;

  function dot(cx, cy, s) {
    if (s <= 0) return;
    g.beginPath(); g.arc(off + cx * k, off + cy * k, R * s, 0, Math.PI * 2); g.fill();
  }
  function rrect(cx, cy, w, h, r) {
    const x = cx - w / 2, y = cy - h / 2;
    g.beginPath(); g.roundRect(x, y, w, h, r); g.fill();
  }
  // the fourth piece: keyframes taken from the site's lm-land animation (live.css)
  function lander(t) {
    if (t <= 0) return;
    const cx = off + 17.5 * k, cy = off + 17.5 * k, size = 9 * k;
    let x = 0, sx = 1, sy = 1, rad = 0.5, a = 1;
    if (t < 0.55) { const p = expoOut(t / 0.55); x = lerp(3.2, -0.14, p) * size; sx = lerp(1.2, 0.94, p); sy = lerp(0.86, 1.06, p); a = clamp(t / 0.12); }
    else if (t < 0.72) { const p = (t - 0.55) / 0.17; x = lerp(-0.14, 0, p) * size; sx = lerp(0.94, 1, p); sy = lerp(1.06, 1, p); }
    else if (t < 0.86) { const p = (t - 0.72) / 0.14; sx = sy = lerp(1, 1.1, p); rad = lerp(0.5, 0.33, p); }
    else { const p = (t - 0.86) / 0.14; sx = sy = lerp(1.1, 1, p); rad = lerp(0.33, 0.167, p); }
    g.globalAlpha = a;
    const w = size * sx, h = size * sy;
    rrect(cx + x, cy, w, h, Math.min(w, h) * rad);
    g.globalAlpha = 1;
  }
  function frame(ms) {
    g.clearRect(0, 0, S, S);
    g.fillStyle = '#fff';
    g.beginPath(); g.roundRect(0, 0, S, S, 4 * u); g.fill();
    // the lander slides in from outside the tile: keep it inside the tile's edge
    g.save(); g.beginPath(); g.roundRect(0, 0, S, S, 4 * u); g.clip();
    g.fillStyle = ink;
    const pop = d => backOut(clamp((ms - d) / 460));
    dot(6.5, 6.5, pop(0));
    dot(17.5, 6.5, pop(120));
    dot(6.5, 17.5, pop(240));
    lander((ms - 420) / 1000);
    g.restore();
    link.href = cv.toDataURL('image/png');
    if (!link.isConnected) document.head.append(link);
  }
  const END = 1450, STEP = 50;
  let start = 0, last = -STEP;
  function tick(now) {
    const ms = now - start;
    if (ms >= END) { link.remove(); return; }
    if (ms - last >= STEP) { last = ms; frame(ms); }
    requestAnimationFrame(tick);
  }
  // start once the page is visible, so the motion is actually seen
  const go = () => requestAnimationFrame(now => { start = now; tick(now); });
  if (document.visibilityState === 'visible') setTimeout(go, 250);
  else document.addEventListener('visibilitychange', function v() {
    if (document.visibilityState === 'visible') { document.removeEventListener('visibilitychange', v); setTimeout(go, 250); }
  });
})();
