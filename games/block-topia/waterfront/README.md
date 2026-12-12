**AGENT CHECK REQUIRED — Before changing this game or its assets, audit every wired runtime image and loading path. Confirm that master PNG/JPG files are preserved, smaller transparent WebP derivatives are used at runtime without lost dimensions or sharpness, non-critical art is staged or lazy-loaded where safe, duplicate or unused requests are removed, and gameplay and animation speed are not harmed. Report exactly what already passes, what still needs doing, the affected files and size/performance impact, and any test or visual check that could not be completed. Never assume optimization is finished.**

# Lumina’s Waterfront

The entry is `/games/block-topia/waterfront/`. The beta has one active seat per faction, for up to nine concurrent players. Sign in with Telegram and select **Enter Waterfront** to reserve your faction’s seat. If it is occupied, wait and select **Check again**. The browser renews the 75-second lease while the game is open. Leaving releases the seat. The signed Worker response supplies the original harbor. The browser extends it east and south into an 84 × 60 map. The nature island uses one quarter of the former extension’s land budget. The original harbor and all three crossings still connect to the compact island.

Click or tap to walk, or Tab to the map and use the arrow keys to move one tile at a time. Press Enter on the map to inspect the closest character with a profile. **Info → Nearby character profiles** lists nearby choices with a **Show character details** button. To edit your own layout, open **Info → Local map editor** and select **Edit tiles**. Click to place a tile or use arrows to move the editor cursor and Space to place a tile. The editor saves your layout separately and turns off companion and explorer sharing. Select **Return to live map** to resume the published world, then turn sharing on again if you want it.

- [nature-island.mjs](nature-island.mjs) preserves the harbor footprint and adds three crossings to new trails, groves and wildflower meadows. Water blocks walking. Vegetation on the extension leaves land passable.
- [harbor-art.js](harbor-art.js) draws the original harbor scenery and new forest terrain in the visible area. Open water uses the harbor’s original palette and ripple style in one cached static texture across the whole viewport, including the space beyond the map at wide zoom. The harbor keeps its built seawalls and the extension keeps natural banks. Its island patrol visits every reachable 8 × 8 region. Faction leaders and roaming robots start at different points on the route. Harbor residents come out of their buildings, freight robots move cargo and the briefing crew speaks near the original spawn.
- The three purple seawall artists work in staggered shifts. They finish a pass on their own panel, walk out through a dock lane and stop to watch the water, sort their paint kit or inspect a nearby spot before returning. Completed paint stays on the wall during the break.
- Leaders and other pedestrians walk two circuits with invisible checkpoints in every reachable 6 × 6 area. They sometimes pause at a checkpoint and only detour indoors when an entrance is within three walking steps. Nearby NPC conversations wait for room to display their bubbles.
- Open **Info → Harbor log** to catch up on public story beats or jump the camera to their locations. **Scene recap** shows recorded public dialogue even if a speaker was off-screen. Older entries keep their public summary. Watch leaders walk to meetings, hear their conversations, and see short confrontations from the existing streets. A delivery dispute, missing wall credit or dark watch lamp may end peacefully, resume after another shift, or change who trusts whom in the next incident.
- Harbor log shows the next or current scene under **Live scenes**, with a map locator. A seated player can also request one evidence check before an incident’s first meeting. The controls cover the cargo ledger, the wall credit photo and the watch lamp handover notes. The crew’s public report records the check and its evidence can help settle the dispute.
- The API Worker advances Waterfront stories on the existing five-minute cron. A bounded clock catches up missed beats. D1 migration `152_waterfront_stories.sql` persists the shared revision, evidence, relationships and event journal. The public story feed contains witnessed dialogue, scene locations and public reports. Apply the migration before deploying the Worker, then publish the site. Set `WATERFRONT_STORIES_ENABLED=false` to pause the story clock and feed.
- The PNG compact atlases and high-detail WebP sheets remain the preserved masters. Runtime `*-runtime.webp` derivatives keep the same transparent canvas and frame layout. Compact art is lossless; the four largest detailed sheets use the measured high-fidelity derivative only where it saves more than 20%. Detailed characters, roamers, creatures, fish and mining art retain the existing staged/in-view loading path.
- [map.js](map.js) handles walking, camera and terrain edits. The camera renders the visible area at display resolution and lets players zoom from a full-island overview to a bounded close-up. The joined map saves to `block-topia.waterfront.v9`. It restores valid older harbor edits and carries forward island edits on surviving land. Earlier saves remain in their original slots.

