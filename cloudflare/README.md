# Cloudflare: hosting, security headers and the country endpoint

Cloudflare serves https://pixelmagix.shop straight from the files of this repository (Workers static assets).
GitHub keeps the code. Every push to `main` is published by Cloudflare itself, once the tests pass
(see "Publishing a change").

## How the site is served

| File | What it decides |
| --- | --- |
| `/.assetsignore` | Which files are published. Everything is held back unless it is listed. |
| `/_headers` | The protections and the browser caching of the files Cloudflare sends by itself. |
| `/_redirects` | Keeps the pages answering at their `.html` addresses. |
| `cloudflare/wrangler.jsonc` | The Worker `pixelmagix-geo`: its route (`pixelmagix.shop/*`) and the folder it publishes. `wrangler.example.jsonc` is a copy of it. |
| `cloudflare/geo-worker.mjs` | What plain files cannot do: `/geo.json`, and byte ranges for the clips in `/video/`. |
| `cloudflare/security-headers.mjs` | The protections the Worker puts on its own answers. `/_headers` must say the same. |
| `cloudflare/www-worker.mjs`, `cloudflare/wrangler.www.jsonc` | The Worker `pixelmagix-www`: every `www.pixelmagix.shop` address moves to the same one on the main domain (301). |

`tests/hosting.test.mjs` checks these files against each other and against the repository. A new file in the root
folder must be listed in `.assetsignore`; a new page also needs its lines in `_headers` and `_redirects`.

- **The files do not need the Worker.** Requests for them are free and unlimited. Only `/geo.json` and `/video/*`
  count towards the free plan's 100,000 Worker requests a day; beyond that those two answer an error, the prices
  stay in euro and the TV keeps its pictures.
- **Byte ranges.** Cloudflare sends static files whole, and Safari plays a clip only from a server that answers
  ranges, so the Worker cuts them.
- **What Cloudflare still adds.** The managed block of `robots.txt` (the AI crawlers) is put in front of the
  repository's own lines. The e-mail address is no longer hidden from robots: that worked only on pages fetched
  from another server.
- **HTTP to HTTPS** is done by the zone setting **Always Use HTTPS**, which must stay on: the Worker's own redirect
  covers only the two addresses above.
- **DNS.** The records of the apex and `www` must stay proxied (orange cloud), because the Workers sit on routes.
  Where they point no longer matters to visitors: Cloudflare answers every address itself.

## Publishing a change

Push it to `main`. Cloudflare takes a fresh copy from GitHub, runs the tests, and puts the new version live only if
they all pass; otherwise the site stays as it was. The result shows as a check on the commit, on GitHub, and in the
dashboard, under the Worker's Deployments.

| Setting (Workers & Pages → `pixelmagix-geo` → Settings → Builds) | Value |
| --- | --- |
| Repository and production branch | `qJoke/PixelMagix`, `main` |
| Root directory | `/cloudflare` |
| Build command | `node --test ../tests/*.test.mjs` |
| Deploy command | `npx --yes wrangler@4 deploy` |
| Preview builds | Off: a push to another branch publishes nothing. |

To go back: revert the commit and push. Faster, but only until the next push: Rollback in the dashboard, or
`wrangler rollback <version> --config cloudflare/wrangler.jsonc`. A version carries its files with it.

The `www` Worker is not connected. It changes only with its own files:
`npx wrangler deploy --config cloudflare/wrangler.www.jsonc`.

### By hand

Still possible, for example to look at a version before the visitors do. From a clean copy of the commit, so that
neither unfinished work nor Windows line endings get out (`git -c core.autocrlf=false archive HEAD`, unpacked into
an empty folder):

1. `node --test tests/*.test.mjs` in the repository: everything passes.
2. `npx wrangler whoami` and `npx wrangler deployments list --config cloudflare/wrangler.jsonc`: the account must
   already hold `pixelmagix-geo`. A deploy from another account would create a second Worker without a route.
3. `npx wrangler deploy --config cloudflare/wrangler.jsonc`. The next push to `main` replaces it.

