// Unit tests for the free domain check. Run: node --test tests/
// A fake resolver stands in for DNS-over-HTTPS, so these never touch the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeDomain, isProviderDomain, parseTxtData, orgDomain,
  checkSpf, checkDmarc, checkMx, runCheck, summarize, createDohResolver,
} from '../site/assets/check/dns-check.js';

// Cloudflare's format: quoted strings, a long record split into "a" "b".
const txt = (...records) => ({ status: 'ok', answers: records.map((r) => ({ type: 16, data: `"${r}"` })) });
const NX = { status: 'nxdomain', answers: [] };
const EMPTY = { status: 'ok', answers: [] };
const FAIL = { status: 'error', answers: [] };

function fakeResolver(table) {
  const calls = [];
  const resolve = async (name, type) => {
    calls.push(`${name}|${type}`);
    const hit = table[`${name}|${type}`];
    return hit === undefined ? EMPTY : hit;
  };
  resolve.calls = calls;
  return resolve;
}

test('normalizeDomain takes what people actually type', () => {
  assert.equal(normalizeDomain('YourStore.com'), 'yourstore.com');
  assert.equal(normalizeDomain('  https://www.yourstore.com/products?x=1 '), 'yourstore.com');
  assert.equal(normalizeDomain('me@yourstore.co.uk'), 'yourstore.co.uk');
  assert.equal(normalizeDomain('news.yourstore.com'), 'news.yourstore.com');
  assert.equal(normalizeDomain('yourstore.com.'), 'yourstore.com');
  assert.equal(normalizeDomain('yourstore.com:443'), 'yourstore.com');
  assert.equal(normalizeDomain('bücher.de'), 'xn--bcher-kva.de');
  for (const bad of ['', '   ', 'localhost', 'yourstore', 'a..b.com', 'http://', '1.2.3.4', 'has space.com', 'x.c0m1'])
    assert.equal(normalizeDomain(bad), null, `should reject "${bad}"`);
});

test('isProviderDomain catches mailbox providers and platform addresses', () => {
  for (const d of ['gmail.com', 'outlook.com', 'yahoo.co.uk', 'yourstore.myshopify.com', 'icloud.com'])
    assert.equal(isProviderDomain(d), true, d);
  for (const d of ['yourstore.com', 'gmailtips.com', 'shopify-fan.co.uk'])
    assert.equal(isProviderDomain(d), false, d);
});

test('parseTxtData reads both services\' formats', () => {
  assert.equal(parseTxtData('"v=spf1 -all"'), 'v=spf1 -all');
  assert.equal(parseTxtData('"v=spf1 include:a.com " "include:b.com -all"'), 'v=spf1 include:a.com include:b.com -all');
  assert.equal(parseTxtData('v=spf1 -all'), 'v=spf1 -all');
  assert.equal(parseTxtData('"say \\"hi\\""'), 'say "hi"');
});

test('orgDomain finds the registrable domain, UK suffixes included', () => {
  assert.equal(orgDomain('news.yourstore.com'), 'yourstore.com');
  assert.equal(orgDomain('yourstore.com'), 'yourstore.com');
  assert.equal(orgDomain('mail.yourstore.co.uk'), 'yourstore.co.uk');
  assert.equal(orgDomain('yourstore.co.uk'), 'yourstore.co.uk');
});

test('SPF: no record fails, and the lookup row has nothing to count', async () => {
  const r = await checkSpf('shop.com', fakeResolver({}));
  assert.equal(r.record.state, 'fail'); assert.equal(r.record.code, 'spf-missing');
  assert.equal(r.lookups.state, 'na');
});

test('SPF: two records fail', async () => {
  const r = await checkSpf('shop.com', fakeResolver({ 'shop.com|TXT': txt('v=spf1 -all', 'v=spf1 include:x.com ~all', 'google-site-verification=abc') }));
  assert.equal(r.record.code, 'spf-multiple'); assert.equal(r.record.state, 'fail');
  assert.match(r.record.detail, /^2 SPF records/);
});

