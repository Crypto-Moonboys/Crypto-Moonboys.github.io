import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import waterfrontDistrict from "../../../workers/moonboys-api/blocktopia/waterfront-district.js";
import { extendWaterfront, islandPatrol } from "../waterfront/nature-island.mjs";

const source = name => readFileSync(new URL("../waterfront/" + name, import.meta.url), "utf8");
const mapScript = source("map.js");
const findRoute = mapScript.slice(mapScript.indexOf("function findRoute("), mapScript.indexOf("function walkTo("));

function scene() {
  const math = Object.create(Math);
  let random = 0;
  math.random = () => random;
  const renderer = runInNewContext(findRoute + "\n" + source("harbor-art.js") +
    "\n({ findRoute, pedestrianPosition, pedestrianDoors, pedestrianMotion, pedestrianPaceMultiplier, isPedestrianRoamer, waterfrontRoamers, seawallArtistsFor, seawallArtistPosition })", {
      URL, Math: math, directions: { up: [0, -1], left: [-1, 0], down: [0, 1], right: [1, 0] },
      window: {}, document: { baseURI: "https://localhost/" },
    });
  const rows = [".s.g", "rrrr", "rrrr"];
  const district = { tiles: { r: { walkable: true } } };
  const route = [{ x: 0, y: 2 }, { x: 1, y: 2 }, { x: 2, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 2 }, { x: 1, y: 2 }];
  return { ...renderer, rows, district, route, random: value => { random = value; } };
}

test("pedestrians walk to a valid door, disappear and use the same door to leave after independent random stays", () => {
  const { rows, district, route, pedestrianPosition, pedestrianDoors, random } = scene();
  const doors = pedestrianDoors(rows, district);
  assert.equal(doors.doors.map(door => door.tile).join(), "s");
  const visits = [];
  for (const [id, randomValue] of [["a", 0], ["b", 0.9]]) {
    let entered, exited;
    let approaching, leaving;
    random(randomValue);
    for (let step = 0; step <= 1000; step++) {
      const time = step / 10;
      const pose = pedestrianPosition(id, route, 0, false, 1.5, time, false, doors);
      if (!pose) entered ??= time;
      if (pose?.door && entered === undefined) approaching = pose;
      if (pose?.door && entered !== undefined && exited === undefined) {
        exited = time;
        leaving = pose;
      }
    }
    assert.equal(approaching.door, doors.doors[0]);
    assert.equal(approaching.dy, -1);
    assert.equal(leaving.door, approaching.door);
    assert.equal(leaving.dy, 1);
    visits.push(exited - entered);
  }
  assert.ok(Math.abs(visits[0] - 8) < 0.2);
  assert.ok(Math.abs(visits[1] - (8 + 0.9 * 17)) < 0.2);
});

test("held pedestrians pause and map edits discard a visit to a removed building", () => {
  const { rows, district, route, pedestrianPosition, pedestrianDoors, pedestrianMotion, pedestrianPaceMultiplier } = scene();
  const doors = pedestrianDoors(rows, district);
  const pace = 1 * pedestrianPaceMultiplier;
  const stand = pedestrianPosition("a", route, 0, false, pace, 0, false, doors);
  const move = pedestrianPosition("a", route, 0, false, pace, 0.15, false, doors);
  assert.ok(Math.abs(move.x - stand.x - 0.1) < 0.001);
  assert.equal(pedestrianPosition("a", route, 0, false, pace, 0.3, true, doors).x, move.x);
  for (let step = 4; step < 150; step++) pedestrianPosition("a", route, 0, false, pace, step / 10, false, doors);
  assert.ok(pedestrianMotion.get("a").visit);
  rows[0] = "...g";
  assert.equal(pedestrianDoors(rows, district).doors.length, 0);
  assert.equal(pedestrianMotion.has("a"), false);
});

test("reduced motion draws a static pedestrian without loading entrances", () => {
  const { route, pedestrianPosition, pedestrianMotion } = scene();
  const pose = pedestrianPosition("leader:0", route, 1, false, 1.5, null, false, null);
  assert.equal(pose.x, route[1].x);
  assert.equal(pose.y, route[1].y);
  assert.equal(pedestrianMotion.size, 0);
});

test("vehicles, mechanical roamers and flyers are excluded from pedestrian motion", () => {
  const { isPedestrianRoamer, waterfrontRoamers } = scene();
  const classification = new Map(waterfrontRoamers.map(roamer => [roamer.id, isPedestrianRoamer(roamer)]));
  for (const name of ["police-car", "police-bike", "police-robot", "electric-blue", "allcity-bulls-mech",
    "gregz-robot-chef", "sticker-bot", "gold-winged-eyeball"]) assert.equal(classification.get("roamer:" + name), false, name);
  for (const name of ["samurai", "burglar-bear", "charlie-buster"]) assert.equal(classification.get("roamer:" + name), true, name);
});

