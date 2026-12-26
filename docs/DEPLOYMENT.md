# Web deployment

Where the browser version of Trinket is hosted today, what that host cannot do,
and the options for changing it. This is a plan, written on 25 December 2026.
Nothing below the first section has been built, and the choice between the
options is still open (see [Open decisions](#open-decisions)).

## What is live today

- The site is at <https://owenpkent.github.io/trinket/>, on GitHub Pages.
- [`.github/workflows/pages.yml`](../.github/workflows/pages.yml) builds and
  publishes it on every push to `main` that touches the app. Documentation,
  `src-tauri/` and `run.py` are skipped. A run takes about 40 seconds.
- Two pushes close together queue and both finish: the workflow never cancels a
  running deploy. A failed build publishes nothing, so the previous version
  stays up.
- Publishing is not gated on CI. The workflow starts on the push itself, so
  whatever protects `main` is what protects the site.

## What the build needs from a host

Very little, which is why every option below is open.

- `npm run build` writes a fully static `dist/`: about 200 KB of JavaScript and
  9 KB of CSS before compression, plus about 1 MB of source maps.
- Routes are in the URL hash (`#/<toy-id>`), so no rewrite or fallback rule is
  needed.
- `vite.config.ts` sets a relative `base`, so the same build runs at a domain
  root or under a subpath.
- There is no server side. Everything a visitor saves is in `localStorage`
  under keys that start `trinket:`.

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
4. **Not installable, and no offline use.** There is no web manifest and no
   service worker.

Gap 2 has a deadline the others do not. Changing origin resets every visitor's
saved toys and settings, because `localStorage` does not follow a redirect. The
move costs least while the audience is small.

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
It closes gap 4, and gap 2 only with a domain. Gaps 1 and 3 stay.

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
- That is 20 production deploys a month with no visitors at all. `main` was
  published three times on 24 December 2026 alone.
- Deploy Previews and branch deploys cost nothing to build.
- An account created before 4 September 2025 keeps the legacy free plan:
  100 GB of bandwidth and 300 build minutes a month, with no charge per deploy.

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
   `npm ci && npm run build`, preview builds on for other branches.
4. **Check a preview.** Open a pull request and confirm the comment arrives.
   Open the preview, play a toy, save a picture, and read the headers with
   `curl -sI`. Open a pull request from a fork to learn whether it builds.
5. **Cut over.** Change `og:url` and `og:image` in `index.html`, the two links
   in the README, and the repository's homepage URL. Change `pages.yml` to
   publish a one-file redirect stub in place of `dist/`.
6. **Then the manifest.** Add a web manifest once the address is final. Decide
   on a service worker separately: one registered at an address that later
   moves keeps serving its old cache.

The stub in step 5 must carry the hash across, or every shared link to a toy
lands on the shelf. GitHub Pages cannot send a real redirect, so the stub is a
script that calls `location.replace` with the new address and the current hash,
with a plain link for anyone without scripts.

To undo the move, revert the stub commit: the Pages site comes back as it was.
To undo a bad release on Cloudflare, roll back to the previous version there.

Carrying saved settings across is possible (the stub could read the `trinket:`
keys and pass them in the URL) but it means the shell must accept settings from
a link, which anyone could then craft. Not worth it for the audience today.

## Open decisions

1. Which option. Recommended: B.
2. Whether to buy a domain, and under which name.
3. Whether a Netlify account from before September 2025 exists, which would
   put C back on the table.

## Not verified

- Whether Workers Builds builds pull requests that come from forks.
  Cloudflare's documentation does not say. Step 4 settles it.
- Whether the wanted `workers.dev` subdomain or domain name is free.
- Whether a custom domain needs a paid Cloudflare plan. The documentation lists
  no plan restriction.
- The exact preview command. The GitHub integration page says a preview URL is
  given for builds that run `wrangler preview`; read the current page when
  doing step 3.

## Sources

Read on 25 December 2026.

- Cloudflare: [static assets billing and limits](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/),
  [Workers Builds limits and pricing](https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/),
  [GitHub integration](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/github-integration/),
  [previews](https://developers.cloudflare.com/workers/previews/),
  [headers](https://developers.cloudflare.com/workers/static-assets/headers/),
  [custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).
- Netlify: [how credits work](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/),
  [credit-based plans](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/),
  [legacy plans](https://docs.netlify.com/manage/billing/billing-for-legacy-plans/legacy-pricing-plans/),
  [fork previews need approval](https://www.netlify.com/changelog/2026-11-16-untrusted-deploys-policy/).