test('SPF: v=spf10 or other TXT records are not SPF', async () => {
  const r = await checkSpf('shop.com', fakeResolver({ 'shop.com|TXT': txt('v=spf10 nonsense', 'v=spf1 -all') }));
  assert.equal(r.record.state, 'pass');
});

test('SPF: +all and a bare all fail, ?all is weak, ~all and -all pass', async () => {
  const cases = { 'v=spf1 +all': 'fail', 'v=spf1 ip4:1.2.3.4 all': 'fail', 'v=spf1 ?all': 'weak', 'v=spf1 ~all': 'pass', 'v=spf1 -ALL': 'pass' };
  for (const [rec, state] of Object.entries(cases)) {
    const r = await checkSpf('shop.com', fakeResolver({ 'shop.com|TXT': txt(rec) }));
    assert.equal(r.record.state, state, rec);
  }
});

test('SPF: counts lookups through nested includes, the way receivers do', async () => {
  // include a (1) + include b (1) + mx (1) + a (1) = 4; inside a: include c (1); inside c: a (1). Total 6.
  const resolve = fakeResolver({
    'shop.com|TXT': txt('v=spf1 include:a.com include:b.com mx a ip4:1.2.3.4 -all'),
    'a.com|TXT': txt('v=spf1 include:c.com -all'),
    'b.com|TXT': txt('v=spf1 ip4:5.6.7.8 -all'),
    'c.com|TXT': txt('v=spf1 a -all'),
  });
  const r = await checkSpf('shop.com', resolve);
  assert.equal(r.lookups.state, 'pass'); assert.equal(r.lookups.n, 6);
  assert.match(r.lookups.detail, /6 of the 10/);
});

test('SPF: a record with no lookups says so in words', async () => {
  const r = await checkSpf('shop.com', fakeResolver({ 'shop.com|TXT': txt('v=spf1 ip4:1.2.3.4 -all') }));
  assert.equal(r.lookups.state, 'pass'); assert.equal(r.lookups.n, 0);
  assert.match(r.lookups.detail, /none of the 10/);
});

test('SPF: more than 10 lookups fails, with the real count', async () => {
  const resolve = fakeResolver({
    'shop.com|TXT': txt('v=spf1 include:a.com include:b.com include:c.com -all'),
    'a.com|TXT': txt('v=spf1 a mx ptr exists:x.a.com -all'),
    'b.com|TXT': txt('v=spf1 a:1.b.com a:2.b.com mx:3.b.com -all'),
    'c.com|TXT': txt('v=spf1 include:d.com -all'),
    'd.com|TXT': txt('v=spf1 a -all'),
  });
  const r = await checkSpf('shop.com', resolve);
  // 3 includes + 4 in a + 3 in b + 1 in c + 1 in d = 12
  assert.equal(r.lookups.state, 'fail'); assert.equal(r.lookups.code, 'spf-too-many-lookups'); assert.equal(r.lookups.n, 12);
  assert.match(r.lookups.detail, /needs 12 DNS lookups/);
});

test('SPF: redirect counts and is followed, unless the record has its own all', async () => {
  const r1 = await checkSpf('shop.com', fakeResolver({
    'shop.com|TXT': txt('v=spf1 redirect=_spf.host.com'),
    '_spf.host.com|TXT': txt('v=spf1 include:x.com -all'),
    'x.com|TXT': txt('v=spf1 -all'),
  }));
  assert.equal(r1.lookups.n, 2); assert.equal(r1.record.state, 'pass');
  const r2 = await checkSpf('shop.com', fakeResolver({ 'shop.com|TXT': txt('v=spf1 -all redirect=_spf.host.com') }));
  assert.equal(r2.lookups.n, 0);
});

test('SPF: an include that points at no SPF record is an error receivers act on', async () => {
  const r = await checkSpf('shop.com', fakeResolver({ 'shop.com|TXT': txt('v=spf1 include:gone.com -all'), 'gone.com|TXT': NX }));
  assert.equal(r.lookups.state, 'fail'); assert.equal(r.lookups.code, 'spf-broken-include');
  assert.match(r.lookups.detail, /gone\.com/);
});