To look at a version before the visitors do: `wrangler versions upload`, then
`wrangler versions deploy <live version>@100% <new version>@0%`. Requests carrying the header
`Cloudflare-Workers-Version-Overrides: pixelmagix-geo="<new version>"` get the new one, everybody else the live one.
Give a new deployment half a minute before checking it: until then some servers still answer with the previous one.
Then `wrangler versions deploy <new version>@100%`.

To try the site on Cloudflare's own engine without an account: `npx wrangler dev`, with the configuration outside
the folder it serves (its temporary files would otherwise restart it in a loop).

## Deployment status (2026-12-19)

- GitHub's certificate for the domain expired on 2026-12-09 at 17:47 UTC. The zone was on Full (strict), so visitors
  got error 526 until the owner set SSL/TLS to **Full** on 2026-12-19.
- The files moved to Cloudflare the same day, at 17:05 UTC:
  - `pixelmagix-geo`, version `b4e6259a-82db-4e9e-803f-8e4fd1ca50d2`, with the 78 files of the site;
  - `pixelmagix-www`, version `6c364a4b-539d-4084-ae48-6d2e46781226`, on `www.pixelmagix.shop/*`.
- Checked on the real domain at 0% of the visitors, then live: every file byte for byte, at the same addresses as
  before; the protections on every answer; internal files not served; byte ranges for the four clips; compression;
  the http and `www` redirects; Cloudflare's block still in `robots.txt`. In a browser: no error, the clips play,
  nothing asked from Meta or Google before consent, both tags asked for after it, no CSP violation.
  The first byte of the home page came in 16 ms instead of 56 (median, same computer).
- The way back, while GitHub Pages is still on: `wrangler rollback 15f46bab-5797-4a45-b80f-5b2949bbe4e0 --name
  pixelmagix-geo` takes the pages from GitHub again. SSL/TLS must be on Full then, not Full (strict), because
  GitHub's certificate is still the expired one. `pixelmagix-www` can stay.
- The same evening the Worker was connected to this repository, so that a push to `main` publishes the site. The
  commit that added this line was the first one published this way.
- Open: GitHub Pages can be turned off once the new hosting has proved itself.

## Deployment status (2026-11-17)

- The redesigned site was published through GitHub Pages from commit `3841386` (Pages build finished
  2026-11-16 22:25 UTC).
- The Worker lives in the Cloudflare account that holds the `pixelmagix.shop` zone. Check with
  `wrangler whoami` and `wrangler deployments list` before any deploy: a deploy from another account would
  create a second, unrouted Worker.
- Worker versions, in order: `8c0556b8-cb5d-4312-9955-dcbf9bca1f9b` (old site's policy, live until this
  date), `45476dfc-eb0e-4693-bf5e-5ca3479177fe` (transition policy, deployed before the site was pushed),
  then `15f46bab-5797-4a45-b80f-5b2949bbe4e0` (final policy, deployed after the live checks).
- Live checks after the push, under the transition policy and again under the final one: the new page and
  its assets answer 200; `tests/`, `cloudflare/`, the Markdown files, `_config.yml` and `.gitignore` are not
  served; a wrong address gets the 404 page; `/geo.json` answers and refuses POST; http and `www` redirect
  to `https://pixelmagix.shop`; CSP, HSTS, nosniff, frame, referrer and permissions headers are present.
  In a browser: no console error and nothing blocked on a plain visit, nothing asked from Meta or Google
  before consent, both tags asked for after "Accept tot", no CSP violation.
- GitHub's certificate for the domain was due to expire on **2026-12-09**, with the ACME state `bad_authz`.
  It did: see the status of 2026-12-19.

## Deployment status (2026-09-10)

- The responsive UI was published through GitHub Pages from commit
  `e7c1b202236748521e0b1ba21ad3557da1f8a375` (successful run `34512947653`).
- Worker version `8c0556b8-cb5d-4312-9955-dcbf9bca1f9b` is deployed on
  `pixelmagix.shop/*`. The effective route list contains only this route.
