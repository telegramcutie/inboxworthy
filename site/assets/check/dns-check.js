// Inboxworthy's free domain check. It reads a store's public SPF, DMARC and MX records through
// DNS-over-HTTPS (Cloudflare first, Google as the fallback), from the visitor's own browser.
// Rules 
// - only a definite answer becomes a finding; a lookup that fails reads "couldn't check";
// - DKIM is never called missing: its selector can't be guessed from public DNS;
// - p=none meets Gmail's and Outlook's minimum, so it is "weak", never "fails".

const MAX_SPF_REQUESTS = 40;
const SPF_RE = /^v=spf1(\s|$)/i;
const DMARC_RE = /^v\s*=\s*DMARC1\s*(;|$)/i;

export const ROW_ORDER = ['spf', 'spf-lookups', 'dmarc', 'dmarc-rua', 'dkim', 'mx'];
export const TITLES = {
  spf: 'SPF record', 'spf-lookups': 'SPF lookups', dmarc: 'DMARC policy',
  'dmarc-rua': 'DMARC reports', dkim: 'DKIM signature', mx: 'Mail provider',
};
export const CHIPS = {
  pass: 'Pass', fail: 'Fails', weak: 'Weak', info: 'Info', na: 'None',
  later: 'In the fix', unknown: "Couldn't check", wait: 'Waiting', busy: 'Checking',
};

const PROVIDERS = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'hotmail.co.uk', 'live.com', 'live.co.uk',
  'msn.com', 'yahoo.com', 'yahoo.co.uk', 'ymail.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com',
  'proton.me', 'protonmail.com', 'gmx.com', 'gmx.de', 'mail.com', 'zoho.com', 'yandex.com',
  'btinternet.com', 'sky.com', 'virginmedia.com', 'myshopify.com',
]);
const PLATFORM_SUFFIXES = ['.myshopify.com', '.klaviyomail.com', '.shopifyemail.com'];
const MULTI_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'me.uk', 'ltd.uk', 'plc.uk', 'net.uk', 'ac.uk', 'gov.uk', 'sch.uk',
  'com.au', 'net.au', 'org.au', 'co.nz', 'org.nz', 'co.za', 'com.br', 'com.mx', 'co.jp',
  'co.in', 'com.sg', 'com.hk', 'co.kr', 'com.tr', 'com.cn',
]);
const MX_PROVIDERS = [
  [/(^|\.)(google|googlemail)\.com$/, 'Google Workspace'],
  [/(^|\.)outlook\.com$/, 'Microsoft 365'],
  [/(^|\.)zoho(mail)?\.(com|eu|in|com\.au)$/, 'Zoho Mail'],
  [/(^|\.)pphosted\.com$/, 'Proofpoint'],
  [/(^|\.)mimecast\.com$/, 'Mimecast'],
  [/(^|\.)secureserver\.net$/, 'GoDaddy'],
  [/(^|\.)messagingengine\.com$/, 'Fastmail'],
  [/(^|\.)icloud\.com$/, 'iCloud Mail'],
  [/(^|\.)protonmail\.ch$/, 'Proton Mail'],
  [/(^|\.)improvmx\.com$/, 'ImprovMX'],
  [/(^|\.)forwardemail\.net$/, 'Forward Email'],
  [/(^|\.)hostinger\.com$/, 'Hostinger'],
  [/(^|\.)(ionos|kundenserver)\.(com|de|co\.uk)$/, 'IONOS'],
  [/(^|\.)emailsrvr\.com$/, 'Rackspace'],
  [/(^|\.)yahoodns\.net$/, 'Yahoo'],
];

export function normalizeDomain(input) {
  if (typeof input !== 'string') return null;
  let s = input.trim().toLowerCase();
  if (!s) return null;
  if (s.includes('@')) s = s.slice(s.lastIndexOf('@') + 1);
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[/?#]/)[0];
  if (!s || /\s/.test(s)) return null;
  let host;
  try { host = new URL('http://' + s).hostname; } catch { return null; }
  host = host.replace(/\.$/, '');
  if (host.startsWith('www.')) host = host.slice(4);
  if (!host || host.length > 253) return null;
  const labels = host.split('.');
  if (labels.length < 2) return null;
  if (labels.some((l) => !/^(?!-)[a-z0-9-]{1,63}(?<!-)$/.test(l))) return null;
  if (!/^(xn--[a-z0-9-]+|[a-z]{2,63})$/.test(labels[labels.length - 1])) return null;
  return host;
}

export function isProviderDomain(domain) {
  return PROVIDERS.has(domain) || PLATFORM_SUFFIXES.some((s) => domain.endsWith(s));
}

// Cloudflare quotes TXT data and splits long records into "a" "b"; Google returns them joined.
export function parseTxtData(data) {
  const s = String(data ?? '');
  if (!s.startsWith('"')) return s;
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (s[i] !== '"') { i++; continue; }
    i++;
    while (i < s.length && s[i] !== '"') {
      if (s[i] === '\\' && i + 1 < s.length) {
        const dec = /^\d{3}/.exec(s.slice(i + 1, i + 4));
        if (dec) { out += String.fromCharCode(parseInt(dec[0], 10)); i += 4; continue; }
        out += s[i + 1]; i += 2; continue;
      }
      out += s[i++];
    }
    i++;
  }
  return out;
}