test("both pedestrian circuits place walkable checkpoints across all reachable harbor and island regions", () => {
  const { findRoute } = scene();
  const district = extendWaterfront(waterfrontDistrict);
  const { rows, spawn, tiles } = district;
  const key = ({ x, y }) => x + "," + y;
  const region = ({ x, y }) => Math.floor(x / 6) + "," + Math.floor(y / 6);
  const reachable = new Map([[key(spawn), spawn]]);
  for (const { x, y } of reachable.values()) {
    for (const next of [{ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 }]) {
      if (tiles[rows[next.y]?.[next.x]]?.walkable && !reachable.has(key(next))) reachable.set(key(next), next);
    }
  }
  const regions = new Set([...reachable.values()].map(region));
  const routes = [0, 1].map(track => islandPatrol(rows, district, findRoute, track));
  for (const route of routes) {
    const checkpoints = route.filter(point => point.checkpoint);
    assert.deepEqual(new Set(checkpoints.map(region)), regions);
    assert.equal(checkpoints.length, regions.size);
    assert.ok(checkpoints.some(({ x }) => x >= district.harborWidth));
    assert.ok(checkpoints.some(({ y }) => y >= district.harborHeight));
    for (const [index, { x, y }] of route.entries()) {
      const next = route[(index + 1) % route.length];
      assert.ok(reachable.has(key({ x, y })));
      assert.equal(Math.abs(next.x - x) + Math.abs(next.y - y), 1);
    }
  }
  assert.notDeepEqual(routes[0].filter(point => point.checkpoint).map(key),
    routes[1].filter(point => point.checkpoint).map(key));
});

test("a walker pauses at an invisible checkpoint and keeps going past a remote door", () => {
  const { pedestrianPosition, pedestrianMotion } = scene();
  const route = Array.from({ length: 6 }, (_, x) => ({ x, y: 0, checkpoint: x === 1 }));
  route.push(...route.slice(1, -1).reverse().map(({ x, y }) => ({ x, y })));
  const entrances = { doors: [{ x: 12, y: 0 }], canWalk: (x, y) => x >= 0 && x <= 12 && y === 0 };
  let stopped = 0;
  let reachedEnd = false;
  for (let frame = 0; frame <= 400; frame++) {
    const pose = pedestrianPosition("walker", route, 0, false, 1, frame / 10, false, entrances);
    if (pose.x === 1 && pose.dx === 0) stopped++;
    reachedEnd ||= pose.x >= 4.9;
    assert.ok(!pedestrianMotion.get("walker").visit);
  }
  assert.ok(stopped >= 14);
  assert.ok(reachedEnd);
});

test("the seawall crew staggers its shifts, keeps paint on the wall and returns without jumps", () => {
  const { seawallArtistsFor, seawallArtistPosition } = scene();
  const district = extendWaterfront(waterfrontDistrict);
  const row = district.harborOffset.y + 2;
  const start = district.harborOffset.x + 13;
  const end = district.harborOffset.x + 24;
  const artists = seawallArtistsFor(district.rows, district, row, start, end);
  assert.equal(artists.length, 3);
  const initial = artists.map(artist => seawallArtistPosition(artist, 0));
  assert.equal(initial.filter(pose => pose.activity === "spray").length, 1);

  for (const artist of artists) {
    const activities = new Set();
    const stops = new Set();
    const passes = new Set();
    let previous;
    for (let frame = 0; frame < 8 * artist.cycleSeconds * 10; frame++) {
      const pose = seawallArtistPosition(artist, frame / 10);
      activities.add(pose.activity);
      if (pose.activity === "spray") {
        assert.equal(Math.floor(pose.y), row);
        assert.ok(pose.x >= artist.limits[0] && pose.x <= artist.limits[1]);
        passes.add(pose.pass);
      } else {
        assert.equal(pose.progress, 1);
        const x = Math.floor(pose.x);
        const y = Math.floor(pose.y);
        assert.ok((y === row && x >= start && x < end) || district.tiles[district.rows[y][x]].walkable);
        if (pose.activity !== "walk") stops.add(x + "," + y);
      }
      if (previous) assert.ok(Math.hypot(pose.x - previous.x, pose.y - previous.y) < 0.11);
      previous = pose;
    }
    assert.ok(passes.size >= 8);
    assert.ok(activities.has("walk") && activities.has("watch") && activities.has("kit") && activities.has("check"));
    assert.ok(stops.size >= 3);
  }
});

test("the seawall artists switch to a safe promenade route after both dock lanes are blocked", () => {
  const { seawallArtistsFor, seawallArtistPosition } = scene();
  const district = extendWaterfront(waterfrontDistrict);
  const rows = [...district.rows];
  const row = district.harborOffset.y + 2;
  const start = district.harborOffset.x + 13;
  const end = district.harborOffset.x + 24;
  const before = seawallArtistsFor(rows, district, row, start, end);
  assert.equal(seawallArtistsFor(rows, district, row, start, end), before);
  rows[row] = rows[row].slice(0, start - 1) + ".".repeat(end - start + 2) + rows[row].slice(end + 1);
  const after = seawallArtistsFor(rows, district, row, start, end);
  assert.notEqual(after, before);
  for (const artist of after) {
    const pause = seawallArtistPosition(artist, artist.cycleSeconds * 1.5 - artist.offset);
    assert.equal(pause.activity, "kit");
    assert.equal(Math.floor(pause.y), row);
    assert.ok(pause.x > artist.limits[0] && pause.x < artist.limits[1]);
  }
});
