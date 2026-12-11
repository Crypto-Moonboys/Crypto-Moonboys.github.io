# Telegram support cases

[My Moonboy](https://cryptomoonboys.com/my-moonboy.html) is the website's single bug-report form. Sign in with Telegram and open **Submit a bug** under **Mission overview**. Include the page, steps to reproduce, expected result and what happened. Community Wiki report links open the same form and prefill the source Wiki page after sign-in. This handoff adds no new repair scope. Open `@WIKICOMSBOT` and tap **Start** so it can send private updates. Keep credentials and wallet recovery phrases out of reports.

Community members can also send `/report` with the page and details in a private chat with `@WIKICOMSBOT`. The bot checks group membership for that route. The website form uses a verified Telegram session and submits to `POST /support/bug-report`. Both routes use the support case queue.

## From report to live fix

Private Ask SPARKY can use the same queue with a dedicated `BRAIN_OWNER_DISPATCH_TOKEN` on both Workers. Its owner-only controls can submit an owner report, inspect a case, request investigation or approve its exact proposed repair. A report submitted through SPARKY waits for approval of the proposed repair even when Doctor Auto is on. Telegram remains the approval path for merges and mode changes. The owner console credential cannot poll the collector queue or submit repair status.

| Step | What happens |
| --- | --- |
| Investigate | Brain picks up website reports automatically. Telegram `/report` cases can be sent to Brain with **Look into it**. |
| Ask for more detail | If Brain cannot propose a supported website fix, the bot can ask for reproduction steps and then for device, browser or visible error details. The reporter replies using the case's `/bugdetails` command. If both rounds leave no supported fix, the case closes and the admin is notified. |
| Approve the fix | For a player report, only the owner can tap **Approve fix** or send `FIX #case revision`. This queues the proposed fix and file scope. The owner can also request another review with `/review <case> <question>` or decline the case. |
| Review and merge | Doctor validates the repair in isolation and opens a PR. The configured Codex, Brain and GitHub checks still apply. Player reports require an explicit owner decision for the exact PR head and base. **Approve merge** approves that commit. **Approve + rollback**, when offered, also authorizes a checked revert if live review finds a regression. A revised commit needs fresh checks and approval. |
| Verify and notify | A GitHub merge or green deployment job alone does not mark a player report fixed. The Worker can close a matching community website report on Doctor's exact-commit live review pass. The owner can also use `/resolved <case>` after confirming the merged change is live and working. |

Standing Doctor Auto applies to eligible reports from the configured owner account. In the private bot chat, send `/doctor` and tap **Enable Doctor Auto**. Use `/doctorstop` to pause and `/doctorwakeup` to resume. Standing Auto can skip individual fix and merge approval for eligible owner reports while keeping validation and review gates. Player reports still need both decisions. The Worker rejects stale standing approvals for player reports.

Three consecutive website reports closed without a confirmed fix pause that reporter's submissions through the website and `/report`. The bot alerts the admin and directs the user to DM the admin through GKniftyHEADS. The owner can restore reporting in private with `/unblock telegram @username` or the Telegram user ID from the alert.

Brain treats report text as evidence. The repair allowlist covers scoped changes to existing game UI and art-builder files. Account access, security, rewards, scoring and custody issues go to the owner. Reporting a Wiki page does not authorize editorial or canon changes.

## Release and operational checks

- Apply the checked-in `wikicoms` migrations in order using the [Worker release procedure](../workers/moonboys-api/README.md). Migration `133` introduced support cases, `134` added case merge approval, `137–139` added shared Doctor approvals and release tracking, `140` added standing Auto, and `141` added website follow-ups and reporting pauses.
- Keep `SUPPORT_CASES_ENABLED`, the numeric `SUPPORT_OWNER_TELEGRAM_ID`, the Worker secret `SUPPORT_BRAIN_TOKEN`, and the shared Doctor approval configuration aligned with the VPS. The owner needs an existing private chat with the bot. The Brain service polls the support case queue through its authenticated internal route.
- [#2388](https://github.com/Crypto-Moonboys/Crypto-Moonboys.github.io/pull/2388) added the form and follow-ups. [#2389](https://github.com/Crypto-Moonboys/Crypto-Moonboys.github.io/pull/2389) restricted standing merge approval to owner reports and required a Worker deploy with no new migration. [#2390](https://github.com/Crypto-Moonboys/Crypto-Moonboys.github.io/pull/2390) routed Community Wiki links through the existing form.
- Check the deployed Worker version, applied D1 migrations and Pages status separately. To verify behavior end to end, submit a signed-in player report and confirm the private receipt, owner approval prompts and delivered outcome. Refer to the [Brain VPS runbook](https://github.com/HODLKONG64/the-brain/blob/main/support-ops/README.md#shared-doctor-approval-and-vps-rollout) and [Doctor release notes](https://github.com/HODLKONG64/THEY-CALL-ME-THE-DADDY/blob/main/README.md#website-support-and-ci-tracking) for service operations.

## SAM Wiki drafts

HAY-MUM forwards validated editorial payloads through `/internal/sam-wiki-drafts`.
Set a separate `SAM_WIKI_DRAFT_TOKEN` on the Worker and in HAY-MUM Actions.
The intake credential can only submit drafts. The Brain service uses the existing
support credential to deliver notices and track work.

The owner receives the section excerpt, GitHub PR and reviewed revision in a
private WikicomsBot chat. **Edit** asks for instructions and starts a new Codex
review. **Merge** is available after Codex clears that revision and still needs
GitHub's required checks. **Leave** pauses the case. **Close** closes the linked
PR. If website main advances, SAM refreshes the proposed PR when the target page
is unchanged. The refreshed commit requires Codex and owner approval again. New
routes require an entry in the owner-approved Wiki publication register.
Changes to owned canon prose also use the website's existing GitHub approval
label. First Witness and NFT specialist pages use their dedicated review paths.

Apply migration `135_sam_wiki_drafts.sql` and deploy the reviewed Worker through
the normal release process. Set `SAM_WIKI_DRAFTS_ENABLED=true` only after the
Brain's separate SAM editorial timer is configured. The support repair queue
continues to use its original route.

### Test private Telegram delivery

After the Worker release, run **SAM Draft-Only Crawl** on HAY-MUM's `main`
with **Send a private Telegram delivery test** checked. The real D1 queue and
Brain timer deliver a single labelled message to the configured owner.
The Actions job waits for Telegram to acknowledge the send. The test has no
publication controls and does not create a Wiki PR or run the crawler.
A timeout means delivery was unconfirmed during the four-minute wait.