export function orgDomain(domain) {
  const l = domain.split('.');
  if (l.length <= 2) return domain;
  return MULTI_SUFFIXES.has(l.slice(-2).join('.')) ? l.slice(-3).join('.') : l.slice(-2).join('.');
}

const ENDPOINTS = [
  { url: (n, t) => `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(n)}&type=${t}`, headers: { accept: 'application/dns-json' } },
  { url: (n, t) => `https://dns.google/resolve?name=${encodeURIComponent(n)}&type=${t}`, headers: {} },
];

// One resolver per check: it remembers answers, so a record is fetched once.
export function createDohResolver({ fetch: f = globalThis.fetch?.bind(globalThis), timeoutMs = 4000, endpoints = ENDPOINTS } = {}) {
  const cache = new Map();
  async function ask(name, type) {
    for (const ep of endpoints) {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
      try {
        const res = await f(ep.url(name, type), { headers: ep.headers, signal: ctl ? ctl.signal : undefined });
        if (!res || !res.ok) continue;
        const j = await res.json();
        if (j.Status === 0) return { status: 'ok', answers: (j.Answer || []).map((a) => ({ type: a.type, data: a.data })) };
        if (j.Status === 3) return { status: 'nxdomain', answers: [] };
      } catch { /* this service failed: try the next one */ }
      finally { if (timer) clearTimeout(timer); }
    }
    return { status: 'error', answers: [] };
  }
  return function resolve(name, type) {
    const key = `${name.toLowerCase()}|${type}`;
    if (!cache.has(key)) cache.set(key, ask(name, type));
    return cache.get(key);
  };
}

const txtRecords = (res) => res.answers.filter((a) => a.type === 16).map((a) => parseTxtData(a.data).trim());

function describe(code, c) {
  switch (code) {
    case 'lookup-failed': return "The lookup didn't answer. Run the check again in a minute.";
    case 'spf-missing': return `No SPF record, so receivers can't tell which servers may send email for ${c.d}.`;
    case 'spf-multiple': return `${c.n} SPF records. Receivers treat that as an error, so SPF fails on every email.`;
    case 'spf-plus-all': return `It ends in ${c.term}, which lets any server on the internet pass as ${c.d}.`;
    case 'spf-neutral-all': return "It ends in ?all, which tells receivers not to judge servers you haven't listed.";
    case 'spf-ok': return 'One SPF record found.';
    case 'spf-nothing-to-count': return 'No SPF record to count.';
    case 'spf-multiple-no-count': return "Duplicate records can't be counted. Fixing the duplicate comes first.";
    case 'spf-lookups-ok': return c.atLeast ? `Uses at least ${c.n} of the 10 lookups receivers allow.`
      : `Uses ${c.n === 0 ? 'none' : c.n} of the 10 lookups receivers allow.`;
    case 'spf-too-many-lookups': return `Your SPF needs ${c.capped ? 'more than 10' : c.n} DNS lookups. Receivers stop at 10 and treat SPF as an error.`;
    case 'spf-broken-include': return `It points to ${c.target}, which has no valid SPF record, so receivers treat your SPF as an error.`;
    case 'spf-count-failed': return "A lookup inside your SPF didn't answer, so we couldn't count. Run the check again.";
    case 'dmarc-missing': return 'No DMARC record. Gmail and Outlook require one once you send them 5,000 or more emails a day.';
    case 'dmarc-multiple': return `${c.n} DMARC records. Receivers ignore them all, as if you had none.`;
    case 'dmarc-invalid': return 'The record has no valid policy, so receivers ignore it.';
    case 'dmarc-none': return `p=none meets the minimum, but receivers still deliver email that pretends to come from ${c.d}.${c.from ? ` Set on ${c.from}.` : ''}`;
    case 'dmarc-enforced': return (c.p === 'reject'
      ? `p=reject: receivers refuse email that pretends to come from ${c.d}.`
      : `p=quarantine: receivers send email that pretends to come from ${c.d} to spam.`) + (c.from ? ` Set on ${c.from}.` : '');
    case 'dmarc-nothing-to-report': return 'No valid DMARC record, so no reports.';
    case 'dmarc-no-rua': return `No reporting address, so nobody sees who sends email as ${c.d}, or whether your campaigns pass.`;
    case 'dmarc-rua-ok': return `Reports go to ${c.hosts}.`;
    case 'dkim-later': return "DKIM sits under a name your email platform picks, so a lookup can't find it. We read it from your own emails on day 1.";
    case 'mx-provider': return `${c.provider} handles email sent to ${c.d}.`;
    case 'mx-host': return `Email sent to ${c.d} goes to ${c.host}.`;
    case 'mx-none': return `No mail server listed for ${c.d}.`;
    case 'mx-null': return `${c.d} is set to accept no email.`;
    default: return '';
  }
}

