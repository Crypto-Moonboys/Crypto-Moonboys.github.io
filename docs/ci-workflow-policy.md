# CI workflow policy — GK-approved lightweight operation

**Project phase:** the main build is complete; work now is bug fixing and pre-live testing, not continuing speculative development. Anti-drift is enforced by written instructions and scoped PR review, not heavyweight automatic Action queues.

**Decision (27 October 2026):** eliminate routine automatic GitHub Actions checks so a small image/page/text change does not queue long, unrelated suites. Agents remain responsible for checking their own work and disclosing risks. This change controls triggers, **not** whether a feature is tested when material.

## Mandatory protected-area contract

The path-to-check mapping is maintained in [the protected areas compliance checklist](protected-areas-checklist.md). It applies even when GitHub Actions are disabled, manual, unavailable, or intentionally not dispatched. Agents must run the focused checks for every matching protected area and disclose omissions and remaining risk in the PR. Manual-only means **no automatic queue**, not **no testing**.

## What runs automatically

- `.github/workflows/pages.yml` still publishes merged `main` to GitHub Pages (or may be run manually). It **must** retain the NBG course-to-Worker compatibility check before publishing. A failed gate means the new client is not live. Deploy a version-compatible leaderboard Worker first, then rerun Pages.
- `.github/workflows/update-site-feeds.yml` and `.github/workflows/verified-graph-refresh.yml` keep their intended scheduled content/data refreshes. They are operations, not a check required for every PR. They can be reviewed separately if GK wants to discontinue refreshes.
- `.github/workflows/runtime-image-derivatives.yml` is the GK-approved narrow image generator. It runs only for repository-owner pushes to non-production branches and only when a convention master, runtime manifest or pipeline file changes. It may commit declared runtime WebPs and lock state back to that branch. It is not permission to run broad CI, write `main`, merge, publish or deploy.
- `.github/workflows/runtime-image-policy.yml` is the GK-approved mandatory image guard. Its stable **Runtime Image Policy** job runs on every PR so branch rules can require it; unrelated changes pass before installing dependencies. Raster or pipeline changes receive naming, registration, derivative-lock and focused test enforcement. Human/admin direct pushes to `main` are prohibited by the matching ruleset with no human bypass.
- Community Wiki member publication uses automated ownership and file-scope validation and waits for the existing required Runtime Image Policy check. This policy applies to member edits targeting the `community-wiki` source branch and their generated website PRs.
- Other validation, proof, browser and Moonpet-health workflows are **manual dispatch only**. Moonpet health monitoring will **not run periodically** under this policy; operators must review production health manually until a separately approved monitor is reintroduced.

## Manual Cloudflare API Worker release

The **Cloudflare PR validation and release** workflow runs only when started from Actions. Merging a PR leaves the currently deployed `moonboys-api` Worker serving traffic. For an approved Worker release, run the workflow from `main` with `validate`, the PR number and its exact head SHA. After merge, run it with `release`, the PR number, the exact main SHA and the successful validation run ID. The protected `cloudflare-production` environment and explicit D1 approval still apply. The separate Pages workflow publishes website changes.

## Agents: no drift, fast changes

1. Read `AGENTS.md`, `AGENT_EDITING_RULES.md`, relevant product specs and canon policy. Preserve existing contracts, gameplay semantics, identifiers, URLs, user accounts and approved lore.
2. Inspect the exact current `main` and affected files. Do not regenerate unrelated artwork, rewrite other systems or change score/reward verification for a cosmetic patch.
3. Make narrowly scoped edits on a branch. For a single asset/image/CSS/page change, check the file, path and references; avoid Playwright, D1, and Worker suites unless the change affects them.
4. For substantial gameplay, authentication, Worker, schema or replay changes, run **targeted local checks** or dispatch the relevant manual Actions job. Record failures honestly; manual workflows do not imply tests are unnecessary.
5. Do not merge or deploy without GK's explicit approval. Describe deployment order, migrations and known blockers. Keep Pages Worker compatibility and production safety checks; do not bypass anti-cheat, replay, provenance or required permissions.
6. For PRs, give a concise summary: changed files, behavior, tests actually performed, tests not performed, risks, deploy notes and GK approval pending.
7. Do not re-enable `push`, `pull_request`, `workflow_run` or `schedule` for validation workflows without GK's explicit approval. Automatic *publishing* and scheduled content generation are distinct from validation.

## Manual full Linux test suite — no skipped domains

Run focused checks by default on every type of PR. When GK requests comprehensive validation, open
**Actions → Full Linux Test Suite → Run workflow**, choose `main` (or an
intended feature branch) and click **Run workflow**. This is a separate
`workflow_dispatch`-only workflow at
`.github/workflows/full-linux-test-suite.yml`. It does **not** run
automatically on pushes, PRs or schedules and does not deploy Pages,
Workers, or D1 migrations.

It runs the **entire existing domain runners**, unconditionally and
in parallel on Ubuntu 24.04 / Node 22:

- Wiki/canon: `npm run ci:wiki` (includes Linux `/proc/self/fd` and symlink checks)
- Worker/API: `npm run ci:worker-api` (including TAG RUN draw/payout tests)
- Arcade: `npm run ci:arcade` (hydrates the Invaders ship asset)
- WAX: `npm run ci:wax`
- Visual/browser: `npm run ci:visual` (installs Chromium first)

No changed-file scope classifier can skip these five domains. Matrix
`fail-fast: false` lets all domains finish even if one fails. The final
**All five domains must pass** job fails if any matrix job failed, was
cancelled, or skipped. A green final job means all five domain jobs
succeeded for the shown commit; it does **not** verify live blockchain
transactions, production API health, or deployment readiness.

The lightweight **CI** workflow remains intentionally change-scoped,
so its green status by itself does **not** prove every domain ran. This
full-suite workflow is the unambiguous option when such proof is needed.
A full-suite run can expose unrelated pre-existing defects; don't
disable tests or security gates to make it green.

## Operational cautions

- GitHub branch protection/rulesets can still require named checks even if workflows are manual-only. If merges are blocked by **Expected — Waiting for status**, GK must adjust required status checks in repository settings; automation cannot truthfully substitute a pass.
- `workflow_dispatch` is available under **Actions → select workflow → Run workflow**. The broad CI and graph workflows accept an optional generated-graph PR number; leave it empty for an ordinary branch run. Some workflows require other inputs. Rerun a specific test on demand, rather than running all workflows.
- A GitHub Pages deployment gate failure is **not** a CI test failure; it indicates a real deployment prerequisite. In particular, NBG London course v6 requires the live leaderboard Worker to advertise support for v6 and required auth/D1/KV availability.
- The separate Moonpet production health probe recently failed on `/deployment-info` HTTP 503. Disabling the schedule does **not** repair the endpoint or prove gameplay health. Track incident #1648 separately.
- The repo's version-tagged production Worker deployment helper is `scripts/deploy-worker-with-provenance.mjs`. Do not replace its provenance mechanism with an untagged deploy just for speed.

## Restore checks when needed

To reintroduce automatic checks, obtain GK approval for a specific check, exact path filter, events, estimated runtime and operational owner. Prefer a narrow 1–2-minute check rather than blanket suites. Never make broad CI a hidden dependency of an image update.
