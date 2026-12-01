// live.js: the page's own motion (2026-11-28). No dependencies, no WebGL (it runs where WebGL is off too).
// One story everywhere: three dots, and a fourth that lands and becomes the square, like an email reaching the inbox.
// - the logo mark plays on load and on hover; a big one plays in the close
// - the hero: a dot floor in perspective that follows the pointer, ripples on click and reacts to the domain check
// - "junk" in the h1 won't sit still; the domain field types example domains until you click it
// - the report scans while it checks, stamps each answer, and the Book button calls when there's something to fix
// - the order emails: drag between Shopify's default and the fixed one
// - why now: new mail keeps arriving on Sam's phone, the order email never does, and Sam writes to ask; the mark's square never lands
// - the steps play as they scroll in; the price counts up
// Under prefers-reduced-motion: no loops, canvases draw one still frame, everything is readable.

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const RED = '217,43,33';
document.documentElement.classList.add('js-live');

// once each element scrolls into view (or every time, with again)
function onView(els, fn, { threshold = 0.35, again = false } = {}) {
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    fn(e.target);
    if (!again) io.unobserve(e.target);
  }), { threshold });
  els.forEach(el => el && io.observe(el));
}
const replay = (el, cls = 'is-play') => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };

// ---------- scroll progress ----------
const bar = document.createElement('div');
bar.className = 'progress'; bar.setAttribute('aria-hidden', 'true');
document.body.prepend(bar);
const prog = () => bar.style.setProperty('--p', (scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight)).toFixed(4));
addEventListener('scroll', prog, { passive: true }); prog();

// ---------- the logo mark ----------
if (!reduced) {
  setTimeout(() => $$('.nav .lm').forEach(m => replay(m)), 250);
  $$('.nav__logo').forEach(a => a.addEventListener('mouseenter', () => { const m = $('.lm', a); if (m) replay(m); }));
  onView($$('.close__mark, .who__mark'), m => replay(m), { threshold: 0.6, again: true });
  $$('.who__mark').forEach(m => m.addEventListener('mouseenter', () => replay(m)));
}