test('SPF: a failed lookup is "couldn\'t check", never a finding', async () => {
  const top = await checkSpf('shop.com', fakeResolver({ 'shop.com|TXT': FAIL }));
  assert.equal(top.record.state, 'unknown'); assert.equal(top.lookups.state, 'unknown');
  const nested = await checkSpf('shop.com', fakeResolver({ 'shop.com|TXT': txt('v=spf1 include:slow.com -all'), 'slow.com|TXT': FAIL }));
  assert.equal(nested.record.state, 'pass'); assert.equal(nested.lookups.state, 'unknown');
});

test('SPF: an include loop stops and fails like a real receiver', async () => {
  const resolve = fakeResolver({ 'shop.com|TXT': txt('v=spf1 include:a.com -all'), 'a.com|TXT': txt('v=spf1 include:shop.com -all') });
  const r = await checkSpf('shop.com', resolve);
  assert.equal(r.lookups.state, 'fail');
  assert.ok(resolve.calls.length < 60, 'stops fetching');
});

test('SPF: macro includes count once and are not followed', async () => {
  const r = await checkSpf('shop.com', fakeResolver({ 'shop.com|TXT': txt('v=spf1 include:%{ir}.%{v}._spf.host.com -all') }));
  assert.equal(r.lookups.state, 'pass'); assert.equal(r.lookups.n, 1); assert.match(r.lookups.detail, /at least/);
});

test('DMARC: no record fails; reports have nothing to report', async () => {
  const r = await checkDmarc('shop.com', fakeResolver({ '_dmarc.shop.com|TXT': NX }));
  assert.equal(r.policy.state, 'fail'); assert.equal(r.policy.code, 'dmarc-missing'); assert.equal(r.reports.state, 'na');
});

test('DMARC: p=none is weak (it meets the minimum), quarantine and reject pass', async () => {
  const none = await checkDmarc('shop.com', fakeResolver({ '_dmarc.shop.com|TXT': txt('v=DMARC1; p=none; rua=mailto:d@shop.com') }));
  assert.equal(none.policy.state, 'weak'); assert.equal(none.policy.code, 'dmarc-none'); assert.equal(none.reports.state, 'pass');
  assert.match(none.policy.detail, /minimum/);
  for (const p of ['quarantine', 'reject']) {
    const r = await checkDmarc('shop.com', fakeResolver({ '_dmarc.shop.com|TXT': txt(`v=DMARC1; p=${p}; rua=mailto:d@x.com`) }));
    assert.equal(r.policy.state, 'pass', p);
  }
});

test('DMARC: no reporting address is weak; the report host is named', async () => {
  const r = await checkDmarc('shop.com', fakeResolver({ '_dmarc.shop.com|TXT': txt('v=DMARC1; p=quarantine') }));
  assert.equal(r.reports.state, 'weak'); assert.equal(r.reports.code, 'dmarc-no-rua');
  const ok = await checkDmarc('shop.com', fakeResolver({ '_dmarc.shop.com|TXT': txt('v=DMARC1;p=reject;rua=mailto:abc@reports.vendor.io,mailto:me@shop.com') }));
  assert.match(ok.reports.detail, /reports\.vendor\.io/);
});

test('DMARC: two records fail; a record without a valid policy fails unless it has reports', async () => {
  const two = await checkDmarc('shop.com', fakeResolver({ '_dmarc.shop.com|TXT': txt('v=DMARC1; p=none', 'v=DMARC1; p=reject') }));
  assert.equal(two.policy.code, 'dmarc-multiple'); assert.equal(two.policy.state, 'fail');
  const bad = await checkDmarc('shop.com', fakeResolver({ '_dmarc.shop.com|TXT': txt('v=DMARC1; p=maybe') }));
  assert.equal(bad.policy.code, 'dmarc-invalid');
  const asNone = await checkDmarc('shop.com', fakeResolver({ '_dmarc.shop.com|TXT': txt('v=DMARC1; rua=mailto:a@shop.com') }));
  assert.equal(asNone.policy.code, 'dmarc-none');
});