## Emerald Bitcoin warrior interface

The Waterfront-only `emerald-warrior-ui.css` skin uses the approved green/gold samurai artwork on the Info and Companion panels, leader dialogs, nested cards, HUD badges, audio controls, buttons and dropdowns. It uses a transparent 536 × 536 nine-slice atlas: four fixed 220 × 220 source corners and 96-pixel repeating edge joins. CSS draws the corners at fixed sizes (smaller on buttons and mobile); the joining strips repeat, never stretching the corner artwork. Existing gameplay, camera, focus, native select behavior, disabled states and responsive panel placement are unchanged by design.

Image source: `assets/atlases/emerald-warrior-ui-frame-master.png`. The browser must load only `assets/atlases/emerald-warrior-ui-frame-runtime.webp`, generated and registered by the required runtime image pipeline. The center tile has zero alpha. Do not flatten the artwork over a panel background or commit a manually generated runtime file. The master must be present, its declared derivative and lock generated, and Runtime Image Policy green before merging the skin.

For review, open Info and Companion at desktop and narrow mobile sizes, resize the viewport, check dropdown selection and keyboard focus, and inspect a faction leader's card and dialog. Confirm corner geometry is constant, rails repeat, text does not overlap artwork, and scrolling, fullscreen, map clicks, audio controls, and reduced/forced-colour behavior remain functional.

## Preserve the restored harbor

