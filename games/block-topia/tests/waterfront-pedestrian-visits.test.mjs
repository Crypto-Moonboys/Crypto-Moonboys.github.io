import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = name => readFileSync(new URL("../waterfront/" + name, import.meta.url), "utf8");
const mapScript = source("map.js");
const findRoute = mapScript.slice(mapScript.indexOf("function findRoute("), mapScript.indexOf("function walkTo("));

function scene() {
  const math = Object.create(Math);
  let random = 0;
  math.random = () => random;
  const { pedestrianPosition, pedestrianDoors, pedestrianMotion, pedestrianPaceMultiplier, isPedestrianRoamer, waterfrontRoamers } =
    runInNewContext(findRoute + "\n" + source("harbor-art.js") + "\n({ pedestrianPosition, pedestrianDoors, pedestrianMotion, pedestrianPaceMultiplier, isPedestrianRoamer, waterfrontRoamers })", {
      URL, Math: math, directions: { up: [0, -1], left: [-1, 0], down: [0, 1], right: [1, 0] },
      window: {}, document: { baseURI: "https://localhost/" },
    });
  const rows = [".s.g", "rrrr", "rrrr"];
  const district = { tiles: { r: { walkable: true } } };
  const route = [{ x: 0, y: 2 }, { x: 1, y: 2 }, { x: 2, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 2 }, { x: 1, y: 2 }];
  return { rows, district, route, pedestrianPosition, pedestrianDoors, pedestrianMotion,
    pedestrianPaceMultiplier, isPedestrianRoamer, waterfrontRoamers, random: value => { random = value; } };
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
