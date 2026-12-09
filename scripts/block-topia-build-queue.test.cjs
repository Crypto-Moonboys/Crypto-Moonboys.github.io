const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const runnerPath = path.join(__dirname, "block-topia-build-queue.cjs");
const { applyDistrictEdits, enforceProductionCandidate, isTransientGithubFailure, markdownSections, productionCandidates, productionLedger, productionPlannerContext, productionPlacement, productionVisualCheck, selectOllamaModel, supersededAttemptNumbers, validateDistrict, waterfrontTemplate, zoneForLot } = require(runnerPath);

async function liveWaterfrontDistrict(root) {
  const districtSource = fs.readFileSync(path.join(__dirname, "..", "workers", "moonboys-api", "blocktopia", "waterfront-district.js"), "utf8");
  const harbor = vm.runInNewContext(districtSource.replace(/export default district;\s*$/, "district;"), {}, { timeout: 1000 });
  const { extendWaterfront } = await import(pathToFileURL(path.join(root, "nature-island.mjs")).href);
  return extendWaterfront(harbor);
}

function liveAtlasAssets(root) {
  const names = ["cargo-runtime.webp", "factions-runtime.webp", "bots-runtime.webp", "hk-night-runtime.webp",
    "trees-runtime.webp", "street-detail-runtime.webp", "terrain-runtime.webp", "bitcoin-cash-tower-overhead.webp",
    "zcash-fortress-overhead-runtime.webp", "wax-bee-overhead-runtime.webp"];
  return Object.fromEntries(names.map(name => [name, fs.readFileSync(path.join(root, "assets", "atlases", name))]));
}

function previewPlacementFixture(district, renderer, productionPlan) {
  // Use real streets and artwork with a preview-only zone east of the harbor core.
  // The production zones can fill up independently of this test.
  const zone = {
    id: "preview-east-dock", bounds: [38, 13, 40, 13], priority: 1, maxPlacements: 2,
    targets: { tree: 1, flowers: 1 }, allowedClasses: ["tree", "flowers"]
  };
  const plan = { ...productionPlan, zones: [zone] };
  const { candidates, ledger } = productionCandidates(district, renderer, plan);
  const treeLot = candidates.find(item => item.allowedClasses.includes("tree"));
  assert.ok(treeLot, "the east dock fixture needs a legal tree lot");
  const proposal = enforceProductionCandidate({ ...treeLot, asset: "tree-3" }, candidates, plan, ledger, 0);
  assert.equal(proposal.asset, "tree-3");
  const updated = productionPlacement(renderer, district, proposal);
  return { zone, plan, candidates, updated, proposal };
}

test("Waterfront queue has no Hermes research dependency", () => {
  const source = fs.readFileSync(runnerPath, "utf8");
  const installer = fs.readFileSync(path.join(__dirname, "block-topia-build-queue-install.sh"), "utf8");
  assert.doesNotMatch(source, /block-topia-research|research\.notes|research\.json/);
  assert.doesNotMatch(installer, /block-topia-research/);
  assert.equal(fs.existsSync(path.join(__dirname, "block-topia-research.sh")), false);
});

test("Ollama selection uses an installed preferred model and supports an explicit override", () => {
  assert.equal(selectOllamaModel(["nomic-embed-text:latest", "qwen2.5:7b"], undefined), "qwen2.5:7b");
  assert.equal(selectOllamaModel(["llama3.2:latest", "qwen2.5:7b"], "llama3.2:latest"), "llama3.2:latest");
  assert.throws(() => selectOllamaModel(["nomic-embed-text:latest"], undefined), /No chat-capable/);
  assert.throws(() => selectOllamaModel(["qwen2.5:7b"], "missing:latest"), /is not installed/);
});

test("transient GitHub failures are eligible for a scheduled retry", () => {
  assert.equal(isTransientGithubFailure(429), true);
  assert.equal(isTransientGithubFailure(500), true);
  assert.equal(isTransientGithubFailure(503), true);
  assert.equal(isTransientGithubFailure(404), false);
  assert.equal(isTransientGithubFailure(422), false);

  const source = fs.readFileSync(runnerPath, "utf8");
  assert.match(source, /retryableGithubMethods = new Set\(\["GET"\]\)/);
  assert.match(source, /Retrying on the next scheduled run/);
  assert.match(source, /if \(current\.merged\) return \{ url: current\.html_url \};/);
  assert.match(source, /await checkApproval\(issue, iterationLabel\);/);
  assert.match(source, /Integration advanced during a transient merge failure/);
});