The last pre-expansion harbor is commit `f28a360ac3b3d5d8a3ffaf7616b83a629631592e` (#2021). PR #2028 restored it after the nature-only map in #2027. Review production changes against current `main`, which includes the restoration and later camera, NPC inspection and character-art fixes. Use the pre-expansion commit to verify the harbor, and #2028 to locate the restoration. Apply later work on top of the current production map.

| Preserve | Verified against `f28a360ac` on `f65987562` |
| --- | --- |
| Harbor geometry | The signed [Worker district file](../../../workers/moonboys-api/blocktopia/waterfront-district.js) is byte-identical. The 56 × 34 harbor stays at its existing coordinates, with spawn at `(22,14)`. 25 tiles inside that footprint change in the browser for the East Common bridge at `y=19, x=47–55`, the east crossing at `y=24, x=45–55` and the south crossing at `x=36, y=29–33`. Those crossings convert only open ground and water to paths and dock tiles. |
| Built scenery and assets | All 40 original files under `assets/` retain their original Git blobs. Buildings, roads, doors, docks, graffiti, lights, terrain, vegetation and street props keep their original tile and renderer references. |
| Harbor life | Preserve building residents, mural artists, operational cargo bots, and the briefing crew and its dialogue near spawn. Keep the nine faction identities, local street conversations, player-controlled avatar behavior, and signed chat and seat access. Faction walkers and island patrol robots explore reachable regions across the enlarged map. |
| Latest character art | Keep the two detailed WebP atlases for the nine faction characters and eight robot designs. The renderer uses 192 × 192 source frames and the original low-resolution atlases as fallbacks. Keep ground anchors, facing and animation order consistent. |
| Previous player edits | `block-topia.waterfront.v9` is the current browser layout key. Use v9 directly or migrate edits from v8 or v7 by comparing against the former wide layout. Preserve the East Common bridge when upgrading an unedited v7 crossing. Older v1–v6 saves can supply edits on the harbor or surviving island land. Keep all legacy keys available. |

Before changing the production map or preparing a VPS preview, check the candidate base against current `main`. The founder-preview branch `block-topia/integration` is a separate map workflow. At its audited tip `65a411490`, it lacks the nature extension, briefing and faction conversation modules, and the detailed character atlases. Carry only the intended patch from an older branch. For an island extension, add land, trails, trees and flowers around the harbor and preserve existing buildings, roads, NPC roles, and art unless GK has approved a specific change. Explain any deliberate changes inside the old footprint in the PR.

Use these manual checks to review drift:

```sh
git diff --name-status f28a360ac HEAD -- games/block-topia/waterfront/assets workers/moonboys-api/blocktopia/waterfront-district.js
git diff --name-status origin/main HEAD -- games/block-topia/waterfront workers/moonboys-api/blocktopia/waterfront-district.js
node --test --test-name-pattern='Waterfront hides playing' scripts/faction-operations-browser.test.mjs
```

Fetch the baseline commit if the checkout is shallow. The first command should show only the two detailed atlases added in #2033 plus explicitly approved asset or district changes. The browser check covers harbor crossings, a legacy saved edit, island reachability, patrols, cargo, briefing, NPC rendering, inspection and signed chat flow. For visual changes also check the old harbor and the extension at normal and close zoom, where screenshots can reveal placement or depth problems that a file comparison misses.

## Waterfront companions

Enter Waterfront with your existing Telegram faction seat and open **Companion**, then expand **Appearance and sync**. Choose your selected Moonpet, **My ESP32 companion**, or import a PNG, JPEG or WebP portrait. **My ESP32 companion** uses the current growth-stage art for the selected Moonpet on your paired Telegram account. A paired account without a selected Moonpet uses the board’s built-in face. **Sync Now** refreshes your pet selection and paired-device access. An Avatar Builder portrait can use the Harbor walker or Street trainer body. Custom walking sprite sheets use four equal rows in down, left, right, up order and four columns starting with idle and followed by three walking frames. The browser saves imported art and the appearance selection for the signed-in account.

Use **Follow** to bring the companion along walkable paths, or **Stay** to leave it in place. Walk up to a named Waterfront NPC and select them under **Nearby characters**. **Chat** shows a reply from that NPC. The activity card keeps their name and explains the next step as you move. Familiar task-givers can offer jobs once you have a saved activity with them. Select **Take a task**, use **Show task marker**, then visit the marker with your companion. Use the return locator to find the same character and choose **Report back**. An off-screen **Task marker** can centre the camera on the destination. Other characters can play or spar over three rounds. The menu shows which actions each NPC offers.

Under **Voice and typed commands**, **Use microphone** records up to eight seconds, with **Finish talking** to send it sooner. Try “follow me”, “say hello”, “do a task”, “do a job”, “play with them”, or “spar with them”. You can send the same commands by typing, and **Mute replies** controls the spoken replies. Eligible activities with faction leaders and named roamers build your companion’s Scout, Performer or Sparring record and familiarity. The journal records one completion per character and activity per UTC day, up to 20 total. Familiar task-givers can offer two-stop jobs. Nobby offers a five-round rematch after your first saved spar.

Open **Companion profile and Wiki** to see the bio from your published Community Wiki Profile. You can equip the page’s approved image. Add a line such as `Home district: East Harbor.` near the top of your World page to show a home district. **Draft latest milestone** makes a private World page draft for you to review in GitHub before publishing.

Open **Other players’ companions** and turn on sharing to show your equipped Moonpet, PFP, ESP32 appearance, walking sprite or Wiki art and your faction to other players who opt in. Changing appearance updates the shared look. Near another companion you can wave, invite it to play or invite it to spar. The other player has three minutes to accept. After that, both players have three minutes to choose and submit three moves. Both players can read the result in that panel for five minutes with an active faction seat, even if either switches off sharing. You can start a rematch right away. Sharing ends when you turn it off or when your seat or presence expires.

While companion sharing is active, turn on **Also show my explorer** to share your Waterfront explorer’s position, facing and chosen appearance alongside the companion. Both sharing controls start off, and turning off companion sharing also turns off explorer sharing.

Apply pending migrations through `155_waterfront_shared_explorers.sql` before deploying `moonboys-api`, then verify the website release uses the matching companion UI.

## Faction leader chat

The Waterfront sends signed player questions to the `moonboys-api` Worker at `POST /clan-operations/leader-lore`. The Worker checks that lore chat is enabled and the selected provider is configured before it handles questions, including local replies.

1. The Worker handles greetings and preset gameplay replies locally. Competitive pauses use the explicit **Leader slowdowns** controls.
2. The [local canon library](../../../workers/moonboys-api/shared/clan-leader-canon-library.js) answers recognized lore questions from an approved catalog of public wiki sources. PR #2003 shipped 44 answers and 140 aliases. Lookup matches the whole normalized question, with limited greeting and question-prefix handling. Matches skip source fetches and Gemini. They use the shared player chat allowance.
3. The [lore handler](../../../workers/moonboys-api/shared/clan-leader-lore.js) answers factual site questions from published passages and links to its evidence. A question that names one site page uses that page for evidence. If it lacks supporting evidence, the reply expresses uncertainty. Recent turns can help resolve what the player meant.
4. With `CLAN_LEADER_LORE_PROVIDER=gemini`, the Worker sends general conversation and explicit fiction requests through Cloudflare AI Gateway. Approved public excerpts can inspire a story. Fiction replies carry the **Non-canon fiction** label.

The public site index also resolves simple lookups to a unique, high-confidence page title. Google Search is available in Gemini chat for current or external facts, with those results labeled separately. Official public sources establish Moonboys canon. For incident recovery, `CLAN_LEADER_GEMINI_SEARCH=false` disables the search tool while keeping Gemini chat available.

Each signed player gets 10 chat questions per UTC day across all nine leaders. Local replies and Gemini replies use the same allowance. A rejected or failed Gemini response restores the player’s question. Worker logs record acceptance, provider latency, and available token counts without chat text. AI Gateway still receives authenticated requests with payload logging and response caching disabled. Confirm a successful signed, grounded chat on the deployed version before judging production speed and cost.

### Shared faction lives

When enabled, the nine representatives have scheduled work, meetings and off-duty periods recorded in D1. Their shifts take them to real Waterfront worksites. The **World journal** shows current work, recent events and relationship history. **Find them** centres the game on the leader or their active worksite. A leader who is training is away from the map. Story beats can wait for the cast to become available. The journal records public incidents witnessed by that leader and records missed meetings when training prevents attendance. Live journal questions use one shared Ollama model on the VPS, with the saved journal available during timeouts or outages. The author of each representative’s existing Wiki biography remains the source for their backstory. [VPS benchmark and deployment](../../../docs/waterfront-npc-vps.md).

### Ollama on your PC

Install [Ollama](https://ollama.com/download) on your PC and run `ollama pull qwen3:4b` for a small starting model. In the Ollama service or app environment, set `OLLAMA_ORIGINS=https://cryptomoonboys.com,https://www.cryptomoonboys.com` to allow these exact site origins, and `OLLAMA_NO_CLOUD=1` to keep model use on the PC. Restart Ollama after saving the settings. Keep its listener on the default loopback address. [Ollama setup by operating system](https://docs.ollama.com/faq#how-do-i-configure-ollama-server).

In Waterfront, open a faction leader’s question dialog. Expand **Ollama on this PC**, select **Find local models**, allow loopback access if the browser asks, choose your model and turn on **Use my PC for World Journal replies**. Ask about the leader’s current work, recent events or colleagues. The **On this PC** label appears when the local model answers. The setting is for the current page session.

A desktop reply uses one question from the same signed daily allowance. The game sends only the question, public character instructions and public journal data to the local model. On timeout or failure, the Worker’s recorded journal answer appears without another question charge. Lore lookups, slowdowns and saved conversations use their existing routes. The PC generates dialogue text only. Game progress and world events are still applied by the server.

This works alongside the desktop companion and a paired ESP32 appearance. The ESP32’s physical Talk feature still uses its Moonpet firmware flow. Use the Waterfront question dialog’s microphone or text input to ask a faction leader from your PC.

### Private conversation history

The Waterfront leader question panel offers an account opt-in for 90 days of submitted typed or transcribed exchanges. The same signed Telegram account can resume separate threads as itself, its selected Moonpet or its account’s Waterfront character. Recent turns can identify the subject of a public lore follow-up. Explicit recall quotes a source turn from the player’s history. Private excerpts can enter the VPS brain queue for a relevant current-life question or private follow-up. Clearing a thread or turning saving off scrubs pending recall content. Generic lore and the public World journal use their existing published or in-game sources.

Apply `151_waterfront_npc_memory.sql` before deploying the updated Worker. The existing VPS brain protocol handles the same bounded messages.

### Faction identities and street conversations

The [shared profiles](../../../js/waterfront-faction-identities.mjs) define the nine playable Waterfront representatives, their published names, role titles, personal wiki links, and values. The map and chat use the character name as the label and show the role in the character details. Local introductions and personal agendas come from the character biographies. The published site index and public-site allowlist govern retrieval for factual questions and fiction inspiration.

Nearby representatives play authored exchanges for their specific pair. A scene can be available throughout the Waterfront or tied to a landmark. Some continue a scene players previously heard. The browser remembers a scene after its final line has been displayed and holds replays for 30 minutes. A separate pair can talk at the same time if there is room around both sets of speech bubbles.

Players enter as a neutral explorer. The avatar picker swaps the selected representative into the player’s place in the local scene and removes that leader’s roaming copy. Other leaders recognize the same faction ID, so the conversation memory follows that identity. After 25 seconds of inactivity the selected avatar can walk and talk nearby. The signed faction seat, access and rewards continue to use the account’s verified faction. Browser-local conversation memory is specific to the installation.

### Roamer profiles and local street dialogue

The [Waterfront Roamers wiki](../../../wiki/waterfront-roamers.html) lists the 26 current roamers. Their cast IDs, atlas slots, artwork and source notes are in [SPRITE-LIBRARY.md](SPRITE-LIBRARY.md). The rounded Nomad Bears mech is retired. The remaining square mech uses its own four directions. Selecting a roamer opens an info card with its name and wiki link. Faction leaders have their separate signed chat and slowdown controls.

[Faction encounters](faction-conversations.mjs) and the [street and crew packs](street-conversation-packs.mjs) cover all nine leaders, 26 resident roamers and the two crew at spawn. The cast can talk about the original flood, the later Nessie sighting, the Kaiju landfall, pay disputes, signs and music. The location and cast determine which scenes can play. A live warning or nearby sighting can also qualify a scene. The crew has its own arrivals pack, with a static line when reduced motion is enabled. Info still shows the daily briefing and published build transcript.

Each scene opens with a greeting in the first speaker’s voice and ends with the other NPC’s own sign-off. The pack records a public Wiki page or section for each exchange, such as [The Ninth Berth](../../../wiki/the-ninth-berth.html), a cast biography or [The First Witness](../../../wiki/the-first-witness.html). Give each new scene a stable ID and use the appropriate map location. For a continuation, reference the earlier scene ID with the same two speakers.

Each of the nine leader biographies has six expanded sections covering motives, earlier life, skills, habits and two short stories. All 54 sections supply a scene to the faction pack. Players can overhear Jack and Danny discuss the practice hour with no winner at the landing, or catch ZARAH8 and Joe comparing the waterline by the lighthouse.

The browser downloads the dialogue with the game’s static modules. [The local selector](npc-dialogue.mjs) considers the visible cast and nearby places. Walking out of view interrupts the scene and releases the speakers. An autonomous conversation makes zero network or model calls and spends no player chat allowance. Typed questions to faction leaders use the signed Worker chat. Validate close encounters, arrival crew, location, source and replay behavior with the Waterfront conversation tests and the focused Waterfront Chromium check.


### Slowdown and scheduled play

Leaders leave the map for scheduled five-minute training slots. The [presence module](../../../workers/moonboys-api/shared/clan-leader-presence.js) owns the schedule and slowdown rules. The player chooses a preset in the dedicated slowdown controls, and the server checks eligibility.

| Preset question | Pause |
| --- | --- |
| What is your faction working on today? | 5 minutes |
| Which part of the city would you defend first? | 10 minutes |
| What would make your faction strike a deal with a rival? | 20 minutes |

A faction member can use one separate free slowdown per UTC day across all nine leaders, including their own. A successful free slowdown keeps that leader on the map and starts a one-hour recovery after the pause ends. An active pause or recovery blocks another player from extending it. Only the server-side action can change the schedule.

### Expanding and checking the library

- Check the published wiki and repository canon rules before adding an answer. Add a public source link and distinct aliases for each topic. Preserve published evidence checks for site questions and explicit fiction labels for creative replies.
- Run `node --test games/block-topia/tests/waterfront-faction-conversations.test.mjs scripts/clan-mining-pilot.test.mjs` and `npm run test:canon`. Check that exact aliases return the expected source without an upstream request, factual site questions cite the published evidence or express uncertainty, and open chat and explicit fiction still reach the configured provider.
- For Gemini, production uses `CLAN_LEADER_LORE_ENABLED=true`, the Gemini provider selection and `CLAN_LEADER_GEMINI_GATEWAY`. Keep `CLAN_LEADER_GEMINI_KEY` and `CLAN_LEADER_GATEWAY_TOKEN` in Worker secrets. After a runtime change is approved and merged, deploy `moonboys-api` and verify a signed greeting, a local canon question, and a creative request. Merging the code and deploying the Worker are separate steps.

## Nine faction leaders and the weekly boost loop

The Battle Chamber has one NPC leader for each of its nine factions. The goal is a year-round competition where members complete Daily WTF Signals to support their own leader, and can slow rival leaders to improve their faction’s position.

### What the Worker does today

- **NPC training.** The scheduled Worker gives each of the nine leaders one five-minute slot per UTC hour, with up to three leaders in training at once. The leader leaves the Waterfront for the slot. The Worker rotates through public Arcade routes, checks that the selected page is reachable, then runs a shared server-side training simulation. Each eligible completed round adds 12 faction points. Player Arcade results, banks and rewards use their own records.
- **Member support.** Current-week leader power starts with one point per banked task tier and two per completed Daily WTF Signal. It also includes NPC round points and any earned weekly boost. Encourage members to complete Daily Signals throughout the week.
- **Weekly close.** The existing crew competition runs Monday through Sunday UTC. It finalizes eligible crew standings using members’ best five banking days and ranks by the share of available banks completed. Ranks can tie and ineligible or scoreless crews can be unranked. The task-banking standings continue to govern the existing crew awards. The [unified Factions leaderboard](../../../docs/unified-moonboys-leaderboard.md) closes its own weekly chart. That finalized rank sets next week’s Battle Chamber leader boost level as `10 - rank`.
- **Next week’s boost.** There are three options at each level. Supply Dock adds `level` per banked tier, Signal Relay adds `3 × level` per completed signal, and Crew Rally adds `2 × level` per active member-day. The Worker currently selects automatically from the previous week’s finalized activity. The selected boost adds points as members complete the qualifying activity in the new week.
- **Slowing a leader.** A free question or paid pause skips overlapping grinding slots. That reduces the leader’s NPC points on the unified Factions chart and can lower their next weekly boost level. The current paid options are 1 hour for 100 XP or 5 gems, and 24 hours for 1,200 XP or 50 gems. They have 1-hour and 6-hour recoveries respectively. The server owns eligibility, cost, pause and recovery.

### Pending game and reward rules

1. **Verified NPC Arcade runs.** Approval is pending for the supported games, how each game verifies a leader’s completion, and how the result credits that leader’s faction. The live rotation uses the shared simulation described above.
2. **Three-option lottery.** Approval is pending for the prize choices, odds, who picks, the deadline and what happens if no one picks. The top-three Grinder Point bonuses remain the existing next-week ranking awards. The lottery needs its own settlement.
3. **Individual WTF bonus awards.** Approval is pending for how a weekly NPC result would affect player eligibility, odds and payout. The current faction perks use member activity, and existing Daily WTF rewards use their own qualifying receipts.

Start in [Clan Operations routes](../../../workers/moonboys-api/routes/clan-operations.js), [leader support and perks](../../../workers/moonboys-api/shared/clan-faction-leaders.js), [crew standings](../../../workers/moonboys-api/shared/clan-crew-standings.js) and [period settlement](../../../workers/moonboys-api/shared/clan-period-rewards.js). Test weekly rollover, ties, missed or retried scheduled ticks, repeat lottery picks, and overlapping pauses before changing the reward flow.

## Map and art handover

Keep the night-time harbor palette, original graffiti, and consistent top-down building fronts. For generated art, use transparent PNGs at a consistent pixel scale, place files under `assets/`, and record their source or generation job in the PR. Keep generation credentials on the runner.

For map changes, check all walkable tiles are reachable from spawn. Check click and tap placement after scrolling, collisions, and existing saved edits. The build runner stages founder previews on `block-topia/integration`. Issues carrying `<!-- waterfront-production -->` open production-map PRs directly against `main`; only the exact tested and current-head Codex-cleared commit can be squash-merged. The [city brief](CITY-BRIEF.md) and [sprite library](SPRITE-LIBRARY.md) define the production work.

The six building sprites are AutoSprite originals. Their transparent game PNGs and source metadata are in `assets/night-harbor/`. The renderer keeps the base of each sprite inside its original tile footprint. Its fallback art is available while assets load or when an image fails.

### Production PR conflicts

Follow the [production conflict-recovery rule](CITY-BRIEF.md) if an open Waterfront PR can no longer merge into `main`. Reapply the scoped change on current `main`, rerun the affected checks, and get Codex clearance on the updated head before an authorised merge.

## November 2026 builder update

The VPS queue is paused by default. It exits before contacting GitHub unless its
environment explicitly sets `BLOCK_TOPIA_BUILD_ENABLED=1`. The installer stops
the service and disables its timer. The local `--starter-preview` command remains
available while the queue is paused.

- The production builder now receives structured zone targets and bounded active-zone context instead of truncated brief excerpts.
- Density, spacing, sprite variety, tree support, protected tiles, doors and spawn clearance are enforced before a proposal can proceed.
- Local Ollama is an optional bounded planner only. A deterministic fallback keeps builds moving when the model is unavailable or too slow. Hermes is disconnected from Waterfront.
- Every production candidate is rendered in real headless Chromium at desktop and mobile sizes before publication.
- Repairs rebuild from current `main`, discard rejected placements and keep squash-only linear history.
- Replacement attempts automatically mark and close older production PRs, so only the newest attempt remains active.
- The builder stops when each district reaches its finite approved targets. New buildings, paths, mechanics or unrestricted code generation still require a separately allow-listed action and GK approval.

## Autonomous production guardrails

Waterfront production is driven by issue #1930 and [BUILD-ZONES.json](BUILD-ZONES.json). The zone plan turns the broad city brief into finite targets for West Meadow, Southwest Park, South Point, East Common and East Shore. Existing automated placements are counted before a new proposal is considered.

The queue rejects occupied, crowded, repeated, protected, spawn-adjacent and doorway-adjacent candidates. It enforces per-zone asset mixes and maximum counts, and it stops after the approved targets are complete. Local Ollama only chooses among bounded candidates and allow-listed assets; it cannot write arbitrary repository files. Hermes is not installed or invoked by this workflow.

Before opening a production PR, the worker builds a local candidate renderer using the exact current `main` base. Headless Chromium renders both the baseline and candidate with real runtime atlases at desktop and mobile viewport sizes. An unchanged canvas, failed atlas, browser error or empty screenshot rejects the attempt. The exact result is recorded in `production-validation.json`; screenshots remain in the worker’s private state directory.

To expand the automatic builder beyond existing flowers, furniture and trees, add a named action type with:

1. an allow-listed file and schema;
2. deterministic footprint, route, scale, saved-layout and collision validation;
3. desktop and mobile rendering coverage;
4. focused tests;
5. an updated zone target and explicit GK approval.

Do not give the local model general repository write access.

## Waterfront lore UI typography

The emerald warrior theme uses Cinzel for headings, buttons and select controls, and Marcellus for readable body copy, with Georgia as the offline fallback. Companion portrait and sprite imports retain native file selection, with compact emerald/gold file buttons and 44px minimum touch targets on coarse pointers. Section separators use thin emerald/gold rails. These are presentation-only changes; existing game controls and image atlases are unchanged.

### Frame finishing

Fieldset divider rails sit beneath content rather than behind legends. Scrollable Waterfront panels have recessed emerald channels with brass side rails and bevelled thumbs in Chromium/WebKit, with native scrollbar colours in other browsers. Layered contact and cast shadows distinguish panel frames, inner cards and controls without changing map rendering or scrolling behaviour.

### Mouse-wheel ownership

Wheel zoom is bound only to the map scroll surface. Companion, Info and other sibling UI overlays retain native scrolling, including at scroll boundaries. Map zoom buttons and touch pinch behavior are unchanged.
