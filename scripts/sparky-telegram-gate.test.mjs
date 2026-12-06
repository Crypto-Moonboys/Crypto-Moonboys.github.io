import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");
test("legacy SPARKY public chat is retired without Telegram gate", () => {
  const html = read("sparky.html");
  assert.match(html, /http-equiv="refresh" content="0; url=\/ai-user\.html"/);
  assert.match(html, /window\.location\.replace\('\/ai-user\.html'\)/);
  assert.doesNotMatch(html, /sparky-chat\.js|data-sparky-chat|data-sparky-telegram-login|\/public\/npc-chat/);
});
test("SWARMSY hosts the dedicated Telegram-gated website chat", () => {
  const html = read("swarmsy.html");
  assert.match(html, /<section\b[^>]*data-swarmsy-chat\b/);
  assert.match(html, /data-chat-signin\s+hidden/);
  assert.match(html, /data-chat-login>Sign in with Telegram<\/button>/);
  assert.match(html, /data-chat-workspace\s+hidden/);
  assert.match(html, /data-chat-form/);
  assert.match(html, /src="\/js\/swarmsy-chat\.js(?:\?[^"]*)?"/);
  assert.match(html, /src="\/js\/site-shell\.js"/);
  assert.doesNotMatch(html, /href="\/sparky\.html"/);
  assert.doesNotMatch(html, /sparky-chat\.js|data-sparky-chat|\/public\/npc-chat/);
});


test("shared navigation offers Creator Studio and PC installation remains separately documented", () => {
  const home = read("index.html");
  const shell = read("js/site-shell.js");
  const studio = read("ai-user.html");
  const readme = read("README.md");
  // The streamlined homepage uses the shared navigation instead of legacy cards.
  assert.match(home, /src="\/js\/site-shell\.js"/);
  assert.doesNotMatch(home, /SWARMSY Ai WILL BLOW YOU UP|SWARMSY helps you name it, shape it, create it and keep YOU moving 24\/7/);
  assert.match(shell, /sparkyAgent\.href = '\/ai-user\.html'/);
  assert.match(shell, /Start a campaign with the SPARKY AI Creator Studio/);
  assert.match(studio, /No software installation/);
  assert.match(studio, /id="copy-prompt"/);
  assert.match(studio, /id="open-provider"[^>]*href="https:\/\/chatgpt\.com\/"/);
  assert.match(studio, /src="\/js\/site-shell\.js"/);
  assert.doesNotMatch(studio, /data-chat-signin|data-chat-login|data-chat-workspace|data-chat-form|data-swarmsy-chat|\/js\/swarmsy-chat\.js/);
  assert.match(readme, /https:\/\/github\.com\/Crypto-Moonboys\/SWARMSY-Ai/);
  assert.match(readme, /optional separate installation/);
  assert.match(readme, /Retired website chatbot/);
  assert.match(readme, /no automatic account sync/);
});
