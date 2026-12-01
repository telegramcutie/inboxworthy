// Step-by-step booking (2026-12-01). Every [data-book] link opens it; without JavaScript the link
// still opens an email. Steps: email, name, store domain (prefilled from the check), phone (optional).
// Sends to https://api.inboxworthy.email/book, which emails the booking to the owner.
const API = 'https://api.inboxworthy.email/book';
const FALLBACK = 'fix@inboxworthy.email';

const STEPS = [
  { key: 'email', label: 'Where should we send your start date?', hint: 'Your work email, so we can reply with a start date.', type: 'email', auto: 'email', ph: 'you@yourstore.com',
    check: v => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v) || 'That email looks incomplete. Check for a typo.' },
  { key: 'name', label: "What's your name?", hint: 'So we know who we are writing to.', type: 'text', auto: 'name', ph: 'First and last name',
    check: v => v.length > 1 || 'Add your name, a first name is fine.' },
  { key: 'domain', label: 'Which store is it for?', hint: 'The domain your store emails come from.', type: 'text', auto: 'url', ph: 'yourstore.com', mode: 'url',
    check: v => /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(clean(v)) || 'Type a domain like yourstore.com.' },
  { key: 'phone', label: 'A phone number, if you prefer a call', hint: 'Optional. We only call if you ask us to.', type: 'tel', auto: 'tel', ph: '+1 555 010 0199', optional: true,
    check: () => true },
];
const clean = v => String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');

const dlg = document.createElement('dialog');
dlg.className = 'bk';
dlg.setAttribute('aria-labelledby', 'bk-title');
dlg.innerHTML = `
  <form class="bk__form" novalidate>
    <div class="bk__top"><p class="bk__kick" id="bk-title">Book the Inbox Fix</p><span class="bk__count" aria-live="polite"></span>
      <button class="bk__x" type="button" aria-label="Close" data-bk-close><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2 2 12" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/></svg></button></div>
    <div class="bk__bar" aria-hidden="true"><i></i></div>
    <div class="bk__step">
      <label class="bk__label" for="bk-input"></label>
      <p class="bk__hint" id="bk-hint"></p>
      <input class="bk__input" id="bk-input" aria-describedby="bk-hint bk-err">
      <p class="bk__err" id="bk-err" role="alert"></p>
      <input class="bk__hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
    </div>
    <div class="bk__done" hidden>
      <p class="bk__label">You're booked in</p>
      <p class="bk__p">We'll email <b data-bk-to></b> with a start date and the next steps. Nothing is charged until you agree to a start date.</p>
      <button class="btn btn--primary" type="button" data-bk-close>Close</button>
    </div>
    <div class="bk__nav">
      <button class="bk__back" type="button">Back</button>
      <span class="bk__grow"></span>
      <button class="bk__skip" type="button">Skip</button>
      <button class="btn btn--primary bk__next" type="submit">Next</button>
    </div>
    <p class="bk__alt">Prefer email? Write to <a href="mailto:${FALLBACK}?subject=Inbox%20Fix">${FALLBACK}</a></p>
  </form>`;
document.body.append(dlg);

const $ = s => dlg.querySelector(s);
const form = $('.bk__form'), input = $('#bk-input'), err = $('#bk-err');
let i = 0, data = {}, opened = 0, sending = false;

function prefillDomain() {
  const fromField = document.getElementById('check-domain')?.value;
  const fromUrl = new URLSearchParams(location.search).get('d');
  return clean(fromField || fromUrl || '');
}
function findings() {
  const t = document.querySelector('[data-rep-title]')?.textContent || '';
  const s = document.querySelector('[data-rep-sum]')?.textContent || '';
  return /report for/i.test(t) ? `${t.trim()}: ${s.trim()}` : '';
}
function show() {
  const st = STEPS[i];
  $('.bk__step').hidden = false; $('.bk__done').hidden = true; $('.bk__nav').hidden = false;
  $('.bk__label').textContent = st.label;
  $('#bk-hint').textContent = st.hint;
  Object.assign(input, { type: st.type, autocomplete: st.auto, placeholder: st.ph, value: data[st.key] || '' });
  input.inputMode = st.mode || '';
  input.required = !st.optional;
  err.textContent = ''; input.removeAttribute('aria-invalid');
  $('.bk__count').textContent = `${i + 1} of ${STEPS.length}`;
  $('.bk__bar i').style.transform = `scaleX(${(i + 1) / STEPS.length})`;
  $('.bk__back').hidden = i === 0;
  $('.bk__skip').hidden = !st.optional;
  $('.bk__next').textContent = i === STEPS.length - 1 ? 'Book the Inbox Fix' : 'Next';
  requestAnimationFrame(() => input.focus());
}
function open(e) {
  e.preventDefault();
  if (!dlg.open) {
    data = { domain: prefillDomain() }; i = 0; opened = Date.now();
    show(); dlg.showModal();
  }
}
async function submit() {
  if (sending) return; sending = true;
  const btn = $('.bk__next'); btn.disabled = true; btn.textContent = 'Sending…';
  try {
    const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...data, domain: clean(data.domain), findings: findings(), website: $('.bk__hp').value, ms: Date.now() - opened }) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok || !out.ok) throw new Error(out.error || res.status);
    $('[data-bk-to]').textContent = data.email;
    $('.bk__step').hidden = true; $('.bk__nav').hidden = true; $('.bk__done').hidden = false;
    $('.bk__count').textContent = ''; $('.bk__bar i').style.transform = 'scaleX(1)';
    $('.bk__done .btn').focus();
  } catch {
    err.innerHTML = `That didn't go through. Please email <a href="mailto:${FALLBACK}?subject=Inbox%20Fix%20for%20${encodeURIComponent(clean(data.domain))}">${FALLBACK}</a> and we'll take it from there.`;
  } finally { sending = false; btn.disabled = false; if (!$('.bk__done').hidden) return; btn.textContent = 'Book the Inbox Fix'; }
}

form.addEventListener('submit', e => {
  e.preventDefault();
  const st = STEPS[i], v = input.value.trim();
  const ok = st.optional && !v ? true : st.check(v);
  if (ok !== true) { err.textContent = ok; input.setAttribute('aria-invalid', 'true'); input.focus(); return; }
  data[st.key] = st.key === 'domain' ? clean(v) : v;
  if (i < STEPS.length - 1) { i++; show(); } else submit();
});
$('.bk__back').addEventListener('click', () => { data[STEPS[i].key] = input.value.trim(); i = Math.max(0, i - 1); show(); });
$('.bk__skip').addEventListener('click', () => { data[STEPS[i].key] = ''; input.value = ''; form.requestSubmit(); });
dlg.addEventListener('click', e => { if (e.target.closest('[data-bk-close]') || e.target === dlg) dlg.close(); });
document.addEventListener('click', e => { const a = e.target.closest('[data-book]'); if (a) open(e); }, true);
