# Crypto Moonboys

> **Agent and protected-area policy:** Before work, read [AGENTS.md](AGENTS.md), [the protected areas compliance checklist](docs/protected-areas-checklist.md), and [the CI workflow policy](docs/ci-workflow-policy.md). Routine validation workflows are manual-only, but protected contracts and their focused checks remain mandatory. Every PR must report what ran, what did not run, and why. GitHub Pages deployment and its Worker compatibility safety gate remain separate.

## Current fictional canon — GK direction, 16 November 2026

Crypto Moonboys is both the Graffiti Kings creator brand and the cast of a shared fantasy world. Real people can create and play characters as performers play roles in a film; fictional acts and family histories do not establish real biography.

- **Two main market factions:** All City Bulls (AllCity Bulls) and Nomad Bears (also written Nomad Bares). Crypto rules their world.
- **Market protection:** the Bitcoin Kid Army shadows members of both factions 24/7 as undercover guards. It is an army for the crypto market, not a GK street faction.
- **Command:** Alfie “The Bitcoin KiD” Blaze leads that Army and takes orders only from GKniftyHEADS, the underworld good guys above the two market factions and the remaining 37 GK factions. The political structure is **1 + 2 + 37 = 40**.
- **United underworld army:** HODL Warriors are formed from members of all GK factions when a larger army is needed. They are not a faction; members retain their faction identities.
- **Distinct city order:** every HODL Warrior aspires to become a HODL X Warrior of Block Topia, under Queen Sarah P-fly and her Crypto Moongirls army. Aspiration does not award the title or complete the Games.
- **Distinct generations and service:** Bitcoin X Kids are the engineered generation inside the city. Some escape and join Alfie’s outside Army; birth, community and enlistment remain different relationships.
- **Open conflict:** the forces face NULL THE PROPHET alongside other threats. The public Year 3008 Final Fork remains unresolved.

The inherited forty-reading cultural register includes Army and royal traditions; it is not an exact political seat list. Keep existing named cultures and approved histories without inventing replacements or counting service units as factions. The nine First Witness Books remain intact.

**Start with [the canon index](brand-canon/README.md).** It maps the policy, master bible, approval ledger, machine-readable locks, source evidence and owning public pages. The detailed decision is `GK-20261116-MARKET-FACTIONS-COMMAND` in `brand-canon/reconciliation-decisions.json`.

The real-world qualifying-1/1 creator-builder use of “HODL Warrior” remains governed by published terms. It is distinct from fictional military membership; this canon update grants no new ownership, licence, runtime entitlement or automatic canon approval.

## Current mission — 24 October 2026

**One universe. Your IP or ours. Build connected worlds together.**

Both routes build creator-owned worlds within the Crypto Moonboys universe: develop a GK Moonboy or Flygirl sub-world, or bring your own IP and develop its unique lore and connections to the shared universe. SWARMSY is the creator and storyteller helping develop characters, stories and links between worlds, with creators directing and approving their work.

The existing-IP route joins the same universe; it is not a separate route for unrelated projects. A Moonboy, NFT or Arcade progression is optional for creators bringing their own IP. Both routes can begin through the public AI Creator Studio; the SWARMSY PC beta remains an optional separate installation.

Creators retain their own IP and the rights they bring; GK character use follows the published creator licence. A story connection does not transfer ownership or automatically make new lore official canon. Shared-world publication and canon inclusion follow community review. This mission does not imply automatic publishing, private-workspace sync or an always-on hosted AI.

Crypto Moonboys is the Graffiti Kings creator umbrella: a public cultural world for helping people build identity, visibility, community, ownership, momentum and lasting creative presence.

It carries more than 40 years of Graffiti Kings street culture into a connected creator movement using modern AI, community systems, public knowledge, games, optional blockchain ownership and creator-led worldbuilding.

Crypto Moonboys is **not a game, NFT project, wiki, token project or chatbot**. Those are tools and layers inside the wider system.

> **The user provides the spark. SPARKY carries the real score. Intelligence expands the possibilities. Memory protects the direction. Community helps turn it into culture.**

Telegram website login uses verified OIDC identity and revocable sessions to restore existing accounts without a bot command. Mini App `initData` and `/gklink` remain supported. The production feature flag is enabled in the activation PR; website login becomes available only after its merged configuration is deployed to moonboys-api and real-provider/account-preservation smoke tests pass. See [the authentication audit and deployment guide](docs/telegram-website-login.md).

## Read This First

This README is the top-level repository guide for current product/brand truth and the public website’s relationship with the optional SWARMSY PC application. Fiction follows GK’s explicit approved decisions and the separate canon policy/index above; a product rule must not erase the fictional cast.

### Website chat, Creator Studio and SWARMSY PC