// ---------- the hero dot floor ----------
function dotFloor(canvas) {
  const hero = canvas.parentElement, ctx = canvas.getContext('2d');
  let W = 0, H = 0, F = 1, HOR = 0, CAMH = 1.15, XMAX = 1, cols = 0, rows = 0;
  const Z0 = 1, Z1 = 5.2;
  const mouse = { x: -1e4, y: -1e4 };
  const ripples = [], marks = [];
  let running = false, visible = true, last = 0, nextMark = 0;

  function size() {
    const r = hero.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    F = W * 0.5; HOR = H * 0.36;
    XMAX = (W / 2) * Z1 / F * 1.05;
    const small = W < 700;
    cols = small ? 44 : 84; rows = small ? 18 : 26;
    if (reduced) draw(0);
  }
  const proj = (x, z, y) => [W / 2 + x * F / z, HOR + (CAMH - y) * F * 0.55 / z];
  const unproj = (sx, sy) => { const z = Math.min(Z1, Math.max(Z0, CAMH * F * 0.55 / Math.max(1, sy - HOR))); return [(sx - W / 2) * z / F, z]; };

  function pulse(kind, sx, sy) {
    const t = performance.now() / 1000;
    if (kind === 'scan') return ripples.push({ x: 0, z: Z0 - 0.4, t, amp: 0.16, red: 0, speed: 2.2 });
    const [x, z] = unproj(sx ?? W * 0.72, sy ?? H * 0.8);
    ripples.push({ x, z, t, amp: kind === 'bad' ? 0.3 : 0.2, red: kind === 'bad' ? 1 : 0, speed: 1.8 });
    if (ripples.length > 6) ripples.shift();
    if (reduced) draw(t);
  }

  function draw(t) {
    ctx.clearRect(0, 0, W, H);
    for (let i = ripples.length - 1; i >= 0; i--) if (t - ripples[i].t > 4) ripples.splice(i, 1);
    for (let j = 0; j < rows; j++) {
      const z = Z0 + (Z1 - Z0) * (j / (rows - 1)) ** 1.35;
      const s = 1 / z;                       // 1 near, ~0.2 far
      for (let i = 0; i < cols; i++) {
        const x = -XMAX + (2 * XMAX) * (i / (cols - 1));
        let y = 0.05 * Math.sin(x * 2.6 + t * 0.9) * Math.cos(z * 1.4 - t * 0.55);
        let red = 0;
        for (const r of ripples) {
          const age = t - r.t, d = Math.hypot(x - r.x, z - r.z), band = d - age * r.speed;
          const k = Math.exp(-(band * band) / 0.06) * Math.exp(-age * 0.7);
          y += r.amp * k; red = Math.max(red, r.red * k * 1.4);
        }
        const [px0, py0] = proj(x, z, 0);
        if (px0 < -10 || px0 > W + 10 || py0 > H + 10) continue;
        const m = Math.max(0, 1 - Math.hypot(px0 - mouse.x, py0 - mouse.y) / (190 * Math.max(s, 0.45)));
        y += m * m * 0.22;
        red = Math.min(1, Math.max(red, m * 1.2));
        const [px, py] = proj(x, z, y);
        const rad = (0.7 + 2.5 * s) * (1 + red * 1.1);
        const a = (0.14 + 0.5 * s) * (1 - (j / rows) * 0.3);
        ctx.fillStyle = red > 0.04 ? `rgba(${RED},${Math.min(1, a + red * 0.65)})` : `rgba(10,10,10,${a})`;
        ctx.beginPath(); ctx.arc(px, py, rad, 0, 6.2832); ctx.fill();
      }
    }
    // landings: a dot turns into the square, with a ring
    for (let k = marks.length - 1; k >= 0; k--) {
      const mk = marks[k], age = t - mk.t;
      if (age > 2.6) { marks.splice(k, 1); continue; }
      const [px, py] = proj(mk.x, mk.z, 0.02);
      const s = 1 / mk.z, e = Math.min(1, age / 0.45), out = age > 1.9 ? 1 - (age - 1.9) / 0.7 : 1;
      const half = Math.max(0, (2.2 + 4.2 * s) * (0.4 + 0.6 * (1 - (1 - e) ** 3)) * out);
      ctx.fillStyle = `rgba(${RED},${0.95 * out})`;
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(px - half, py - half, half * 2, half * 2, half * 0.35) : ctx.rect(px - half, py - half, half * 2, half * 2); ctx.fill();
      ctx.strokeStyle = `rgba(${RED},${0.5 * (1 - Math.min(1, age / 1.4))})`; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(px, py, 6 + age * 60 * s * 1.6, (6 + age * 60 * s * 1.6) * 0.42, 0, 0, 6.2832); ctx.stroke();
    }
  }

  function frame(ms) {
    if (!running) return;
    const t = ms / 1000;
    if (t > nextMark) {
      const z = Z0 + 0.3 + Math.random() * 2.2, [x0] = unproj(W * (0.35 + Math.random() * 0.6), 0);
      marks.push({ x: x0 * (z / Z1) * 1.4, z, t }); nextMark = t + 1.6 + Math.random() * 1.6;
    }
    draw(t); last = t;
    requestAnimationFrame(frame);
  }
  const start = () => { if (!running && visible && !document.hidden && !reduced) { running = true; requestAnimationFrame(frame); } };
  const stop = () => { running = false; };

  size(); addEventListener('resize', size);
  new ResizeObserver(size).observe(hero);
  hero.addEventListener('pointermove', e => { const r = canvas.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; });
  hero.addEventListener('pointerleave', () => { mouse.x = mouse.y = -1e4; });
  hero.addEventListener('pointerdown', e => { if (e.target.closest('input, button, a, summary, .rep')) return; const r = canvas.getBoundingClientRect(); pulse('good', e.clientX - r.left, e.clientY - r.top); });
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible ? start() : stop(); }).observe(hero);
  document.addEventListener('visibilitychange', () => document.hidden ? stop() : start());
  if (reduced) draw(0); else start();
  return { pulse, at(el) { const a = el.getBoundingClientRect(), b = canvas.getBoundingClientRect(); return [a.left - b.left + a.width / 2, Math.min(H - 20, a.bottom - b.top)]; } };
}
const hero = $('.hero');
// 3D (hero3d.js, loaded only when WebGL works and motion is welcome); the 2D floor otherwise, or if 3D fails. ?flat forces 2D.
let field = null;
const flat = () => { const c = document.createElement('canvas'); c.className = 'dotfloor'; c.setAttribute('aria-hidden', 'true'); hero.prepend(c); field = dotFloor(c); };
const hasGL = (() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } })();
if (hero) {
  if (hasGL && !reduced && !/[?&]flat\b/.test(location.search)) {
    const c = document.createElement('canvas'); c.className = 'hero3d'; c.setAttribute('aria-hidden', 'true'); hero.prepend(c);
    import('./hero3d.js').then(m => { field = m.hero3d(hero, c); }).catch(err => { console.warn('hero3d:', err); c.remove(); flat(); });
  } else flat();
}

