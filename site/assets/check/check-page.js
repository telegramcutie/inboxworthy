// Wires the free domain check (dns-check.js, unit-tested in tests/) into the page.
// - ?d=yourstore.com (the cold-email link) fills the field and runs the check on arrival.
// - Each row fills in as its lookup answers; the result, the offer and the Book button sit above the rows.
// - Every [data-book] link books the Inbox Fix: one email, prefilled with the domain and what the check found.
// - Events go to Plausible or Umami only if the site loads one, and never include the domain.
import { normalizeDomain, isProviderDomain, createDohResolver, runCheck, CHIPS } from './dns-check.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const meta = (n) => (document.querySelector(`meta[name="${n}"]`) || {}).content || '';
const BOOK_TO = meta('booking-email');
// One product every booking link books the Inbox Fix
const KINDS = { fix: ['Inbox Fix', BOOK_TO, "I'd like to book the Inbox Fix"] };
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function track(name, props = {}) {
  try {
    if (typeof window.plausible === 'function') window.plausible(name, { props });
    else if (window.umami && typeof window.umami.track === 'function') window.umami.track(name, props);
  } catch { /* analytics must never break the page */ }
}

const form = $('[data-check]');
const rep = $('[data-report]');
if (form && rep) {
  const input = $('#check-domain');
  const btn = $('[data-check-btn]');
  const err = $('#check-err');
  const status = $('[data-check-status]');
  const live = $('[data-rep-live]');
  const reportBook = $('[data-book][data-track="report"]', rep);
  const el = {
    title: $('[data-rep-title]', rep), meta: $('[data-rep-meta]', rep), sum: $('[data-rep-sum]', rep),
    offer: $('[data-rep-offer]', rep), note: $('[data-rep-note]', rep), raw: $('[data-rep-raw]', rep),
  };
  const PAY_NOTE = el.note.textContent;
  const IDLE = Object.fromEntries($$('[data-row]', rep).map((li) => [li.dataset.row, li.querySelector('.rep__why').textContent]));
  let last = null;
  let runId = 0;

  const setChip = (li, state, label) => { const c = li.querySelector('.rep__s'); c.className = `rep__s rep__s--${state}`; c.textContent = label; };
  const resetRows = (state) => { for (const li of $$('[data-row]:not([data-static])', rep)) { setChip(li, state, CHIPS[state]); li.querySelector('.rep__why').textContent = IDLE[li.dataset.row]; } };
  const showRow = (r) => { const li = rep.querySelector(`[data-row="${r.id}"]`); if (!li) return; setChip(li, r.state, r.chip); li.querySelector('.rep__why').textContent = r.detail; };
  const countWord = (n) => (n === 1 ? 'it' : n === 2 ? 'both' : `all ${n}`);

  // One red button at a time: "Check my domain" until the check finds something to fix, then "Book the Inbox Fix".
  function setLead(bookLeads) {
    btn.classList.toggle('btn--primary', !bookLeads); btn.classList.toggle('btn--secondary', bookLeads);
    if (reportBook) { reportBook.classList.toggle('btn--primary', bookLeads); reportBook.classList.toggle('btn--secondary', !bookLeads); }
  }

  function bookingHref(kind) {
    const [name, to, ask] = KINDS[kind] || KINDS.fix;
    const d = last && last.domain;
    const lines = ['Hi,', '', `${ask}${d ? ` for ${d}` : ''}.`, ''];
    if (!d) lines.push("Our store: (your store's web address)", '');
    const found = ((last && last.rows) || []).filter((r) => r.state === 'fail' || r.state === 'weak');
    if (found.length) { lines.push('Your domain check found:'); for (const r of found) lines.push(`- ${r.title}: ${r.detail}`); lines.push(''); }
    lines.push('We send email with: (Klaviyo, Shopify Email or something else)');
    lines.push('Our DNS is managed by: (us, a developer or an agency)');
    lines.push('', 'Thanks,');
    return `mailto:${to}?subject=${encodeURIComponent(d ? `${name} for ${d}` : name)}&body=${encodeURIComponent(lines.join('\r\n'))}`;
  }
  const refreshBooking = () => { for (const a of $$('[data-book]')) a.href = bookingHref(a.dataset.book); };

  function showError(msg) {
    err.textContent = msg; err.hidden = !msg;
    if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
  }

  function setStatus(text, withLink) {
    status.textContent = text;
    if (withLink) { const a = document.createElement('a'); a.className = 'link'; a.href = '#report'; a.textContent = 'See the report'; status.append(' ', a); }
  }

  function rawText(rows) {
    const recs = rows.filter((r) => r.record && (r.id === 'spf' || r.id === 'dmarc'));
    return recs.length ? recs.map((r) => `${r.id === 'spf' ? 'SPF' : 'DMARC'}: ${r.record}`).join('\n\n') : 'No SPF or DMARC record was found.';
  }

  function paint(domain, out) {
    rep.dataset.state = 'done';
    el.meta.textContent = 'Checked just now';
    el.note.textContent = PAY_NOTE;
    if (!out) {
      resetRows('unknown');
      el.sum.textContent = "The check didn't finish";
      el.offer.textContent = 'Run it again in a minute.';
      setLead(false); setStatus("The check didn't finish. Run it again in a minute.");
      return { result: 'error', said: "The check didn't finish." };
    }
    if (out.notFound) {
      resetRows('wait');
      el.meta.textContent = 'Not found';
      el.sum.textContent = `We couldn't find ${domain}`;
      el.offer.textContent = 'Check the spelling, or type the domain your emails come from.';
      setLead(false); setStatus(`We couldn't find ${domain}.`);
      return { result: 'not-found', said: `We couldn't find ${domain}.` };
    }
    const { problems, unknown } = out.summary;
    if (problems) {
      el.sum.textContent = `${problems} ${problems === 1 ? 'thing' : 'things'} to fix`;
      el.offer.textContent = `Fix ${countWord(problems)} in 10 days, for $990`;
      setLead(true); setStatus(`${domain}: ${problems} ${problems === 1 ? 'thing' : 'things'} to fix.`, true);
      return { result: 'problems', said: `Report ready for ${domain}: ${problems} ${problems === 1 ? 'thing' : 'things'} to fix.` };
    }
    if (unknown) {
      el.sum.textContent = "Some lookups didn't answer";
      el.offer.textContent = 'Run the check again in a minute.';
      el.note.textContent = 'We only report what the lookups answer, so a silent one never counts as a problem.';
      setLead(false); setStatus(`Some lookups for ${domain} didn't answer.`, true);
      return { result: 'incomplete', said: `Some lookups for ${domain} didn't answer.` };
    }
    el.sum.textContent = 'Nothing to fix in your public records';
    el.offer.textContent = 'Your records pass. Your emails can still land in junk.';
    el.note.textContent = 'DKIM, where your emails land and how they look only show in real emails. The Inbox Fix checks them on day 1.';
    setLead(false); setStatus(`${domain}: nothing to fix in the public records.`, true);
    return { result: 'clean', said: `Report ready for ${domain}: nothing to fix in the public records.` };
  }

  async function check(raw, source) {
    const domain = normalizeDomain(raw);
    if (!domain) { showError('Type a domain like yourstore.com.'); input.focus(); return; }
    if (isProviderDomain(domain)) { showError("That's an email provider's domain. Type your store's own domain, like yourstore.com."); input.focus(); return; }
    showError('');
    input.value = domain;
    const id = ++runId;
    rep.dataset.state = 'busy'; rep.setAttribute('aria-busy', 'true'); btn.disabled = true;
    el.title.textContent = `Report for ${domain}`; el.meta.textContent = 'Checking'; el.sum.textContent = `Checking ${domain}`;
    setStatus('');
    resetRows('busy');
    const t0 = performance.now();
    let out = null;
    try { out = await runCheck(domain, createDohResolver(), (r) => { if (id === runId) showRow(r); }); } catch { out = null; }
    if (id !== runId) return;
    btn.disabled = false; rep.removeAttribute('aria-busy');
    const { result, said } = paint(domain, out);
    last = out && !out.notFound ? out : null;
    el.raw.textContent = last ? rawText(last.rows) : 'Check a domain to see its SPF and DMARC records here.';
    refreshBooking();
    live.textContent = said;
    try { history.replaceState(null, '', `?d=${encodeURIComponent(domain)}${location.hash}`); } catch { /* file:// or a sandbox */ }
    track('Check run', { source, result, problems: out && out.summary ? out.summary.problems : 0, ms: Math.round(performance.now() - t0) });
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); check(input.value, 'form'); });
  input.addEventListener('input', () => { if (!err.hidden) showError(''); });

  for (const a of $$('[data-to-check]')) a.addEventListener('click', (e) => {
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    input.focus({ preventScroll: true });
  });

  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-book], [data-question]');
    if (!a) return;
    track(a.hasAttribute('data-book') ? 'Book clicked' : 'Question clicked', { where: a.dataset.track || 'other', checked: Boolean(last), problems: last ? last.summary.problems : 0 });
  });

  refreshBooking();
  const params = new URLSearchParams(location.search);
  const fromLink = params.get('d') || params.get('domain');
  if (fromLink) { input.value = fromLink; check(fromLink, 'link'); }
}