- **Use AI on the website:** [SPARKY Creator Studio](https://cryptomoonboys.com/ai-user.html) offers a copyable SPARKY campaign starter and a public Markdown brief for the visitor's chosen browser AI. Copy the starter into your chosen AI; the portable Studio works without signing in with Telegram. AI features and access depend on the service and account the visitor chooses.
- **Chat with SPARKY on the website:** [SWARMSY](https://cryptomoonboys.com/swarmsy.html) uses the dedicated faction SWARMSY service after Telegram sign-in. The web chat supports manual SPARKY drafts and planning, with published canon lookup and links. Availability depends on that service and its configured model.
- **Use SWARMSY on a PC:** [SWARMSY-Ai](https://github.com/Crypto-Moonboys/SWARMSY-Ai) is a separate **beta desktop/local application** built on an AnythingLLM fork, with the SPARKY project guide, local-model support and optional configured model-provider APIs. Users must install/run it themselves; API providers may charge. Source code and build workflows do not imply that an installer or hosted service is currently available.
- **Keep project continuity manually:** the public campaign brief asks the chosen AI to organise editable project files when its tools allow; the user brings those files back in a later chat. The previous browser memory editor has been removed from the public page. A compatible SWARMSY PC build can still import/export the separate `sparky-creator-memory` v1 format. There is **no automatic account sync** between browser AI sessions and private SWARMSY workspaces.
- **Retired website chatbot:** `/sparky.html` redirects to `/ai-user.html`. The old chat used the legacy NPC bridge. **The legacy Cloudflare Worker `/public/npc-chat` route has not yet been disabled;** its secure retirement requires a separate dependency review and Worker deployment. Telegram login, the WIKICOMSBOT and game systems remain separate.
- **Navigation rule:** links inviting a visitor to **start creating with AI now** must open `/ai-user.html`. Links describing, installing or building the **optional PC app** must open `/swarmsy.html` or its GitHub repository. No page may describe the PC app as free hosted 24/7 AI or a public website chat.



The complete model is:

- **Graffiti Kings** — the cultural origin and real-world foundation.
- **Crypto Moonboys** — the public creator umbrella, community, knowledge world and shared cultural network.
- **SWARMSY PC beta** — the optional locally run creator operating environment, distinct from the website and the public AI starter.
- **AnythingLLM** — the general intelligence, retrieval and advanced workspace foundation beneath SWARMSY.
- **SPARKY** — the in-app guide/project-context manager in SWARMSY; the website offers a portable campaign brief for browser AI, separate from the PC process.
- **Selected AI provider** — the local or API-backed reasoning engine helping SPARKY think.
- **Starter Wiki Packs** — small situational guides that keep SPARKY focused, responsible and aware that the user may be preparing to act.
- **User-grown project intelligence** — the user’s developing rules, documents, laws, sources, contacts, proof, methods and experience.
- **Memory Locks** — approved truths and decisions protected from silent drift.
- **Proof Review** — the discipline separating ideas, proposals, completed work and supported public claims.
- **The public Wiki** — shared history, knowledge, creator worlds, verified cases, practical guidance and approved canon.
- **Factions and Battle Chamber** — crews, missions, public activity, proof and collective momentum.
- **Arcade, XP and Block Topia** — optional participation, progression and playable layers.
- **Moonboys and qualifying 1/1 identities** — optional character-led identity and ownership routes.

The public world and private creator system are separate but connected:

> **Crypto Moonboys is where the movement, community and public record live. Its website offers a portable starter for creator projects in the visitor's chosen browser AI; the optional SWARMSY PC beta offers local or API-backed project continuity for users who install it.**

## Cultural Succession

The Moonboys are the new generation of Graffiti Kings identities inside the Web3 and blockchain world.

GKniftyHEADS is the primary foundation and leading Moonboy identity architecture. Other Moonboy factions remain connected to and led through OG Graffiti Kings artists and the wider GK cultural network.

This is not a collection-first idea. It is cultural succession:

- a graffiti tag becomes identity;
- a crew becomes a faction;
- a public wall becomes a public signal;
- repetition becomes recognition;
- reputation comes from showing up;
- a character becomes a creator world;
- the community becomes the amplification network.

The Moonboys carry Graffiti Kings culture forward without replacing the original street history.

## The Mission

The internet gave everyone a voice, but not everyone has an identity.

Many people can post, sell, create and launch but still struggle to answer:

- Who am I in public?
- What do I represent?
- Why should people remember me?
- How do I stand out?
- How do I turn one launch into sustained momentum?
- How do I build a community instead of temporary reach?
- How do I create an alter ego without losing ownership?
- How do I keep current without becoming generic content noise?

Crypto Moonboys exists to help people of any age or background:

- discover or strengthen who they are publicly;
- create a memorable message and visual signal;
- turn raw ideas into controlled creative action;
- work legally, safely and truthfully;
- build public proof and reputation;
- find collaborators and community;
- retain ownership of what they create;
- maintain momentum after the first burst of attention;
- develop products, stories, campaigns, businesses or creator worlds that can last.

Graffiti culture was substantially driven by young people, but creativity has no age limit. A teenager, parent, established artist, business owner, retired person or complete beginner can all start.

The cultural principle is:

> **Break the mould, not the law.**

The movement does not remove disruption. It redirects disruptive energy into legal murals, art, products, characters, stories, public campaigns, businesses, media, communities and owned cultural properties.

## The Human Outcome

The intended transformation is:

**Raw idea → identity → distinctive public signal → controlled exploration → approved direction → real action → evidence → reputation → community → ownership → opportunity → lasting cultural presence**

Success is not measured only by page views, chat volume, XP, wallets, NFT distribution or game scores.

Meaningful outcomes include:

- identities completed;
- projects approved and saved;
- legal creative work completed;
- permissions obtained;
- products or campaigns launched;
- portfolios published;
- proof reviewed;
- collaborations formed;
- paid opportunities created;
- creators remaining active after 30, 90 and 365 days.

## Two Valid Ways to Join

### Path 1 — Build a Moonboy Identity

This route is for users who want to create one or many original character-led identities inside the Crypto Moonboys universe.

A Moonboy is not merely an NFT, avatar or collectible image. It is an original creator identity that may become:

- a mascot or public alter ego;
- a logo and visual brand signal;
- a social, streaming or media identity;
- a clothing or streetwear identity;
- merchandise, stickers, prints or posters;
- product packaging or a product character;
- a comic, animation or storytelling property;
- a music, podcast or channel identity;
- a game character or playable-world identity;
- a website and community identity;
- one part of a connected family of creator characters.

The simplest public explanation is:

> **A Moonboy is a character identity you can build a brand, products, stories and community around.**

Canonical value chain:

**Moonboy character → recognisable identity → logo and visual system → content and storytelling → products and merchandise → website and channels → community → creator world → lasting cultural presence**

The intended progression route is:

**See what a Moonboy can become → choose the Moonboy route → link Telegram → choose a faction → complete tasks and quests → play the Arcade → earn server-backed XP and proof → qualify for active reward routes → keep, flip or burn where supported → build toward a qualifying 1/1 when live → become a HODL Warrior → build products, content, community and a creator world**

Core truth:

- A user may build around one Moonboy or several characters from different factions.
- Eligible free NFT drops belong to the progression route, but every drop route must state whether it is live, limited, paused, planned or coming soon.
- Earned NFTs may be kept, flipped or burned only through supported routes that are actually live.
- Burn routes may create new or rarer NFTs and ultimately lead toward a qualifying unique 1/1 where the published route is active.
- The Arcade is an onboarding and progression tool, not the mission.
- NFT drops, burns and evolution routes are optional artefacts and progression systems.
- Earlier drops, generic characters or progression assets must not be presented as granting qualifying 1/1 ownership rights.

### Path 2 — Bring Your Own IP into the Shared Universe

This route is for people who already have something real to build around, including artists, graffiti and street artists, musicians, writers, designers, filmmakers, photographers, tattoo artists, businesses, products, clothing brands, organisations, public personalities, existing alter egos and unfinished projects.

No Moonboy, NFT, faction, Arcade activity or blockchain knowledge is required.

The user keeps their existing name, face, business, product, art or alter ego and builds a world around it within the Crypto Moonboys universe, with its own lore and creator-approved story connections. They can begin free of any SWARMSY installation using the public AI Creator Studio, or optionally use a locally installed SWARMSY PC beta to:

- define identity and positioning;
- clarify what they represent;
- build a recognisable visual and verbal signal;
- develop story and creative direction;
- plan content, campaigns and launches;
- review proof and public claims;
- grow community and recognition;
- preserve approved decisions;
- maintain momentum after launch.

Canonical Path 2 shorthand:

**Your own IP → distinctive world and lore → SWARMSY-assisted story connections → community collaboration → approved shared-world publication → continued creation**

Path 2 must remain a credible and attractive route, not a footnote.

## Product Hierarchy

| Layer | Correct role |
|---|---|
| Crypto Moonboys | Public creator umbrella, onboarding world and shared cultural network |
| Graffiti Kings / GKniftyHEADS | Cultural foundation and primary Moonboy identity architecture |
| Moonboys and factions | Original creator identities and character worlds |
| AI Creator Studio (website) | Public AI creation starting point; copy starter for any browser AI, no SWARMSY server account or private record sync |
| SWARMSY PC beta | Optional separately installed private planning/workspace environment; local models or user-configured APIs |
| AnythingLLM | General intelligence, retrieval and advanced workspace foundation beneath SWARMSY |
| SPARKY | Permanent guide, operator and project-context manager |
| Wiki Packs | Minimum situational context and action awareness |
| Memory Locks / Proof Review | Approved continuity and claim discipline |
| Arcade and XP | Earned participation and progression route for Path 1 |
| NFT drops and burns | Optional artefacts, tradeable choices and evolution materials inside Path 1 |
| HODL Warriors | Builder army of qualifying 1/1 holders; not a selectable live faction |
| Wiki and SAM | Public memory, knowledge, creator worlds, approved canon and connected links |
| Battle Chamber | Public activity, missions, faction movement and proof layer |
| Block Topia | Gated playable world layer inside the wider umbrella |
| Lore | Shared worldbuilding and inspiration layer |

## Visual Communication Rule

Every major umbrella or Path 1 onboarding surface must visually answer:

1. **What is a Moonboy?**
2. **What can I build with it?**
3. **Why would I choose this route?**
4. **How do I earn or forge one?**

The homepage and primary onboarding pages must follow **desire before mechanics**:

1. Show multiple Moonboys with distinct personalities and faction identities.
2. Show that each Moonboy can become a recognisable creator or brand identity.
3. Show Moonboys applied to realistic outcomes.
4. State that the user may build around one Moonboy or several connected characters.
5. Only then explain Telegram, factions, tasks, Arcade play, XP, eligible drops, keep/flip/burn choices and the qualifying 1/1 route.

Wrong order:

**XP → NFT → burn → 1/1 → unexplained empire**

Correct order:

**See the identity → understand what it can become → want the outcome → learn how to enter and progress**

Approved visual examples include:

- Moonboy on a T-shirt, hoodie or jacket;
- Moonboy on a cap or accessory;
- Moonboy as product packaging or label art;
- Moonboy as a sticker, poster or print;
- Moonboy as a website or channel banner;
- Moonboy in a comic panel or story world;
- Moonboy as a game or animation character;
- Moonboy representing a creator community or business;
- several Moonboys forming a wider character universe.

A character image alone says **collectible**. A character shown across products, media and community surfaces says **identity and intellectual property**.

Do not use mockups that imply a live product, partnership, licence or retail availability unless that status is verified.

## What SWARMSY Is

SWARMSY is a creator workflow built on AnythingLLM, with a Telegram-gated website chat and a separate PC workspace.

It is an optional **PC beta** creator operating layer built on AnythingLLM. Its features work only when an appropriate local installation and selected models or provider APIs are configured. The website's public SPARKY Creator Studio provides a portable brief for browser AI.

AnythingLLM provides broad model connectivity, document retrieval, workspace capability and advanced general-purpose AI tools.

SWARMSY provides the controlled creator journey:

- identity creation;
- project continuity;
- approval states;
- SPARKY guidance;
- Memory Locks;
- Proof Review;
- relevant Wiki Pack context;
- local or API-backed model choice;
- user-and-workspace-scoped project intelligence.

SPARKY remains the visible operator regardless of the underlying model.

> **The selected AI helps SPARKY think. SPARKY manages the user’s questions, ideas, approved decisions and saved project memory.**

The full SWARMSY runtime and technical truth belongs in:

`https://github.com/Crypto-Moonboys/SWARMSY-Ai`

## Wiki Packs: Minimum Context, Not Complete Encyclopaedias

Starter Wiki Packs are intentionally small.

They do not attempt to preload every law, location, industry process, supplier, owner record or possible answer. The selected model and AnythingLLM provide broad reasoning and document capability.

A pack exists to tell SPARKY:

- what kind of situation the user may be entering;
- why the request may lead to real action;
- what facts or permissions must not be assumed;
- what important questions should be asked;
- what evidence or sources should be preserved;
- what risks, laws, ownership or safety boundaries may matter;
- what useful action-ready output the user is probably trying to create.

A legal-wall starter pack does not need to contain every legal wall. It can remind SPARKY to establish location, verify current information, distinguish legal and tolerated surfaces, identify who controls the property, avoid treating an online listing as permission, prepare an owner request and preserve written approval.

The model supplies capability. SPARKY supplies responsibility and continuity. The pack supplies situational awareness.

## User-Grown Project Intelligence

Every user may begin with the same small starter pack. They should not remain the same.

As the user creates and learns, their workspace may accumulate approved identity decisions, visual and verbal rules, local laws, contracts, permissions, budgets, suppliers, campaign history, successful and rejected methods, audience information, collaborators, contacts, evidence, proof, industry processes and lessons learned.

Over time, each workspace becomes a different personal creator intelligence system.

The application does not mould every creator into one fixed template. It provides a controlled starting point and helps each creator build the system required by their identity, project, location, industry and future.

## Local and API-Backed Intelligence

SWARMSY may use local models or configured API-backed models.

Local mode prioritises privacy, control, local continuity and reduced dependence on paid external services. Its creative depth depends on the selected model and hardware. Smaller local models may produce more obvious, cautious or predictable ideas. Stronger local models may perform substantially better.

A stronger connected model may provide deeper reasoning, wider cultural pattern recognition, stronger strategic challenge, more unexpected combinations, better ambiguity handling and broader current research or tool capability where actually connected.

The provider does not replace SPARKY. It raises SPARKY’s reasoning ceiling while project rules, Memory Locks, packs and user approvals remain in control.

Public pages must not claim that every local and API model produces identical quality or has identical tools.

## Action-Aware AI Rule

SPARKY should treat many user questions as potentially actionable rather than merely curious.

Where relevant, SPARKY should establish missing context such as location, intended outcome, audience, ownership, permission, budget, timescale, public safety, proof, legal or professional limits and what the user expects to do next.

SPARKY may help research, reason, draft, organise and prepare actions according to the tools and information actually available.

It must not:

- present stale information as current;
- treat inspiration as permission;
- present a draft risk assessment as professional approval;
- claim an action was completed when it was only planned;
- send, publish, buy, sign or commit without explicit approval and a connected capable tool;
- describe external tool capability as live when it is not wired.

## The Public Wiki

The Wiki is not merely a fictional lore archive.

It may contain Graffiti Kings and street-culture history, creator identities, Moonboys and factions, practical creator guidance, operational Wiki Packs, legal and professional source material, business and campaign education, real project case studies, verified proof, creator-world pages, creator-owned lore, community-approved lore, official canon and live system status.

Content must clearly identify whether it is historical fact, sourced guidance, jurisdiction-specific information, opinion, practical template, creator-owned lore, community-approved lore, official canon, live runtime truth or planned functionality.

Authority must come from useful, maintained content with named responsibility, sources, dates, jurisdiction, revision history, correction routes and specialist review where appropriate.

### Player guides and connected games

| What you want to do | Where to start |
| --- | --- |
| Build a Moonboy or bring your existing character | Open [Claim Your Moonboy](https://cryptomoonboys.com/claim-moonboy.html) from the homepage. It leads to Avatar Builder, the five-page Community Wiki setup, Moonpet and SWARMSY. |
| Claim and publish five Community Wiki pages | Sign in to [My Moonboy](https://cryptomoonboys.com/my-moonboy.html#mm-community-wiki). Verified GKniftyHEADS Telegram group members link GitHub and edit Profile, Timeline, World, Gallery and Sources. Checked member edits publish through the Brain bridge. The published directory updates with the site release. |
| Use your Moonboys account on a phone, desk or ESP32 | The [Moonpet and device guide](https://cryptomoonboys.com/how-to-play-crypto-moonboy-pets.html#moonboys-companion) links the signed Android preview, browser Desk Mode and firmware setup. Desk and supported ESP32 devices have Today, Moonpet, Games, Wiki and My World. Sign in or pair through Telegram. You can use the account screens without a pet. |
| Meet companions or faction leaders | Start with the [Waterfront guide](https://cryptomoonboys.com/how-to-play.html#waterfront-companions). The [Waterfront README](games/block-topia/waterfront/README.md) covers appearance, paired devices, the World Journal, private history and optional Ollama replies on your PC. |
| Play Tag Digger or join a crew | [Play on WAXP](https://waxpblockchain.com/games/tag-digger/) or use the Tag Digger menu in [@HODLWARS_bot](https://t.me/HODLWARS_bot) when available. Use [WAXP’s leaderboard and Crew Directory](https://waxpblockchain.com/games/tag-digger/leaderboard.html). The WAXP client handles play and rankings views. This repository provides their Telegram identity and ranking API. |

### Public Wiki search, Telegram and the Brain feed

[Ask SWARMSY](https://cryptomoonboys.com/search.html) opens a fullscreen chat from the search page. The regular search field and category browsing remain available. The public `POST /swarmsy/wiki-search` route on `moonboys-api` uses native Cloudflare Workers AI with published Wiki excerpts and links to its sources. The GKniftyHEADS Wiki bot, `@FCUKDABOT`, uses the same endpoint and answer budget through a Worker service binding. [SWARMSY-Ai owns the bot, its portraits and the daily welcome](https://github.com/Crypto-Moonboys/SWARMSY-Ai/blob/master/cloud-deployments/telegram-wiki-bot/README.md). The website's `@WIKICOMSBOT` handles private editorial approvals and support cases.

On a successful Pages release, [the publishing workflow](.github/workflows/pages.yml) publishes the [public Brain manifest](https://cryptomoonboys.com/brain-feed/index.json) and hash-addressed records from that release. The snapshot covers public pages, approved public canon material and published NFT metadata. SWARMSY reads the live feed, so approved Wiki edits become available after Pages publishes them and the search retrieves the updated records. The workflow can notify [the Brain mirror](https://github.com/HODLKONG64/the-brain/blob/main/brain-sync/README.md) when `BRAIN_CANON_DISPATCH_TOKEN` is configured. The scheduled mirror can catch up independently. Private Brain evidence and SAM's R2 research memory have separate access and storage.

### SAM Wiki drafts and owner approval

[HAY-MUM](https://github.com/HODLKONG64/HAY-MUM-IM-BUILDING-AGENTS-OF-CHANGE) submits eligible Wiki proposals to the `moonboys-api` Worker. The Worker stores drafts and revision-specific decisions in D1. The [Brain](https://github.com/HODLKONG64/the-brain) prepares website PRs and requests Codex review. The site staging script preserves existing article prose, updates canon ownership and revisions where applicable, and rebuilds the affected discovery files for search and publishing.

| Private `@WIKICOMSBOT` action | Result |
| --- | --- |
| **Edit** | Sends instructions to the Brain, which updates the same PR and requests fresh Codex review. |
| **Merge** | Approves the exact reviewed commit. GitHub required checks and any requested Cloudflare validation must pass. Canon-owned prose also requires the `canon-prose-change-approved` PR label. |
| **Leave** | Pauses the draft and keeps its PR open. |
| **Close** | Closes the draft and its linked PR. |

An unchanged target can be refreshed when website `main` advances. The new commit needs a fresh Codex review and owner approval. New routes require publication registration. First Witness and specialist NFT pages follow their dedicated review paths.

Activation requires [D1 migration 135](workers/moonboys-api/migrations/135_sam_wiki_drafts.sql), the approved Worker release, the matching `SAM_WIKI_DRAFT_TOKEN` in the Worker and HAY-MUM Actions, and the Brain editorial timer. Enable `SAM_WIKI_DRAFTS_ENABLED` once the timer and credentials are configured. See the [SAM rollout and Telegram runbook](docs/telegram-support-cases.md#sam-wiki-drafts) and [Worker release guide](workers/moonboys-api/README.md).

On 27 November 2026, production `wikicoms` recorded migration 135, the `moonboys-api` build from [`e2a155ce`](https://github.com/Crypto-Moonboys/Crypto-Moonboys.github.io/commit/e2a155ce91b7cd926e468fe81f89b5d96afd3bbf) was deployed with SAM queue settings, and the Brain bridge completed its first authenticated poll. A real draft through Codex review and the Telegram approval flow remains to be verified.

### Website support approvals

Community reports go to `@WIKICOMSBOT`. Brain coordinates the private review and **Fix** queues the repair for Doctor. After validation and exact-commit Codex review, the owner can choose **Approve merge**, **Request further fix**, or **Reject** in the private chat. [Website PR #2320](https://github.com/Crypto-Moonboys/Crypto-Moonboys.github.io/pull/2320) added the shared approval service and D1 migration 137. A changed PR head or validated base requires fresh review and approval. For a merged website case, verify the fix on the live site before sending `/resolved <case number>`. See the [Doctor rollout handoff](https://github.com/HODLKONG64/THEY-CALL-ME-THE-DADDY/issues/113).

### Cloudflare validation and release

The Pages workflow publishes the website after merge. Release `moonboys-api` separately from the approved local checkout using the [Worker runbook](workers/moonboys-api/README.md). Check live commit provenance after release. Apply reviewed pending D1 migrations only when the release calls for them.

The optional [Cloudflare PR workflow](.github/workflows/cloudflare-pr-release.yml) is manual. It can validate a reviewed PR head and release the approved merge using the protected `cloudflare-production` environment. The Brain can request validation for a SAM Wiki PR when Codex or a maintainer flags it.

## 1/1 Ownership, Royalties and Community Canon

The public ownership rule is:

> **Your character. Your licence. Your royalties.**

For every qualifying unique 1/1 Moonboy under the published creator terms:

- the holder owns the assigned character identity and creator licence within the exact published scope;
- the holder keeps 100% of royalties generated from approved commercial use of that character;
- Crypto Moonboys and Graffiti Kings take no royalty percentage;
- the holder may build stories, products, content, brands and creator worlds within the licence;
- ownership is not dependent on Wiki inclusion, SAM indexing or official-canon approval.

Ownership does not automatically include the entire Crypto Moonboys brand, Graffiti Kings trademarks, other factions, another creator’s character or unlimited rights beyond published terms.

Ownership and canon approval are separate:

> **Ownership is automatic under the qualifying 1/1 creator terms. Canon status is community-governed.**

Use these terms consistently:

- **creator-owned lore** — lore the holder created;
- **community-approved lore** — lore accepted through the published community process;
- **official canon** — approved lore indexed into the shared Crypto Moonboys record.

A rejected lore submission does not remove ownership of the character or the creator’s underlying work. It only means that submission is not accepted into the shared official universe.

In current real-world creator terminology, hODL Warriors is the collective creator-builder role for qualifying 1/1 holders. It is not one of the current selectable Battle Chamber factions.

HODL Warriors are not passive holders. They are the creator army inside the umbrella.

They:

- build their own character worlds through the public AI Creator Studio or, optionally, the separately installed SWARMSY PC beta;
- support other 1/1 holders;
- share work;
- amplify launches;
- collaborate;
- maintain momentum;
- connect creator worlds into the wider cultural network;
- expand the collective footprint together.

The advantage of Path 1 is not merely ownership of a character. It is ownership plus an army of other active builders.

Correct usage:

- qualifying 1/1 holders become HODL Warriors;
- HODL Warriors build, promote, collaborate and maintain momentum together;
- HODL Warriors may belong to different live factions.

Incorrect usage:

- "Choose HODL Warriors as your faction";
- adding HODL Warriors to the live faction directory;
- treating HODL Warriors as a normal collector label or legacy faction alias.

## Public Positioning Rules

Use these statements:

- **Crypto Moonboys is the creator umbrella.**
- **There are two ways to join.**
- **Build a new identity with a Moonboy, or bring the identity you already own.**
- **A Moonboy is a character identity you can build a brand, products, stories and community around.**
- **Moonboys are the new Graffiti Kings identities in the Web3 and blockchain world.**
- **Your character. Your licence. Your royalties.**
- **Qualifying 1/1 holders keep 100% of their royalties; Crypto Moonboys and Graffiti Kings take nothing.**
- **Ownership is automatic under the qualifying 1/1 creator terms. Canon status is community-governed.**
- **Every qualifying 1/1 holder is a HODL Warrior.**
- **Both routes build within the same universe and can start in the public AI Creator Studio; SWARMSY is the creator and storyteller helping connect worlds, delivered as an optional PC beta.**
- **Games and NFTs are tools inside the system, not the mission.**
- **GK provides the floor. The community builds on top.**

Do not reduce Crypto Moonboys to a game, NFT project, Arcade, Wiki, token project, lore archive, Telegram group, chatbot or Block Topia.

## Runtime Truth Rule

Public copy must separate **live**, **live for eligible users**, **limited**, **beta**, **paused**, **being built**, **coming soon** and **planned**.

Never describe reward drops, burns, evolution, forging, creator-world publishing, local/API capability or external action tools as live unless current runtime proves it.

### Live now in this repository

- public homepage and Wiki;
- public AI Creator Studio at `/ai-user.html` with one campaign brief handoff and user-managed project files; no hosted SWARMSY chat;
- Telegram identity linking;
- current faction selection;
- Battle Chamber activity, missions and boards where wired;
- daily, weekly, monthly and seasonal activity surfaces where wired;
- Arcade play;
- server-backed Arcade XP progression;
- public leaderboards and proof surfaces where wired;
- Block Topia multiplayer survival/mission public beta.

### Planned, limited or activation-dependent

Status must be verified for:

- eligible NFT reward drops;
- keep, flip and burn routes;
- burn evolution;
- qualifying unique 1/1 forging or assignment;
- dedicated creator-world publishing and SAM indexing;
- community voting and official-canon workflows;
- persistent Moonboy integration across world layers;
- SWARMSY PC beta builds, package/download availability and installer release state;
- local and API model capability;
- external web search, file writing, email, scheduling or other action tools.

Detailed SWARMSY runtime truth belongs to the SWARMSY README and current code.

## Public Page Purpose and Flow

Every non-`/wiki` public page must have one primary purpose:

- **Umbrella explanation**;
- **Path 1 onboarding**;
- **Path 2 onboarding**;
- **Gameplay**;
- **Proof/dashboard**;
- **Tool**;
- **Live world**.

A page must not try to perform all roles at once.

General order:

1. Explain what the page is for.
2. State whether it belongs to Path 1, Path 2 or both.
3. Show desired outcome or user value.
4. Offer the alternate path briefly where relevant.
5. Explain the first action and why it matters.
6. Present the CTA or control.
7. Explain the next step.
8. Show rewards, dashboards and advanced systems only after onboarding is understood.

Every page must answer **why this matters** before explaining **how it works**.

### Required Path 1 order

1. Explain the Moonboy identity route.
2. Visually show what a Moonboy is and what it can become.
3. Show the existing-identity route and the optional SWARMSY PC app briefly; offer the public AI Creator Studio as the no-install starting point.
4. Link Telegram.
5. Choose a live faction.
6. Explain tasks, quests, missions and Arcade activity.
7. Earn server-backed XP and proof.
8. Explain eligible drops using verified status.
9. Explain keep, flip and burn only where supported.
10. Explain the qualifying 1/1 route using verified status.
11. Explain HODL Warriors.
12. Then show standings, boards, proof feeds and contributor rankings.

### Required Path 2 order

1. Identify the existing identity, business, product or project.
2. Show the desired outcome.
3. Explain the identity, visibility or momentum problem.
4. Present `/ai-user.html` as the website's AI starting point and explain SWARMSY as an optional, separate PC environment.
5. Explain that the website offers a portable starter for the visitor's chosen browser AI with SPARKY guidance, while a local SWARMSY installation can use configured local or API-backed models.
6. Explain local versus API-backed intelligence honestly.
7. Explain starter packs as minimum context.
8. Explain Memory Locks, approval states and Proof Review.
9. Show how user-grown intelligence develops.
10. Show the first practical action.
11. Link back to Crypto Moonboys without forcing Moonboys or NFTs.

## Homepage Requirement

The homepage must communicate within one viewing cycle:

- Crypto Moonboys is the public creator umbrella;
- anyone can begin;
- Option 1 builds a new Moonboy identity;
- a Moonboy can become a brand, products, content, story, community and creator world;
- progression supports the identity rather than defining it;
- qualifying 1/1 rights are governed by published creator terms;
- Option 2 brings existing IP into the same universe with unique lore and can begin through the public AI Creator Studio;
- SWARMSY is an optional PC creator operating environment, **not an always-on website chatbot**;
- SPARKY is an in-app operator for SWARMSY; the website offers one copyable campaign starter for any browser AI that asks it to read the public [SPARKY campaign brief](guides/sparky/creator-campaign.md) and [Graffiti Kings creative guide](https://cryptomoonboys.com/graffiti-kings-creative-guide.html). Project continuity depends on the user's saved files and available tools in the chosen AI; the website does not sync private PC workspace records.
- both paths belong to one movement.

The homepage must not force a first-time visitor to understand every mechanic before choosing a route.

## Repository Scope

This repository includes:

- GitHub Pages static frontend;
- public Wiki and shared site shell;
- Arcade routes under `/games/`;
- Telegram-linked Arcade XP progression;
- `moonboys-api` Cloudflare Worker;
- leaderboard worker;
- anti-cheat worker;
- Battle Chamber faction activity and mission routes;
- Block Topia live city runtime under `/games/block-topia/`;
- Block Topia server files under `server/block-topia/`;
- worker configuration under `workers/`.

Important repository references:

- [`docs/nft-rarity-methodology.md`](docs/nft-rarity-methodology.md) — GKniftyHEADS and NoBallGames NFT rarity tracker methodology.
- `wiki/crypto-moonboys.html` — heart of the public lore: a substantial story-led entrance covering the cast, market factions, command, wider realms, mythology and timeline. Keep the prose open and continuous rather than converting it into a product directory. Its retained creator reference links to the two entry paths, rights and live features without making NFT progression mandatory. Use `about/` and `ai-user.html` for creator onboarding.
- `Crypto_Moonboys_Master_Source_of_Truth_v1.md` — detailed mission and agent truth despite the legacy filename.
- `AGENT_EDITING_RULES.md` — editing and runtime safety rules.
- `.copilot-instructions.md` — repository agent instructions.
- `robots.txt` — remains at the repository root and controls public crawler guidance; it is not a security boundary.

Source-of-truth order:

1. `README.md`.
2. `Crypto_Moonboys_Master_Source_of_Truth_v1.md`.
3. Live runtime code and configuration.
4. `AGENT_EDITING_RULES.md`.
5. `.copilot-instructions.md`.
6. Relevant current public-page copy.
7. Older planning and lore material.

The [SWARMSY-Ai repository](https://github.com/Crypto-Moonboys/SWARMSY-Ai) remains authoritative for SWARMSY PC beta source, model providers, persistence, build/installer and release status. This website is authoritative for the public AI Creator Studio. The two do not automatically sync.

## Active Arcade Routes

- `/games/index.html`
- `/games/leaderboard.html`
- `/games/asteroid-fork/`
- `/games/block-topia/`
- `/games/block-topia-quest-maze/`
- `/games/breakout-bullrun/`
- `/games/invaders-3008/`
- `/games/pac-chain/`
- `/games/snake-run/`
- `/games/tetris-block-topia/`

## Progression Tracks

The two onboarding paths are not the same as the two runtime tracks.

### Moonboy / Player Progression

**Faction onboarding + Battle Chamber activity + Arcade play → server-backed XP → eligible free NFT drops when active → keep / flip / burn where supported → evolve where active → forge a qualifying unique 1/1 when live → HODL Warrior creator world**

### Own-IP Worldbuilding / Connected Stories

**Your own IP → public AI Creator Studio or optional SWARMSY PC beta → world and unique lore → creator-approved story connections → community collaboration → shared universe**

A Moonboy and a SWARMSY installation are not required for the existing-identity path.

## Arcade XP and Telegram Truth

- The competitive Arcade requires a fresh signed Telegram identity.
- Arcade XP is server-backed progression after Telegram sync.
- Score and XP are separate signals.
- Score measures performance in a run.
- Arcade XP measures persistent accepted activity.
- Unlinked users cannot enter the competitive Arcade.
- No unlinked scores are submitted, saved or calculated.
- No unlinked Arcade XP is earned or retained.
- No anonymous or hidden competitive leaderboard exists.
- Leaderboards represent Telegram-linked identities only.
- Users must remain authenticated while grinding progression.
- The authoritative Block Topia gate value comes from `/blocktopia/progression` and `workers/moonboys-api/blocktopia/config.js`.
- Public copy must read the current gate value from live configuration before stating a number.

## Frontend API and Telegram Auth Contract

- `js/api-config.js` is the canonical frontend API source of truth for `MOONBOYS_API.BASE_URL`, `MOONBOYS_API.LEADERBOARD_URL`, runtime context detection and production fallback policy.
- Production fallback is allowed only on live production hosts.
- Local, development and preview contexts must provide explicit API configuration or remain read-only or pending.
- Protected frontend writes must use fresh signed Telegram auth through `window.MOONBOYS_IDENTITY.getFreshTelegramAuth()` or the equivalent signed restore path.
- Anonymous and unsigned users are blocked from the competitive Arcade.
- `ENV.BUILD_DATE` means an explicitly injected or static build timestamp only.
- Per-page-load timestamps must use `ENV.RUNTIME_LOADED_AT` and must not be presented as build dates.

## Block Topia Live Runtime

Block Topia is a playable layer inside Crypto Moonboys, not the definition of the umbrella.

The current live runtime is the multiplayer survival/mission public beta.

Live systems include:

- NPCs;
- attacks;
- HP;
- respawns;
- phases;
- extraction;
- upgrades;
- ready/start/restart;
- Telegram and XP gate.

Active server/runtime files:

- `games/block-topia/index.html`;
- `games/block-topia/main.js`;
- `games/block-topia/network.js`;
- `server/block-topia/src/index.js`;
- `server/block-topia/src/rooms/MinimalCityRoom.js`;
- `workers/moonboys-api/blocktopia/routes.js`.

## Agent Audit Instructions

When auditing public pages:

1. Inventory every public HTML page outside `/wiki` where a full site audit is requested.
2. Assign each non-Wiki page one primary purpose.
3. Flag copy reducing Crypto Moonboys to a game, NFT project, Wiki or single product.
4. Flag pages making Path 1 mandatory.
5. Flag pages promising a hosted website SWARMSY chatbot, direct in-site AI replies, automatic private workspace sync or guaranteed 24/7 operation.
6. Flag pages misrepresenting SPARKY, AnythingLLM, local models, API models or Wiki Packs.
7. Flag future functionality written as live.
8. Flag ownership and canon confusion.
9. Flag text-only explanations where visual identity outcomes are required.
10. Preserve runtime IDs, auth behaviour, scripts, forms, data mounts and API contracts.
11. Keep dashboards after onboarding explanation.
12. Update metadata, headings, CTAs and accessible labels to match page purpose.
13. Use approved Moonboy artwork and truthful product/brand applications where visual explanation is required.
14. Run the repository test suite and update guards only when a guard encodes outdated approved truth.

Do not rewrite runtime behaviour merely to make copy tests pass.

Before publishing copy, verify:

- Is Crypto Moonboys presented as the umbrella?
- Are both paths visible?
- Is the Moonboy path optional for existing artists and businesses?
- Is SWARMSY correctly positioned?
- Are HODL Warriors active builders?
- Are games and NFTs presented as tools rather than the mission?
- Is live versus planned status accurate?
- Is ownership language limited to published terms?

## Drift Rules

- Do not call Crypto Moonboys a game, NFT project, Wiki, token or chatbot.
- Do not make the Moonboy route mandatory.
- Do not make SWARMSY appear separate from the umbrella.
- Do not describe SWARMSY as a generic chat wrapper or claim it is a hosted website feature.
- Send public AI chat CTAs to `/ai-user.html` and optional PC app/installation CTAs to `/swarmsy.html`.
- Do not imply packs contain every answer.
- Do not imply identical quality or tools across models.
- Do not present NFTs as the mission.
- Do not imply every visitor must buy or own an NFT.
- Do not confuse HODL Warriors with a selectable faction.
- Do not state or imply Crypto Moonboys or Graffiti Kings takes a royalty share from qualifying 1/1 holders.
- Do not condition creator ownership on Wiki inclusion, SAM indexing, community voting or canon approval.
- Do not present creator-written lore as official canon before approval.
- Do not imply canon rejection removes creator ownership.
- Do not present planned reward, burn, evolution, forge or action tools as live.
- Do not explain Moonboys only as collectibles, avatars or progression rewards.
- Do not use fake data, fake proof, fake engagement or unverified product claims.
- Do not use product mockups that imply unverified availability or partnerships.
- Do not place dashboards or technical mechanics before purpose and outcome.
- Do not reintroduce dead routes, retired systems, removed admin shells or disabled compatibility layers.

## Final Definition

Crypto Moonboys is the Graffiti Kings public creator umbrella and shared cultural world.

A person can build a sub-world around a GK Moonboy or Flygirl, or bring their own IP and create a world with unique lore within the same Crypto Moonboys universe. SWARMSY helps tie these creator-directed worlds together through stories.

Visitors can start publicly through the AI Creator Studio without installing SWARMSY. The optional SWARMSY PC beta provides a private creator workspace using AnythingLLM and a configured local or API model. Within that installation, SPARKY guides the project, packs add situational context, user-approved records help protect direction and Proof Review separates claims from evidence. Portable project-memory exports may be moved manually between tools; the website does not maintain or silently sync those private records.

Games, XP, NFTs, burns, factions, the Wiki, Battle Chamber and Block Topia support the movement. They are not the reason it exists.

> **One universe. Your IP or ours. Build connected worlds together.**