- Live checks verified 200 responses for the HTML, CSS, JavaScript and geo
  endpoint; CSP on HTML; HSTS, nosniff, frame, referrer and permissions headers;
  and 301 HTTP-to-HTTPS redirects preserving the path and query. Geo HEAD has
  an empty body and POST returns 405. All six pinned SRI resources verified.
- Cloudflare **Always Use HTTPS** is enabled by the owner and verified live.
  GitHub's domain certificate is now **approved** for the apex and `www`,
  expiring on **2026-12-09**. Direct TLS checks passed on all four GitHub IPv4
  addresses for both hostnames. **Enforce HTTPS** is enabled in GitHub Pages.
  The owner confirmed restoring the proxy and activating **Full (strict)**.
  Final live checks passed: both DNS names resolve through Cloudflare, the apex
  returns 200 with the security headers, and www redirects to the apex.
  The SSL mode itself was confirmed by the owner because OAuth cannot read it.
- The route's `request_limit_fail_open` setting is **true**, verified through
  the Cloudflare API. If the Worker request quota is exhausted, the static
  origin remains available, but Worker-added headers and geo handling are
  bypassed. The independent Always Use HTTPS setting remains applicable.
  The Workers subscription/quota could not be read with the OAuth scope;
  no subscription was purchased or changed. Recheck the route's failure mode
  after future deployments. This Worker does not enforce authentication.
- Wrangler's OAuth grant permits Worker deployment but not zone settings or
  DNS inspection. DNS was corrected by the owner and the origin certificate
  was provisioned as described below.
  Browser interaction was tested locally before deployment; live visual
  retesting was unavailable because Chrome automation failed and Computer Use
  does not support URL-policy enforcement for this Firefox session.

### DNS correction applied by the owner

The owner's Cloudflare screenshot shows the four correct GitHub Pages apex A
records plus eight records using Cloudflare edge IPs as origin addresses:
`104.21.78.46`, `172.67.216.148`, `2606:4700:3036::ac43:d894`, and
`2606:4700:3035::6815:4e2e`, each on both the apex and `www`. These are invalid
origin targets for the proxied site. After being notified of the exact eight
removals, the owner applied the correction and supplied a second screenshot:
the apex retains the four GitHub A records and `www` is now a proxied CNAME to
`qjoke.github.io`. The MX and TXT records remain present. No DNS changes were
made through the agent's tools.

Live verification after the correction found HTTPS 200 on the apex and an
HTTPS 301 redirect from `www` to the apex, retaining path/query. Both HTTP
hostnames redirect to HTTPS. The apex still supplies the deployed CSP/HSTS.

### Origin certificate provisioned

With the proxy enabled, GitHub's DNS health check reported valid hostnames but
`is_https_eligible: false`. The owner approved a maintenance window with a
possible HTTPS interruption and temporarily set the four apex A records and
the www CNAME to DNS-only. Authoritative DNS and GitHub then verified both
hostnames as HTTPS-eligible, with no CAA errors.

Resaving the unchanged domain did not start issuance. After notifying the
owner, the Pages domain association was removed and immediately restored via
the documented API procedure. The source remained `main` at `/`, and the final
`CNAME` file hash is unchanged. GitHub generated commits `52a58a8` (Delete CNAME)
and `784416a` (Create CNAME); the final build succeeded.

The resulting certificate is approved for `pixelmagix.shop` and
`www.pixelmagix.shop`, expiring 2026-12-09. All eight direct origin checks
(two hostnames, four GitHub IPv4 addresses) passed trust/hostname validation
and returned the intended page/redirect. GitHub Pages HTTPS enforcement was
then enabled. The owner restored all five proxy switches and confirmed
activating Full (strict). Authoritative DNS, public HTTPS responses, Worker
headers and the geo endpoint were verified after that restoration. The final
Pages build `34516295691` for commit `784416a` completed successfully.

## Behavior of the Worker

- It accepts only `pixelmagix.shop`; any other host gets a 404 without a redirect.
- `/geo.json` uses only trusted `request.cf.country` and returns `{ "country": "GB" }`
  or another two-letter country, with invalid/missing metadata returning `null`.
  GBP remains limited to GB in the browser; other countries/failures retain EUR.