test("production replacement PRs retire every earlier attempt for the same round", () => {
  assert.deepEqual(supersededAttemptNumbers(1), []);
  assert.deepEqual(supersededAttemptNumbers(2), [1]);
  assert.deepEqual(supersededAttemptNumbers(4), [1, 2, 3]);
  assert.throws(() => supersededAttemptNumbers(0), /positive integer/);
  assert.throws(() => supersededAttemptNumbers(1.5), /positive integer/);

  const source = fs.readFileSync(runnerPath, "utf8");
  assert.match(source, /if \(production\) await closeSupersededProductionAttempts\(issue, round, attempt, pr\)/);
  assert.match(source, /block-topia-superseded-by/);
  assert.match(source, /\{ state: "closed" \}, "PATCH"/);
  assert.match(source, /current\.head\?\.ref !== priorBranch/);
  assert.match(source, /current\.head\?\.repo\?\.full_name !== repo/);
  assert.match(source, /const comments = await issueComments\(current\.number\)/);
  assert.equal((source.match(/issueComments\(/g) || []).length, 3);
});

test("planned production candidates preserve valid choices and replace invalid guesses", () => {
  const plan = {
    rules: { maxSameAssetPerZone: 1 },
    assets: {
      flowers: [{ id: "flowers-0", class: "flowers" }],
      furniture: [{ id: "furniture-2", class: "furniture" }]
    }
  };
  const ledger = { zones: { park: { assets: {} } } };
  const lots = [
    { x: 10, y: 4, zone: "park", allowedClasses: ["flowers"] },
    { x: 12, y: 8, zone: "park", allowedClasses: ["furniture"] }
  ];
  assert.deepEqual(
    enforceProductionCandidate({ zone: "park", x: 12, y: 8, asset: "furniture-2", purpose: "rest", playerBenefit: "seat" }, lots, plan, ledger, 0),
    { zone: "park", x: 12, y: 8, asset: "furniture-2", class: "furniture", purpose: "rest", playerBenefit: "seat" }
  );
  assert.deepEqual(
    enforceProductionCandidate({ x: 99, y: 99, asset: "missing-4" }, lots, plan, ledger, 1),
    { zone: "park", x: 12, y: 8, asset: "furniture-2", class: "furniture", purpose: "", playerBenefit: "" }
  );
});

test("starter has a connected dock, street, lighthouse, and two buildable plots", () => {
  const district = validateDistrict(waterfrontTemplate);
  const tiles = district.rows.join("");
  assert.equal(district.rows.length, 12);
  assert.equal(tiles.match(/_/g).length, 2);
  assert.ok(tiles.includes("h"));
  assert.ok(tiles.includes("d"));
  assert.equal(district.route.length, tiles.match(/[rd]/g).length);
});

test("a small proposal extends the street and adds a plot without mutating the template", () => {
  const next = applyDistrictEdits(waterfrontTemplate, {
    edits: [{ x: 4, y: 6, tile: "r" }, { x: 5, y: 6, tile: "_" }]
  });
  assert.equal(next.rows[6], "....r_......");
  assert.equal(waterfrontTemplate.rows[6], "............");
});

test("invalid, duplicate, and disconnected edits fail", () => {
  assert.throws(() => applyDistrictEdits(waterfrontTemplate, {
    edits: [{ x: 12, y: 6, tile: "r" }]
  }), /coordinates/);
  assert.throws(() => applyDistrictEdits(waterfrontTemplate, {
    edits: [{ x: 4, y: 6, tile: "r" }, { x: 4, y: 6, tile: "d" }]
  }), /at most once/);
  assert.throws(() => applyDistrictEdits(waterfrontTemplate, {
    edits: [{ x: 9, y: 10, tile: "r" }]
  }), /connect/);
  assert.throws(() => applyDistrictEdits(waterfrontTemplate, {
    edits: [{ x: 5, y: 3, tile: "." }]
  }), /two connected buildable plots/);
});

test("an empty tile edit preserves the map for palette-only repairs", () => {
  assert.deepEqual(applyDistrictEdits(waterfrontTemplate, { edits: [] }).rows, waterfrontTemplate.rows);
});

test("the starter preview can be rendered without queue credentials", () => {
  const result = spawnSync(process.execPath, [runnerPath, "--starter-preview"], {
    encoding: "utf8", env: {}
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Lumina’s Waterfront/);
  assert.match(result.stdout, /<canvas id="map"/);
});


test("production planner receives bounded active-zone context with a deterministic fallback", () => {
  const source = fs.readFileSync(runnerPath, "utf8");
  const plan = {
    version: 2,
    source: "CITY-BRIEF.md",
    rules: { maxSameAssetPerZone: 1, minChebyshevSpacing: 2 },
    zones: [
      { id: "west", name: "West", priority: 1, purpose: "Garden link", maxPlacements: 2,
        targets: { tree: 1, flowers: 1 }, allowedClasses: ["tree", "flowers"] },
      { id: "east", name: "East", priority: 2, purpose: "Market edge", maxPlacements: 1,
        targets: { furniture: 1 }, allowedClasses: ["furniture"] }
    ],
    assets: {
      tree: [{ id: "tree-0", class: "tree" }],
      flowers: [{ id: "flowers-0", class: "flowers" }],
      furniture: [{ id: "furniture-0", class: "furniture" }]
    }
  };
  const ledger = {
    zones: {
      west: { count: 1, classes: { tree: 1 }, assets: { "tree-0": 1 } },
      east: { count: 0, classes: {}, assets: {} }
    },
    recentClasses: ["tree"]
  };
  const candidates = Array.from({ length: 20 }, (_, index) => ({
    x: index, y: 4, zone: "west", allowedClasses: ["flowers"], priority: 1
  }));
  const context = productionPlannerContext({ number: 1930, title: "Waterfront" }, plan, ledger, candidates, "retry");
  assert.equal(context.zone.id, "west");
  assert.equal(context.zone.remainingTargets.tree, 0);
  assert.equal(context.zone.remainingTargets.flowers, 1);
  assert.equal(context.candidateLots.length, 12);
  assert.deepEqual(context.registeredAssets.map(asset => asset.id), ["flowers-0"]);
  assert.equal(context.briefAuthority.source, "CITY-BRIEF.md");
  assert.match(source, /contextTokens: 4096/);
  assert.match(source, /numPredict: 160/);
  assert.match(source, /timeoutMs: 180_000/);
  assert.match(source, /Deterministic safe placement used because the optional local planner failed/);
  assert.doesNotMatch(source, /cityBrief: markdownSections\(brief\)/);
  assert.doesNotMatch(source, /spriteLibrary: markdownSections\(library\)/);
  assert.match(source, /request\.setTimeout\(timeoutMs/);
  assert.doesNotMatch(source, /fetch\("http:\/\/127\.0\.0\.1:11434/);
});

test("zone plan enforces finite density, spacing, variety, and tree support", async () => {
  const root = path.join(__dirname, "..", "games", "block-topia", "waterfront");
  const plan = JSON.parse(fs.readFileSync(path.join(root, "BUILD-ZONES.json"), "utf8"));
  const renderer = fs.readFileSync(path.join(root, "harbor-art.js"), "utf8");
  const district = await liveWaterfrontDistrict(root);
  const ledger = productionLedger(renderer, plan, district);
  assert.ok(ledger.placements.some(item => item.x === 15 && item.y === 26 && item.asset === "furniture-5"));
  assert.ok(ledger.placements.some(item => item.x === 15 && item.y === 27 && item.asset === "flowers-8"));
  assert.equal(ledger.zones["east-shore"].complete, true);
  assert.equal(ledger.zones["east-common"].complete, true);
  assert.equal(zoneForLot(plan, 15, 22).id, "west-meadow");
  const { candidates } = productionCandidates(district, renderer, plan);
  assert.ok(candidates.every(candidate => !ledger.zones[candidate.zone].complete));

  const preview = previewPlacementFixture(district, renderer, plan);
  assert.ok(preview.candidates.length > 1, "there must be neighboring lots before the tree goes in");
  assert.match(preview.updated, /tree\(x, y, 3, 0\.82\)/);
  const after = productionCandidates(district, preview.updated, preview.plan);
  const state = after.ledger.zones[preview.zone.id];
  assert.equal(state.classes.tree, 1);
  assert.equal(state.complete, false, "another asset is still in the zone budget");
  assert.deepEqual(after.candidates, [], "spacing rules exclude the remaining lots");
  const cappedPlan = { ...preview.plan, zones: [{ ...preview.zone, maxPlacements: 1 }] };
  assert.equal(productionLedger(preview.updated, cappedPlan, district).complete, true);
});

test("production performs rendered desktop and mobile Chromium validation", () => {
  const source = fs.readFileSync(runnerPath, "utf8");
  assert.match(source, /productionVisualCheck/);
  assert.match(source, /baselineChecksum/);
  assert.match(source, /candidate-desktop\.png/);
  assert.match(source, /candidate-mobile\.png/);
  assert.match(source, /\[1440, 1000\]/);
  assert.match(source, /\[390, 844\]/);
  assert.match(source, /The rendered Waterfront candidate is visually identical to its base/);
  assert.match(source, /production-validation\.json/);
  assert.match(source, /completed\.json/);
  assert.match(source, /nature-island\.mjs/);
  assert.match(source, /extendWaterfront\(harbor\)/);
  assert.match(source, /waterfrontIslandPatrol=islandPatrol/);
  assert.match(source, /waterfrontIslandSeed=islandSeed/);
  assert.match(source, /function findRoute\(start,goal,canWalk\)/);
  assert.match(source, /landmarkLoads>=3/);
  assert.match(source, /Waterfront landmark artwork did not finish loading/);
  assert.match(source, /image\.onload=resolve/);
  assert.match(source, /Waterfront preview artwork failed to load/);
  assert.match(source, /document\.body\.append\(image\)/);
  assert.match(source, /recordPreviewError/);
  assert.match(source, /unhandledrejection/);
  assert.match(source, /Image\.prototype\.decode=function previewDecode/);
  assert.match(source, /image\.naturalWidth>0/);
  assert.match(source, /Waterfront preview image failed to load/);
  assert.match(source, /--headless=new/);
  assert.match(source, /--disable-dev-shm-usage/);
  assert.match(source, /DBUS_SESSION_BUS_ADDRESS/);
  assert.match(source, /"disabled:"/);
  assert.match(source, /const rendered = dom\.stdout/);
  assert.match(source, /rmSync\(screenshot, \{ force: true \}\)/);
  assert.match(source, /statSync\(screenshot\)\.size >= 1024/);
  for (const name of ["bitcoin-cash-tower-overhead.webp", "zcash-fortress-overhead-runtime.webp", "wax-bee-overhead-runtime.webp"]) {
    assert.match(source, new RegExp(name.replaceAll(".", "\\.")));
  }
  for (const name of ["cargo", "factions", "bots", "hk-night", "trees", "street-detail", "terrain"]) {
    assert.match(source, new RegExp(`"${name}-runtime\\.webp"`));
  }
  assert.match(source, /if \(blockedClass\) allowedClasses = allowedClasses\.filter/);
});

test("available Chromium renders the real proposed Waterfront at both viewports", async t => {
  const browser = process.env.BLOCK_TOPIA_CHROMIUM || "chromium";
  if (spawnSync(browser, ["--version"], { encoding: "utf8" }).status !== 0) {
    t.skip("Chromium is not installed in this test environment");
    return;
  }
  const root = path.join(__dirname, "..", "games", "block-topia", "waterfront");
  const plan = JSON.parse(fs.readFileSync(path.join(root, "BUILD-ZONES.json"), "utf8"));
  const renderer = fs.readFileSync(path.join(root, "harbor-art.js"), "utf8");
  const district = await liveWaterfrontDistrict(root);
  const { updated, proposal } = previewPlacementFixture(district, renderer, plan);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "waterfront-visual-"));
  try {
    const natureSource = fs.readFileSync(path.join(root, "nature-island.mjs"), "utf8");
    const visual = await productionVisualCheck(dir, renderer, updated, district, proposal, liveAtlasAssets(root), natureSource);
    assert.equal(visual.status, "passed");
    assert.notEqual(visual.baselineChecksum, visual.desktopChecksum);
    assert.notEqual(visual.baselineChecksum, visual.mobileChecksum);
    assert.equal(visual.screenshots.length, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("production repairs discard rejected placements and refresh an advanced main base", () => {
  const source = fs.readFileSync(runnerPath, "utf8");
  assert.match(source, /context\.base !== latest\.object\.sha/);
  assert.match(source, /if \(pr\.merged\) return \{ url: pr\.html_url \};/);
  assert.match(source, /Main advanced after publication\. Rebuild on a new attempt branch\./);
  assert.match(source, /\["production-placement\.json", "publication\.json", "production-visual\.json"\]/);
  assert.match(source, /for \(let retry = 0; retry < 3; retry\+\+\)/);
  assert.match(source, /fs\.rm\(placementFile, \{ force: true \}\)/);
  assert.match(source, /proposal = null/);
});

test("production rounds target main and use a linear-history squash merge", () => {
  const source = fs.readFileSync(runnerPath, "utf8");
  assert.match(source, /const productionTarget = "main";/);
  assert.match(source, /context = \{ branch: productionTarget, base: latest\.object\.sha \};/);
  assert.match(source, /merge_method: production \? "squash" : "merge"/);
  assert.doesNotMatch(source, /waterfront-production-integration/);
});

test("the live Waterfront reloads after twenty minutes without discarding unsaved edits", () => {
  const root = path.join(__dirname, "..", "games", "block-topia", "waterfront");
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const map = fs.readFileSync(path.join(root, "map.js"), "utf8");
  const start = map.indexOf("const refreshInterval");
  const end = map.indexOf('window.addEventListener("pageshow", refreshWaterfront);');
  assert.ok(start >= 0 && end > start, "find the map scheduler and its pageshow listener");
  assert.doesNotMatch(html, /http-equiv="refresh"|refreshWaterfrontWhenSafe/);

  const saveStart = map.indexOf("function save() {");
  const saveEnd = map.indexOf("function setEditing(", saveStart);
  assert.ok(saveStart >= 0 && saveEnd > saveStart, "find the map save handler");

  let now = 0;
  let timerId = 0;
  let reloads = 0;
  const timers = new Map();
  const listeners = new Map();
  const status = { textContent: "" };
  let storageFull = true;
  const saved = new Map();
  const context = vm.createContext({
    Date: { now: () => now },
    hasUnsavedMapEdits: false, editing: false, mapTouchActive: false, mousePan: null,
    rows: ["rp"], storageKey: "test-waterfront-layout", status,
    localStorage: {
      setItem: (key, value) => {
        if (storageFull) throw new Error("Storage full");
        saved.set(key, value);
      }
    },
    viewport: { querySelector: () => null, hasAttribute: () => false },
    window: {
      waterfrontAccess: { canPlay: () => true, reload: () => reloads++ },
      addEventListener: (name, handler) => listeners.set(name, handler)
    },
    setTimeout: (handler, delay) => {
      timers.set(++timerId, { handler, deadline: now + delay });
      return timerId;
    },
    clearTimeout: id => timers.delete(id)
  });
  vm.runInContext(map.slice(start, map.indexOf("\n", end)), context);
  const nextTimer = () => {
    assert.equal(timers.size, 1);
    return timers.values().next().value;
  };
  assert.equal(nextTimer().deadline, 1_200_000);
  const save = vm.runInContext(map.slice(saveStart, saveEnd) + "\nsave", context);
  save();
  assert.match(status.textContent, /Browser storage is unavailable/);
  now = 1_140_000;
  listeners.get("pageshow")();
  assert.equal(nextTimer().deadline, 1_200_000);
  now = 1_200_000;
  nextTimer().handler();
  assert.equal(reloads, 0);
  assert.equal(nextTimer().deadline, 1_260_000);
  storageFull = false;
  save();
  assert.equal(saved.get("test-waterfront-layout"), '["rp"]');
  now = 1_260_000;
  nextTimer().handler();
  assert.equal(reloads, 1);
  assert.equal(timers.size, 0);
});
