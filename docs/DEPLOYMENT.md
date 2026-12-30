# Web deployment

Where the browser version of Trinket is hosted today, what that host cannot do,
and the options for changing it. This is a plan, written on 25 December 2026.
Nothing below the first section has been built, and the choice between the
options is still open (see [Open decisions](#open-decisions)).

## What is live today

- The site is at <https://owenpkent.github.io/trinket/>, on GitHub Pages.
- [`.github/workflows/pages.yml`](../.github/workflows/pages.yml) builds and
  publishes it on every push to `main` that touches the app. Documentation,
  `src-tauri/` and `run.py` are skipped. A run takes about 40 seconds. It can
  also be started by hand from the Actions tab, which is the way to publish a
  change to the icons alone: the site's favicons are read from
  `src-tauri/icons/`, and a push that touches nothing else is skipped.
- Two pushes close together queue and both finish: the workflow never cancels a
  running deploy. Only one can wait, though, so a third push while the second
  is still waiting takes its place, and the second is never published on its
  own. A failed build publishes nothing, so the previous version stays up.
- Publishing is not gated on CI. The workflow starts on the push itself, so
  whatever protects `main` is what protects the site.

## What the build needs from a host

Very little, which is why every option below is open.

- `npm run build` writes a fully static `dist/`: about 200 KB of JavaScript and
  9 KB of CSS before compression, plus about 1 MB of source maps.
- `dist/` also holds `LICENSE.txt` and `NOTICE.txt`, written by
  `vite.config.ts` from the root files. A host has to publish them with the app,
  and CI fails if either is missing or differs from its original.
- Routes are in the URL hash (`#/<toy-id>`), so no rewrite or fallback rule is
  needed.
- `vite.config.ts` sets a relative `base`, so the same build runs at a domain
  root or under a subpath.
- There is no server side. What the site remembers for a visitor (the toy that
  was open, each toy's settings and its panel, and whether sound is on) is in `localStorage` under keys
  that start `trinket:`, and belongs to the address. A picture saved with Save
  picture is an ordinary download and does not.

## Gaps

1. **A pull request cannot be looked at without checking it out.** The
   repository's own rule is that types compiling is not evidence a toy looks
   right. A preview URL on each pull request would make looking a single click.
2. **The origin is shared.** `owenpkent.github.io` also serves orrery,
   openmouse, rehab_robo and ACE-Step-1.5. The `trinket:` prefix stops keys
   colliding, but the README's advice to "clear the site data" clears all of
   those sites together, and any page on that origin can read Trinket's
   storage.
3. **No control over response headers.** Pages serves every file with
   `Cache-Control: max-age=600` (measured on 25 December 2026), including the
   content-hashed files under `assets/` that could be cached for a year. It
   cannot send a Content-Security-Policy either. The desktop window already
   runs under one, set in `src-tauri/tauri.conf.json`.
4. **Not installable, and no offline use.** These are two things. A web
   manifest makes the site installable. Opening it again with no connection
   needs a service worker that keeps the page, its scripts and its styles, and
   a rule for when to replace them. There is neither.

Gap 2 has a deadline the others do not. Changing origin resets every visitor's
remembered toy and settings, because `localStorage` does not follow a redirect.
Pictures already downloaded are untouched. The move costs least while the
audience is small.

## Options

|                          | A. Polish Pages    | B. Cloudflare       | C. Netlify               | D. Pages plus previews    |
| ------------------------ | ------------------ | ------------------- | ------------------------ | ------------------------- |
| Production host          | GitHub Pages       | Cloudflare Workers  | Netlify                  | GitHub Pages              |
| Preview per pull request | No                 | Yes                 | Yes                      | Yes, from the second host |
| Own origin               | Only with a domain | Yes                 | Yes                      | No                        |
| Cache and CSP headers    | No                 | Yes, `_headers`     | Yes, `_headers`          | No                        |
| Limit that matters       | None               | 3,000 build minutes | About 20 deploys a month | None on production        |
| Access to the repository | Built in           | GitHub App          | GitHub App               | GitHub App                |
| Pipelines to keep        | One                | One, plus a stub    | One, plus a stub         | Two                       |

### A. Polish GitHub Pages

Stay put. Add a web manifest, set the repository's homepage URL, and attach a
custom domain if one is bought. About an hour of work and no new service.
It closes the installable half of gap 4, and gap 2 only with a domain. Gaps 1
and 3 stay, and so does offline use: an installed copy still will not open
without a connection. That half is left open under every option here (see step
6 below).

### B. Cloudflare

Serve `dist/` as Workers static assets, built by Workers Builds through
Cloudflare's GitHub App.

- Requests for static assets are free and unlimited on the free plan.
- The free plan allows 3,000 build minutes a month, one build at a time, and
  20 minutes per build. At under a minute per build that is not a real limit.
- Branches other than the production branch get a preview build, and Cloudflare
  comments on the pull request. A preview has its own hostname
  (`<preview-name>-<worker-name>.<subdomain>.workers.dev`), so code on a branch
  cannot read the storage of the live site.
- A `_headers` file in the asset directory sets Cache-Control and
  Content-Security-Policy. Up to 100 rules.
- A custom domain needs its DNS zone on Cloudflare. Without one, the
  `workers.dev` hostname is still an origin of Trinket's own.

Costs: a second account to depend on, the one-time settings reset, and a
redirect stub to keep at the old address.

### C. Netlify

Technically equal to B for this site: previews on pull requests, a `_headers`
file, its own origin. The free plan is the problem.

- An account created on or after 4 September 2025 gets 300 credits a month.
- Each production deploy costs 15 credits. Bandwidth costs 20 credits per GB
  and requests 2 credits per 10,000.
- When the credits run out, every site on the account is paused until the next
  cycle. The free plan cannot buy more.
- That is 20 production deploys a month at most, reached only with no visitors
  at all, since traffic spends the same credits. `main` was published three
  times on 24 December 2026 alone.
- Deploy Previews and branch deploys cost nothing to build.
- An account created before 4 September 2025 may still be on the legacy free
  plan: 100 GB of bandwidth and 300 build minutes a month, with no charge per
  deploy. Read the plan on the account's own billing page before counting on
  it. Its age alone does not settle it.

So Netlify suits production only on a legacy account, or if production is
published from tagged releases and not from every push.

Since 16 November 2026, a Deploy Preview from a fork, opened by someone outside
the team, waits for a team member's approval before it builds.

### D. Pages for production, a second host for previews only

Leave the live site alone and connect Cloudflare or Netlify only to build
branches. It closes gap 1 and nothing else, and leaves two pipelines that must
build the same way. Netlify fits here, since its previews are free to build.

### An extra channel: itch.io

An HTML5 upload of `dist/` to itch.io would put Trinket in front of people who
browse for toys. It is a second place to publish, not a replacement, and it
works with any option above.

## Recommendation

**B, Cloudflare.** It closes gaps 1, 2 and 3 with one pipeline, it has no
limit this project would reach, and the change of origin will never be cheaper
than it is now. Choose D with Netlify if the only thing wanted is previews and
the live address must not move.

## Steps for B

Each step can be checked before the next, and nothing changes for visitors
until step 5.

1. **Choose the address.** A custom domain or the `workers.dev` hostname.
   Every later step names it.
2. **Add the configuration to the repository.** A `wrangler.jsonc` that points
   static assets at `dist/`, and a `public/_headers` file with two rules:
   a year-long immutable cache for `/assets/*`, and for everything the same
   Content-Security-Policy the desktop window uses. The policy is already
   proven on this bundle, including Save picture, which needs `blob:`. Add a
   test that the two policies match, so they cannot drift apart.
3. **Connect the repository.** Install the Cloudflare Workers and Pages GitHub
   App on this repository only. Production branch `main`, build command
   `npm ci && npm run build`, preview builds on for other branches. A new
   project's defaults are the ones wanted: `npx wrangler deploy` for the
   production branch and `npx wrangler preview` for the others, which makes the
   preview and its address. Check that both read so.
4. **Check a preview.** Open a pull request and confirm the comment arrives.
   Open the preview, play a toy, save a picture, and read the headers with
   `curl -sI`. Open a harmless pull request from a fork to learn whether it
   builds, whether it waits for approval, and whether its address serves that
   commit. Until then, promise a preview only for branches of this repository.
5. **Cut over.** Change `og:url` and `og:image` in `index.html`, the two links
   in the README, and the repository's homepage URL. Change `pages.yml` to
   publish a redirect stub as `index.html`, beside the files of the last build
   and not in place of them (see below).
6. **Then the manifest.** Add a web manifest once the address is final, which
   makes the site installable and no more. Offline use is a separate decision:
   it needs a service worker, a rule for replacing what it keeps, and a check
   made with the network off and the browser's own cache out of the way. One
   registered at an address that later moves keeps serving its old cache, so it
   waits for the final address too.

The stub in step 5 must carry the hash across, or every shared link to a toy
lands on the shelf. GitHub Pages cannot send a real redirect, so the stub is a
script that calls `location.replace` with the new address and the current hash,
with a plain link for anyone without scripts.

The stub goes out beside the last build's `assets/`, and they stay for at
least a day. Pages lets a browser keep `index.html` for ten minutes, and a
browser that kept the old one will ask only for the scripts that page names.
With those gone it shows a blank page and never reaches the stub. A reviewer
reproduced this on a local copy: the page came back the moment the old files
did.

To undo the move, revert the stub commit: the Pages site comes back as it was.
The same ten minutes run the other way, so a browser that kept the stub goes on
redirecting until it asks again. Keep the new address serving for at least a
day after undoing the move. Try both directions in a browser that has been to
the site and in one that has not, before taking either side down. To undo a bad
release on Cloudflare, roll back to the previous version there.

Carrying saved settings across is possible (the stub could read the `trinket:`
keys and pass them in the URL) but it means the shell must accept settings from
a link, which anyone could then craft. Not worth it for the audience today.

## Open decisions

1. Which option. Recommended: B.
2. Whether to buy a domain, and under which name.
3. Whether there is a Netlify account still on the legacy plan, which would
   put C back on the table.

## Not verified

- Whether Workers Builds builds pull requests that come from forks.
  Cloudflare's documentation does not say. Step 4 settles it.
- Whether the wanted `workers.dev` subdomain or domain name is free.
- Whether a custom domain needs a paid Cloudflare plan. The documentation lists
  no plan restriction.
- The cutover itself. The stub and the overlap in step 5 come from a local
  copy served with Pages' cache lifetime. Nothing has been deployed.

## Sources

Read on 25 December 2026.

- Cloudflare: [static assets billing and limits](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/),
  [Workers Builds limits and pricing](https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/),
  [GitHub integration](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/github-integration/),
  [build configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/),
  [build branches](https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/),
  [previews](https://developers.cloudflare.com/workers/previews/),
  [headers](https://developers.cloudflare.com/workers/static-assets/headers/),
  [custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).
- Netlify: [how credits work](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/),
  [credit-based plans](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/),
  [legacy plans](https://docs.netlify.com/manage/billing/billing-for-legacy-plans/legacy-pricing-plans/),
  [fork previews need approval](https://www.netlify.com/changelog/2026-11-16-untrusted-deploys-policy/).