- Geo accepts GET and HEAD, returns no response body for HEAD, rejects other
  methods with 405, and remains `Cache-Control: no-store`. It never returns IP,
  city or other location details. No cross-origin API access is added.
- `/video/*`: one byte range per request is answered with 206, a range past the end with 416; everything else gets
  the whole file. A browser resuming an older copy (`If-Range`) gets the whole file too.
- Its answers carry `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: strict-origin-when-cross-origin`,
  `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()` and HSTS, without doubling what
  `/_headers` has already set.
- HSTS starts at `max-age=86400` (one day) on the apex. `includeSubDomains` and `preload` are not added.
  Reassess a longer duration only after successful production verification.
- Internal failures produce a generic non-cacheable 502 response without details.

## Content Security Policy

One policy, in `security-headers.mjs` and, word for word, in `/_headers`:

- the site's own files only, plus Meta Pixel and Google Analytics 4;
- the trackers are loaded by `js/trackers.js`, and only after the visitor's consent;
- `script-src` adds `https://connect.facebook.net` and `https://www.googletagmanager.com`;
- `img-src` adds `https://www.facebook.com`, `https://www.googletagmanager.com` and
  `https://*.google-analytics.com`;
- `connect-src` adds those three hosts plus `https://analytics.google.com` and
  `https://*.analytics.google.com`;
- fonts are self-hosted (`font-src 'self'`);
- frames are refused (`frame-src 'none'`).

Inline JavaScript and JavaScript URLs stay blocked (`script-src` has no `'unsafe-*'`,
`script-src-attr 'none'`). The tracker snippets are module code, not inline scripts. Inline CSS stays
allowed. Native form submissions stay blocked (`form-action 'none'`).

## Local checks

From the repository root, run:

```powershell
node --test tests/*.test.mjs
```

`tests/security-worker.test.mjs` covers the Worker: HTTPS redirects, host validation, country metadata and spoofed
inputs, GET/HEAD/405 behavior, byte ranges, conditional responses and redacted failures.
`tests/hosting.test.mjs` covers what is published, with which headers and at which addresses. They do not contact
or deploy to Cloudflare.

The local preview (`node tests/preview.mjs [port]`) serves the site through the Worker's code, with the same policy.

## Audit findings and account checks (2026-09-10)

The public apex returned HTTP **200 without an HTTPS redirect**. HTTPS on the
main and privacy pages worked, but the response headers listed above were
absent. The geo endpoint already returned only country with no-store/nosniff.
The four pinned npm packages (AOS 2.3.1, EmailJS browser 4.4.1,
intl-tel-input 25.12.4 and Font Awesome Free 6.7.2) returned no listed
vulnerabilities in an OSV batch query that day. That is a database snapshot,
not a guarantee against unknown vulnerabilities or compromised CDN content;
keep Subresource Integrity checks and recheck on upgrades.

EmailJS's browser public key is intentionally public, not a server secret.
The public site cannot prove the account's origin allowlist, template recipient
settings, CAPTCHA, quotas or abuse controls. In the EmailJS dashboard, review
the exact HTTPS origin allowlist and ensure user input cannot choose arbitrary
recipients. Assess existing spam protection/CAPTCHA there. A browser honeypot,
validation or duplicate-submit guard alone cannot stop direct API abuse.
Never add an EmailJS private key to static HTML or JavaScript.

Account access controls, Cloudflare/GitHub/EmailJS MFA, DNS ownership, origin
TLS mode, email template behavior and downloaded APK/EXE signing are outside
what a public static-site/source audit can establish. The deployment status
above records the subsequent production work. No real form deliveries or
binary-download/signature tests were performed.

References: [Cloudflare Worker Routes](https://developers.cloudflare.com/workers/configuration/routing/routes/),
[Cloudflare static assets](https://developers.cloudflare.com/workers/static-assets/),
[MDN Content Security Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy),
[EmailJS abuse controls](https://www.emailjs.com/docs/faq/does-emailjs-expose-my-account-to-spam/),
[EmailJS SDK options](https://www.emailjs.com/docs/sdk/options/).