function row(id, state, code, ctx = {}) {
  const r = { id, title: TITLES[id], state, chip: CHIPS[state], code, detail: describe(code, ctx) };
  if (ctx.record) r.record = ctx.record;
  if (ctx.n !== undefined) r.n = ctx.n;
  return r;
}

export function dkimRow() { return row('dkim', 'later', 'dkim-later'); }

async function countSpf(record, resolve, c) {
  const terms = record.trim().split(/\s+/).slice(1);
  const hasAll = terms.some((t) => /^[+?~-]?all$/i.test(t));
  const follow = [];
  for (const raw of terms) {
    const t = raw.replace(/^[+?~-]/, '').toLowerCase();
    const mech = t.split(/[:=/]/)[0];
    if (mech === 'include') { c.n++; follow.push(t.slice(8)); }
    else if (mech === 'redirect') { if (!hasAll) { c.n++; follow.push(t.slice(9)); } }
    else if (mech === 'a' || mech === 'mx' || mech === 'ptr' || mech === 'exists') c.n++;
  }
  await Promise.all(follow.map(async (target) => {
    if (!target || target.includes('%')) { c.macro = true; return; }
    if (c.requests >= MAX_SPF_REQUESTS) { c.capped = true; return; }
    c.requests++;
    const res = await resolve(target, 'TXT');
    if (res.status === 'error') { c.failed = true; return; }
    const spf = res.status === 'ok' ? txtRecords(res).filter((x) => SPF_RE.test(x)) : [];
    if (spf.length !== 1) { if (!c.broken) c.broken = target; return; }
    await countSpf(spf[0], resolve, c);
  }));
}

export async function checkSpf(domain, resolve) {
  const res = await resolve(domain, 'TXT');
  if (res.status === 'error') return { record: row('spf', 'unknown', 'lookup-failed'), lookups: row('spf-lookups', 'unknown', 'lookup-failed') };
  const spf = res.status === 'ok' ? txtRecords(res).filter((t) => SPF_RE.test(t)) : [];
  if (spf.length === 0) return { record: row('spf', 'fail', 'spf-missing', { d: domain }), lookups: row('spf-lookups', 'na', 'spf-nothing-to-count') };
  if (spf.length > 1) return { record: row('spf', 'fail', 'spf-multiple', { n: spf.length, record: spf.join('\n') }), lookups: row('spf-lookups', 'na', 'spf-multiple-no-count') };

  const rec = spf[0];
  const allTerm = rec.split(/\s+/).slice(1).find((t) => /^[+?~-]?all$/i.test(t));
  let record;
  if (allTerm && /^\+?all$/i.test(allTerm)) record = row('spf', 'fail', 'spf-plus-all', { d: domain, term: allTerm, record: rec });
  else if (allTerm && /^\?all$/i.test(allTerm)) record = row('spf', 'weak', 'spf-neutral-all', { record: rec });
  else record = row('spf', 'pass', 'spf-ok', { record: rec });

  const c = { n: 0, requests: 0, macro: false, failed: false, broken: null, capped: false };
  await countSpf(rec, resolve, c);
  let lookups;
  if (c.broken) lookups = row('spf-lookups', 'fail', 'spf-broken-include', { target: c.broken });
  else if (c.n > 10 || c.capped) lookups = row('spf-lookups', 'fail', 'spf-too-many-lookups', { n: c.n, capped: c.capped });
  else if (c.failed) lookups = row('spf-lookups', 'unknown', 'spf-count-failed');
  else lookups = row('spf-lookups', 'pass', 'spf-lookups-ok', { n: c.n, atLeast: c.macro });
  return { record, lookups };
}

async function lookupDmarc(domain, resolve) {
  const res = await resolve('_dmarc.' + domain, 'TXT');
  if (res.status === 'error') return { kind: 'error' };
  const recs = res.status === 'ok' ? txtRecords(res).filter((t) => DMARC_RE.test(t)) : [];
  if (recs.length === 0) return { kind: 'none' };
  if (recs.length > 1) return { kind: 'multiple', n: recs.length };
  return { kind: 'one', record: recs[0] };
}

