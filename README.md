<div align="center">

<img src="docs/logo.svg" alt="Inboxworthy mark" width="72" height="72">

# Inboxworthy

**A one-page site that checks a store's email setup in ten seconds, in the visitor's own browser.**

[![Live site](https://img.shields.io/badge/live-inboxworthy.email-d92b21?style=flat-square)](https://inboxworthy.email)
[![Tests](https://img.shields.io/badge/tests-25%20passing-2e7d4f?style=flat-square)](tests/dns-check.test.mjs)
![Dependencies](https://img.shields.io/badge/dependencies-none-444?style=flat-square)
![License](https://img.shields.io/badge/license-all%20rights%20reserved-888?style=flat-square)

</div>

<p align="center">
  <img src="docs/hero.png" alt="The Inboxworthy home page with a finished domain check report" width="100%">
</p>

## What this is

Inboxworthy is my own small business. It fixes the emails Shopify stores send their customers (order confirmations, shipping updates, abandoned-checkout reminders) when they land in spam.

The site lets a store owner type their domain and see what Gmail and Outlook check. I built all of it alone: the page, the check, the motion, the mail setup and the hosting. This repo is a viewable cut of the front end and the domain check. It is for viewing only (see [License](#license)).

<table>
  <tr>
    <td width="50%"><img src="docs/hero-3d.png" alt="The page with the WebGL hero running"></td>
    <td width="50%"><img src="docs/hero-mobile.png" alt="The page on a phone"></td>
  </tr>
</table>

## The domain check

It reads a domain's public DNS records, straight from the visitor's browser, and grades them.

| Row | Looks at | Grades |
|---|---|---|
| SPF record | The `v=spf1` TXT record | Missing or duplicated fails. `+all` fails. `?all` is weak. |
| SPF lookups | `include`, `redirect`, `a`, `mx`, `ptr`, `exists`, followed through nested records | More than 10 fails, with the real count. |
| DMARC policy | `_dmarc.<domain>`, falling back to the main domain | Missing fails. `p=none` is weak. `quarantine` and `reject` pass. |
| DMARC reports | The `rua` address | Missing is weak. |
| DKIM | Not checked | Its selector can't be found from public DNS. |
| Mail provider | The MX records | Informational only. |

Three things I care about in it:

- **A failed lookup is never a finding.** A timeout reads "couldn't check", not "fails".
- **It counts SPF lookups the way receivers do.** It follows nested includes, stops on loops and caps requests at 40.
- **No backend.** Queries go to Cloudflare's DNS-over-HTTPS resolver, with Google as the fallback.

```mermaid
flowchart LR
    A[Domain typed] --> B[normalizeDomain]
    B --> E[runCheck]
    E --> F[SPF + lookup count]
    E --> G[DMARC + reports]
    E --> H[MX provider]
    F & G & H --> I[Rows appear as each is known]
    E --- R[Resolver: Cloudflare, then Google]
```

## More of the page

<p align="center">
  <img src="docs/fix.png" alt="Before and after slider comparing Shopify's default order email with a branded one" width="100%">
</p>

<p align="center">
  <img src="docs/why.png" alt="A phone inbox where the store's order email shows as never arrived" width="100%">
</p>

<p align="center">
  <img src="docs/how.png" alt="Three steps: the report, the fix, and the re-check" width="100%">
</p>

## Stack

One static HTML page, hand-written CSS and vanilla ES modules. three.js 0.160 and the font are bundled locally, so the page makes no third-party requests. Tests use Node's built-in runner. No bundler, no framework, no install step.

```
site/assets/check/dns-check.js   the domain check
site/assets/live/                motion and the WebGL hero
tests/dns-check.test.mjs         25 tests, run offline with fake resolvers
```

## Run it

Needs Node 20 or later.

```
npm test
npm start
```

`npm start` serves `http://127.0.0.1:5173`. Add `?d=example.com` to run a check on load, and `&flat` to skip the 3D scene. The Book buttons post to a Worker that is not in this repo.

## License

Copyright (c) 2026 Mika M. All rights reserved. For viewing only. See [LICENSE](LICENSE).