// ---------- "junk" ----------
function wrapJunk() {
  const h1 = $('h1'); if (!h1 || $('.junk', h1)) return;
  const walker = document.createTreeWalker(h1, NodeFilter.SHOW_TEXT);
  for (let n; (n = walker.nextNode());) {
    const at = n.data.indexOf('junk'); if (at < 0) continue;
    const word = n.splitText(at); word.splitText(4);
    const span = document.createElement('span'); span.className = 'junk';
    [...'junk'].forEach((ch, i) => { const s = document.createElement('span'); s.textContent = ch; s.style.cssText = `--i:${i};--r:${[-7, 5, -4, 9][i]};--d:${[3, -2, 4, 2][i]}`; span.append(s); });
    span.setAttribute('aria-label', 'junk'); word.replaceWith(span); return;
  }
}
// the hero entrance puts the h1 back as it found it when it ends, so wrap again whenever that happens
setTimeout(wrapJunk, reduced ? 0 : 1500);
if ($('h1')) new MutationObserver(() => { if (!$('h1 .junk')) setTimeout(wrapJunk, 30); }).observe($('h1'), { childList: true, subtree: true });

// ---------- the domain field types examples until it's used ----------
const input = $('#check-domain');
if (input && !reduced) {
  const words = ['yourstore.com', 'yourbrand.co.uk', 'shop.yourbrand.com', 'yourstore.com'];
  let w = 0, c = 0, dir = 1, stopped = false;
  const tick = () => {
    if (stopped) return;
    if (input.value || document.activeElement === input) { input.placeholder = 'yourstore.com'; return setTimeout(tick, 1200); }
    const word = words[w % words.length]; c += dir;
    input.placeholder = word.slice(0, c) + (c < word.length || dir < 0 ? '|' : '');
    if (dir > 0 && c >= word.length) { dir = -1; return setTimeout(tick, 1800); }
    if (dir < 0 && c <= 0) { dir = 1; w++; return setTimeout(tick, 350); }
    setTimeout(tick, dir > 0 ? 75 : 30);
  };
  input.addEventListener('focus', () => { input.placeholder = 'yourstore.com'; });
  setTimeout(tick, 1400);
}

// ---------- the report reacts ----------
const rep = $('#report');
if (rep) {
  const book = $('[data-track="report"]', rep);
  new MutationObserver(ms => {
    for (const m of ms) {
      const el = m.target;
      if (m.attributeName === 'class' && el.classList.contains('rep__s') && !el.classList.contains('pop') && !/--(wait|busy|later)/.test(el.className)) el.classList.add('pop');
      if (m.attributeName === 'data-state' && el === rep) {
        const st = rep.dataset.state;
        if (st === 'busy') { field?.pulse('scan'); book?.classList.remove('is-calling'); }
        if (st === 'done') setTimeout(() => {
          const bad = book?.classList.contains('btn--primary');
          book?.classList.toggle('is-calling', !!bad && !reduced);
          if (field) { const [x, y] = field.at(rep); field.pulse(bad ? 'bad' : 'good', x, y); }
        }, 60);
      }
    }
  }).observe(rep, { attributes: true, attributeFilter: ['class', 'data-state'], subtree: true });
}

