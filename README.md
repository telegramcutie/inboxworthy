<div align="center">

<img src="docs/logo.svg" alt="Inboxworthy mark" width="72" height="72">

# Inboxworthy

**A one-page site that checks a store's email setup in ten seconds, in the visitor's own browser.**

[![Live site](https://img.shields.io/badge/live-inboxworthy.email-d92b21?style=flat-square)](https://inboxworthy.email)
[![Tests](https://img.shields.io/badge/tests-25%20passing-2e7d4f?style=flat-square)](tests/dns-check.test.mjs)
![Dependencies](https://img.shields.io/badge/dependencies-none-444?style=flat-square)
![Build step](https://img.shields.io/badge/build%20step-none-444?style=flat-square)
![License](https://img.shields.io/badge/license-all%20rights%20reserved-888?style=flat-square)

</div>

<p align="center">
  <img src="docs/hero.png" alt="The Inboxworthy home page with a finished domain check report" width="100%">
</p>

## What this is

Inboxworthy is my own small business. It fixes the emails Shopify stores send to their customers: order confirmations, shipping updates and abandoned-checkout reminders. When those land in spam, customers write to the store asking whether their order went through.

The site has one job: let a store owner type their domain and see, in about ten seconds, what Gmail and Outlook check. If something fails, they can book the fix.

I designed and built the whole thing alone: the page, the check, the motion, the mail setup on the domain and the hosting. This repository is a viewable cut of the front end and of the one piece of real logic in it, the domain check. It is published to show my work, not to be reused (see [License](#license)).

## The domain check

The check reads a domain's public DNS records and grades them against what Gmail and Outlook ask of senders.

| Row | What it looks at | How it grades |
|---|---|---|
| SPF record | The `v=spf1` TXT record | Missing or duplicated fails. `+all` fails. `?all` is weak. `~all` and `-all` pass. |
| SPF lookups | Every `include`, `redirect`, `a`, `mx`, `ptr` and `exists` term, followed through nested records | More than 10 lookups fails, with the real count. A broken `include` fails. |
| DMARC policy | `_dmarc.<domain>`, with fallback to the main domain | Missing or duplicated fails. `p=none` is weak. `quarantine` and `reject` pass. |
| DMARC reports | The `rua` address | No reporting address is weak. |
| DKIM signature | Not checked from DNS | Reported as "in the fix", because the selector can't be guessed. |
| Mail provider | The MX records | Names the provider. Never a finding. |

<table>
  <tr>
    <td width="50%"><img src="docs/hero-3d.png" alt="The same page with the WebGL hero running"></td>
    <td width="50%"><img src="docs/hero-mobile.png" alt="The page on a phone"></td>
  </tr>
  <tr>
    <td align="center"><sub>With the WebGL hero. A failed check knocks the square out of the logo.</sub></td>
    <td align="center"><sub>On a phone: the report sits under the form.</sub></td>
  </tr>
</table>

### How a check runs

```mermaid
flowchart LR
    A[Visitor types a domain] --> B[normalizeDomain]
    B --> C{Mailbox provider?<br/>gmail.com, outlook.com...}
    C -- yes --> D[Ask for the store's own domain]
    C -- no --> E[runCheck]
    E --> F[SPF + lookup count]
    E --> G[DMARC + reports]
    E --> H[MX provider]
    F & G & H --> I[Rows appear as each one is known]
    I --> J[summarize: fails, weak, couldn't check]
    subgraph R[DNS-over-HTTPS resolver]
        direction TB
        R1[Cloudflare] -. falls back to .-> R2[Google]
    end
    E --- R
```

The three checks run in parallel and each row appears as soon as its answer arrives. One resolver instance per check remembers its answers, so a record is fetched once even when two rows need it.

## Decisions worth a look

**A lookup that fails is not a finding.** If a DNS query times out, the row says "couldn't check", never "fails". Telling a store owner their SPF is broken because a network request dropped would be wrong, and they would stop trusting the tool. Only a definite answer becomes a finding, and the tests cover the failure paths.

**Strictness matches the receivers, not a checklist.** `p=none` meets Gmail's and Outlook's minimum, so it reads "weak" and not "fails". DKIM is never called missing, because its selector sits under a name the email platform picks and a lookup can't find it. A DMARC record with no valid policy still counts as `p=none` when it names a reporting address, which is what RFC 7489 section 6.6.3 says.

**SPF counted the way receivers count it.** Receivers stop at 10 DNS lookups. The checker follows nested `include` and `redirect` terms, skips `redirect` when the record has its own `all`, counts macro includes once without following them, stops on include loops, and caps the total number of requests at 40 so a hostile record can't make it run away.

**No backend for the check.** The queries go from the visitor's browser straight to a DNS-over-HTTPS resolver (Cloudflare first, Google as the fallback, four-second timeout each). The domain a visitor types never reaches my server. It does reach the resolver, as any DNS lookup would.

**Subdomains fall back to the main domain.** A store on `shop.example.co.uk` inherits DMARC from `example.co.uk`, using `sp=` when it is set. The registrable-domain logic knows the common two-part suffixes.

**The page asks for nothing it doesn't need.** Fonts and three.js are bundled in the repo, so loading the page makes no third-party requests. The check reads public records only, so there is no login.

## Motion and the 3D hero

The page tells one small story: three dots appear and the fourth lands and becomes the square. That is the logo, and the motion keeps repeating it.

- A dot floor in perspective that turns red around the cursor and ripples on click.
- A WebGL scene behind the hero (three.js 0.160, kept in `site/assets/vendor/`): glossy pieces that change between sphere and rounded cube, with the logo assembling behind a frosted report card. It loads only when WebGL works. Otherwise the 2D dot floor runs, and `?flat` forces that version.
- The page motion switches off under `prefers-reduced-motion`.
- On phones the scene uses fewer dots and no shadows. A frame costs about 1.6 ms on my machine.

<p align="center">
  <img src="docs/fix.png" alt="Before and after slider comparing Shopify's default order email with a branded one" width="100%">
  <br><sub>A before and after slider, with Shopify's default order email on one side and the rebuilt one on the other.</sub>
</p>

<p align="center">
  <img src="docs/why.png" alt="A phone inbox where the store's order email shows as never arrived" width="100%">
  <br><sub>A phone inbox where new mail keeps arriving, the store's order email shows "Never arrived", then the customer's "did it go through?" message pops up.</sub>
</p>

<p align="center">
  <img src="docs/how.png" alt="Three steps: the report, the fix, and the re-check" width="100%">
  <br><sub>The three steps, each with a small product mockup built in plain HTML and CSS.</sub>
</p>

## Stack

| Part | Choice |
|---|---|
| Page | One static HTML document, hand-written CSS, vanilla ES modules |
| Check | `site/assets/check/dns-check.js`, pure functions plus an injectable `fetch` |
| 3D | three.js 0.160, bundled locally |
| Type | Hanken Grotesk, self-hosted |
| Tests | Node's built-in test runner, no packages |
| Hosting | Cloudflare Workers with custom domains, HSTS and a www-to-apex redirect (configured outside this repo) |

No bundler, no framework and no package install. The files in `site/` are what gets served.

## Repository map

```
site/
  index.html                  the page
  assets/check/dns-check.js   the domain check (310 lines, no dependencies)
  assets/check/check-page.js  wires the form and the report to the page
  assets/live/                motion and the WebGL hero
  assets/vendor/three/        three.js, with its MIT license
  assets/                     CSS system, layout, motion and small UI pieces
tests/
  dns-check.test.mjs          25 tests for the check
  serve.mjs                   a small preview server
docs/                         screenshots used in this README
```

## Run it

Needs Node 20 or later.

```
npm test
npm start
```

`npm test` runs the 25 tests. `npm start` serves the site at `http://127.0.0.1:5173`. Add `?d=example.com` to the address to run a check on load, and `&flat` to skip the 3D scene.

The Book buttons post to a small Cloudflare Worker that is not in this repo, so they won't complete locally.

## What the tests cover

The tests feed the checker fake resolvers, so they run offline and in a few milliseconds. They cover:

- how people actually type domains (URLs, `www.`, email addresses, capitals);
- mailbox providers and platform addresses that aren't a store's own domain;
- SPF: missing, duplicate, `+all`, `?all`, nested includes, more than 10 lookups, `redirect`, broken includes, include loops, macros and failed lookups;
- DMARC: missing, duplicate, invalid, `none`, `quarantine`, `reject`, reporting addresses, subdomain fallback with `sp=`;
- MX provider naming, and that a missing record never becomes a finding;
- the resolver falling back from Cloudflare to Google.

## Known limits

- DKIM can't be verified from public DNS, so the check says so and leaves it to a person with access to real email.
- DMARC reports and mail provider rows describe the domain's records. They say nothing about reputation or content, which also decide whether an email reaches the inbox.
- The mobile layout was checked at 375 px with no sideways scroll.

## License

Copyright (c) 2026 Mika M. All rights reserved. This repository is for viewing only. See [LICENSE](LICENSE).