function parseTags(record) {
  const tags = {};
  for (const part of record.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim().toLowerCase();
    if (k && !(k in tags)) tags[k] = part.slice(i + 1).trim();
  }
  return tags;
}

export async function checkDmarc(domain, resolve) {
  const org = orgDomain(domain);
  let found = await lookupDmarc(domain, resolve);
  let from = null;
  if (found.kind === 'none' && org !== domain) {
    const up = await lookupDmarc(org, resolve);
    if (up.kind !== 'none') { found = up; from = org; }
  }
  if (found.kind === 'error') return { policy: row('dmarc', 'unknown', 'lookup-failed'), reports: row('dmarc-rua', 'unknown', 'lookup-failed') };
  if (found.kind === 'none') return { policy: row('dmarc', 'fail', 'dmarc-missing', { d: domain }), reports: row('dmarc-rua', 'na', 'dmarc-nothing-to-report') };
  if (found.kind === 'multiple') return { policy: row('dmarc', 'fail', 'dmarc-multiple', { n: found.n }), reports: row('dmarc-rua', 'na', 'dmarc-nothing-to-report') };

  const tags = parseTags(found.record);
  const rua = (tags.rua || '').split(',').map((s) => s.trim().replace(/!.*$/, ''))
    .filter((s) => /^mailto:[^@\s]+@[^@\s]+$/i.test(s));
  let p = ((from && tags.sp) ? tags.sp : (tags.p || '')).toLowerCase();
  if (!['none', 'quarantine', 'reject'].includes(p)) {
    // RFC 7489 6.6.3: a record without a valid policy counts as p=none if it names a reporting address.
    if (!rua.length) return { policy: row('dmarc', 'fail', 'dmarc-invalid', { record: found.record }), reports: row('dmarc-rua', 'na', 'dmarc-nothing-to-report') };
    p = 'none';
  }
  const policy = p === 'none'
    ? row('dmarc', 'weak', 'dmarc-none', { d: domain, from, record: found.record })
    : row('dmarc', 'pass', 'dmarc-enforced', { d: domain, p, from, record: found.record });
  const hosts = [...new Set(rua.map((u) => u.slice(u.indexOf('@') + 1).toLowerCase()))];
  const reports = hosts.length
    ? row('dmarc-rua', 'pass', 'dmarc-rua-ok', { hosts: hosts.join(' and ') })
    : row('dmarc-rua', 'weak', 'dmarc-no-rua', { d: domain });
  return { policy, reports };
}

export async function checkMx(domain, resolve) {
  const res = await resolve(domain, 'MX');
  if (res.status === 'error') return row('mx', 'unknown', 'lookup-failed');
  const hosts = (res.status === 'ok' ? res.answers.filter((a) => a.type === 15) : [])
    .map((a) => { const [pref, host] = String(a.data).trim().split(/\s+/); return { pref: Number(pref) || 0, host: (host || '').replace(/\.$/, '').toLowerCase() }; })
    .sort((a, b) => a.pref - b.pref);
  if (!hosts.length) return row('mx', 'info', 'mx-none', { d: domain });
  if (hosts.length === 1 && !hosts[0].host) return row('mx', 'info', 'mx-null', { d: domain });
  const top = hosts[0].host;
  const hit = MX_PROVIDERS.find(([re]) => re.test(top));
  return hit ? row('mx', 'info', 'mx-provider', { d: domain, provider: hit[1] }) : row('mx', 'info', 'mx-host', { d: domain, host: top });
}

export function summarize(rows) {
  const s = { fail: 0, weak: 0, unknown: 0 };
  for (const r of rows) if (r && r.state in s) s[r.state]++;
  return { ...s, problems: s.fail + s.weak };
}

// Runs every check in parallel and reports each row as soon as it is known.
export async function runCheck(domain, resolve, onRow = () => {}) {
  const first = await resolve(domain, 'TXT');
  if (first.status === 'nxdomain') return { domain, notFound: true, rows: [], summary: summarize([]) };
  const rows = {};
  const put = (r) => { rows[r.id] = r; onRow(r); };
  put(dkimRow());
  await Promise.all([
    checkSpf(domain, resolve).then((r) => { put(r.record); put(r.lookups); }),
    checkDmarc(domain, resolve).then((r) => { put(r.policy); put(r.reports); }),
    checkMx(domain, resolve).then(put),
  ]);
  const list = ROW_ORDER.map((id) => rows[id]);
  return { domain, notFound: false, rows: list, summary: summarize(list) };
}