// ---------- tilt with glare, magnetic buttons ----------
if (fine && !reduced) {
  $$('[data-tilt]').forEach(el => {
    const max = +el.dataset.tilt || 6;
    el.addEventListener('pointermove', e => {
      const r = el.getBoundingClientRect(), px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
      el.classList.add('is-tilting');
      el.style.setProperty('--ry', `${(px - 0.5) * max * 2}deg`); el.style.setProperty('--rx', `${(0.5 - py) * max * 2}deg`);
      el.style.setProperty('--gx', `${px * 100}%`); el.style.setProperty('--gy', `${py * 100}%`); el.style.setProperty('--glare', '1');
    });
    el.addEventListener('pointerleave', () => { el.classList.remove('is-tilting'); ['--rx', '--ry'].forEach(p => el.style.setProperty(p, '0deg')); el.style.setProperty('--glare', '0'); });
  });
  $$('.btn--primary').forEach(b => {
    b.dataset.magnet = '';
    b.addEventListener('pointermove', e => { const r = b.getBoundingClientRect(); b.style.setProperty('--mx', `${(e.clientX - r.left - r.width / 2) * 0.18}px`); b.style.setProperty('--my', `${(e.clientY - r.top - r.height / 2) * 0.3}px`); });
    b.addEventListener('pointerleave', () => { b.style.setProperty('--mx', '0px'); b.style.setProperty('--my', '0px'); });
  });
}

// ---------- before / after ----------
$$('[data-compare]').forEach(box => {
  const stage = $('.compare__stage', box), range = $('.compare__range', box);
  const set = v => stage.style.setProperty('--x', `${v}%`);
  let touched = false;
  range.addEventListener('input', () => { touched = true; set(range.value); });
  $$('.mail__track span', box).forEach((s, i) => s.style.setProperty('--i', i));
  onView([box], () => {
    box.classList.add('is-live');
    if (reduced) return;
    const keys = [[0, 50], [700, 86], [1500, 14], [2300, 50]], t0 = performance.now();
    const ease = x => x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
    const step = now => {
      if (touched) return;
      const t = now - t0; let v = 50;
      for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const [a, va] = keys[i - 1], [b, vb] = keys[i]; v = va + (vb - va) * ease((t - a) / (b - a)); break; }
      set(v); range.value = Math.round(v);
      if (t < keys.at(-1)[0]) requestAnimationFrame(step);
    };
    setTimeout(() => requestAnimationFrame(step), 300);
  }, { threshold: 0.5 });
});

// ---------- why now: Sam's inbox ----------
$$('[data-why-visual]').forEach(v => onView([v], () => { v.classList.add('is-live'); $('[data-trace-mark] .lm')?.classList.add('is-live'); }, { threshold: 0.4 }));

// ---------- one red button at a time: the nav's Book button stays quiet while the domain check or another red button is on screen ----------
const navBook = $('.nav .btn--primary');
const rivals = [$('.hero .check'), ...$$('main .btn--primary')].filter(Boolean);
if (navBook && rivals.length) {
  const seen = new Set();
  const io = new IntersectionObserver(entries => {
    entries.forEach(e => e.isIntersecting ? seen.add(e.target) : seen.delete(e.target));
    navBook.classList.toggle('is-quiet', seen.size > 0);
  });
  rivals.forEach(el => io.observe(el));
}

// ---------- the steps ----------
$$('#how .card').forEach(c => {
  $$('.rep__row', c).forEach((r, i) => r.style.setProperty('--i', i));
  $$('.ui-code__ln', c).forEach((r, i) => r.style.setProperty('--i', i));
  const flips = $$('[data-from]', c).map(ch => ({ ch, to: [ch.className, ch.textContent], from: ['rep__s rep__s--fail', ch.dataset.from] }));
  if (!reduced) flips.forEach(f => { f.ch.className = f.from[0]; f.ch.textContent = f.from[1]; });
  onView([c], () => {
    c.classList.add('is-live');
    if (reduced) return;
    flips.forEach((f, i) => setTimeout(() => { f.ch.className = f.to[0]; f.ch.textContent = f.to[1]; replay(f.ch, 'pop'); }, 1100 + i * 380));
  });
});

// ---------- the price ----------
$$('[data-count]').forEach(el => {
  const to = +el.dataset.count, pre = el.dataset.prefix || '';
  onView([el], () => {
    if (reduced) return;
    const t0 = performance.now();
    const step = now => { const p = Math.min(1, (now - t0) / 1100), v = Math.round(to * (1 - (1 - p) ** 3)); el.textContent = pre + v; if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }, { threshold: 0.6 });
});