test('DMARC: a subdomain falls back to the store\'s main domain, using sp= when set', async () => {
  const r = await checkDmarc('news.shop.com', fakeResolver({ '_dmarc.news.shop.com|TXT': EMPTY, '_dmarc.shop.com|TXT': txt('v=DMARC1; p=reject; sp=none; rua=mailto:a@shop.com') }));
  assert.equal(r.policy.code, 'dmarc-none'); assert.match(r.policy.detail, /shop\.com/);
});

test('DMARC: a failed lookup is "couldn\'t check"', async () => {
  const r = await checkDmarc('shop.com', fakeResolver({ '_dmarc.shop.com|TXT': FAIL }));
  assert.equal(r.policy.state, 'unknown'); assert.equal(r.reports.state, 'unknown');
});

test('MX names the provider, and never turns a missing record into a finding', async () => {
  const g = await checkMx('shop.com', fakeResolver({ 'shop.com|MX': { status: 'ok', answers: [{ type: 15, data: '10 alt1.aspmx.l.google.com.' }, { type: 15, data: '1 aspmx.l.google.com.' }] } }));
  assert.equal(g.state, 'info'); assert.match(g.detail, /Google Workspace/);
  const m = await checkMx('shop.com', fakeResolver({ 'shop.com|MX': { status: 'ok', answers: [{ type: 15, data: '0 shop-com.mail.protection.outlook.com.' }] } }));
  assert.match(m.detail, /Microsoft 365/);
  const none = await checkMx('shop.com', fakeResolver({}));
  assert.equal(none.state, 'info');
  const down = await checkMx('shop.com', fakeResolver({ 'shop.com|MX': FAIL }));
  assert.equal(down.state, 'unknown');
});

test('runCheck reports every row once, in order, and counts problems', async () => {
  const resolve = fakeResolver({
    'shop.com|TXT': txt('v=spf1 include:_spf.google.com ~all'),
    '_spf.google.com|TXT': txt('v=spf1 include:_netblocks.google.com -all'),
    '_netblocks.google.com|TXT': txt('v=spf1 ip4:1.2.3.0/24 -all'),
    '_dmarc.shop.com|TXT': txt('v=DMARC1; p=none'),
    'shop.com|MX': { status: 'ok', answers: [{ type: 15, data: '1 aspmx.l.google.com.' }] },
  });
  const seen = [];
  const out = await runCheck('shop.com', resolve, (row) => seen.push(row.id));
  assert.deepEqual(out.rows.map((r) => r.id), ['spf', 'spf-lookups', 'dmarc', 'dmarc-rua', 'dkim', 'mx']);
  assert.deepEqual([...seen].sort(), [...out.rows.map((r) => r.id)].sort());
  assert.deepEqual(summarize(out.rows), { fail: 0, weak: 2, unknown: 0, problems: 2 });
  assert.equal(out.rows.find((r) => r.id === 'dkim').state, 'later');
});

test('the resolver uses Cloudflare first and falls back to Google', async () => {
  const urls = [];
  const fetchOk = async (url) => { urls.push(url); return { ok: true, json: async () => ({ Status: 0, Answer: [{ type: 16, data: '"v=spf1 -all"' }] }) }; };
  const r1 = await createDohResolver({ fetch: fetchOk })('shop.com', 'TXT');
  assert.equal(r1.status, 'ok'); assert.match(urls[0], /^https:\/\/cloudflare-dns\.com\/dns-query\?name=shop\.com&type=TXT$/);

  urls.length = 0;
  const fetchFallback = async (url) => { urls.push(url); if (url.includes('cloudflare')) throw new Error('offline'); return { ok: true, json: async () => ({ Status: 3 }) }; };
  const r2 = await createDohResolver({ fetch: fetchFallback })('shop.com', 'TXT');
  assert.equal(r2.status, 'nxdomain'); assert.equal(urls.length, 2); assert.match(urls[1], /^https:\/\/dns\.google\/resolve\?/);

  const fetchServfail = async () => ({ ok: true, json: async () => ({ Status: 2 }) });
  assert.equal((await createDohResolver({ fetch: fetchServfail })('shop.com', 'TXT')).status, 'error');
});
