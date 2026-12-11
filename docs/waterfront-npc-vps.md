# Waterfront NPC life on the VPS

The nine Waterfront faction representatives share a UTC world schedule. Each has current work, meetings and off-duty time. D1 stores recent events and relationships for each NPC. The existing five-minute Worker schedule advances the world in 15-minute periods, even when everyone is offline or the VPS brain is unavailable. It can reconstruct up to 24 missed hours after an interruption.

The VPS polls the Worker over authenticated HTTPS, runs one request at a time against Ollama on loopback, and returns the result. Player questions about current work, recent events and relationships take priority when the next job is assigned. Background turns are staggered across the nine leaders, with at most one opportunity per leader each hour and no generated turn when the leader only has a routine to continue. Ollama can pick a listed action such as helping another leader. The game records vetted actions and events. Other questions continue through the existing leader chat and published Wiki sources.

## 1. Benchmark on the VPS

From the clean deploy checkout on merged `main`, confirm that Node 22+ is available on the service PATH and that Ollama already has the intended model. Use the same installed model for the benchmark and the daemon.

```bash
git pull --ff-only origin main
ollama list
/usr/bin/env node --version
getent passwd moonboys-waterfront >/dev/null ||
  useradd --system --home-dir /var/lib/moonboys-waterfront --shell /usr/sbin/nologin moonboys-waterfront
install -d -m 0755 /opt/moonboys-waterfront
install -d -m 0700 -o moonboys-waterfront -g moonboys-waterfront /var/lib/moonboys-waterfront
git archive HEAD -- scripts/waterfront-npc-brain.mjs scripts/waterfront-npc-benchmark.mjs   js/waterfront-faction-identities.mjs workers/moonboys-api/shared/read-bounded-json.mjs |
  tar -x -C /opt/moonboys-waterfront
runuser -u moonboys-waterfront -- env WATERFRONT_OLLAMA_MODEL=qwen3:4b-instruct   WATERFRONT_BRAIN_BENCHMARK=/var/lib/moonboys-waterfront/benchmark.json   /usr/bin/env node /opt/moonboys-waterfront/scripts/waterfront-npc-benchmark.mjs
```

This sends nine planning requests and a serial three-question burst to the installed model. Check `passed`, token throughput, per-call latency and queue delay. Use `burstRepliesWithin20Seconds` as a local capacity signal and allow margin for the Worker poll and network. A live player request can fall back to the saved journal after about 18 seconds. A structural pass is required to start the daemon. If a three-player burst is slow, start with `WATERFRONT_BRAIN_PLAN=0` to reserve the model for player dialogue. Schedules, memories, meetings and relationships still advance in this mode.

The benchmark receipt binds the hostname, model and inference settings. The daemon refuses to start without a matching successful receipt. Repeat the benchmark after changing the host, model or inference settings. The suspended service can catch up with routine events after restart.

## 2. Apply D1 and deploy the Worker from the VPS

Run from the same clean main checkout with the usual Wrangler credentials, after the benchmark passes. The migration command applies all listed pending files. For this release the expected new file is `150_waterfront_npc_life.sql`.

```bash
npm ci --no-audit --no-fund
npx --no-install wrangler d1 migrations apply wikicoms --remote   --config workers/moonboys-api/wrangler.toml
```

Create the shared brain credential once. It is separate from the deploy credentials and goes into the Worker secret store and a root-owned systemd environment file. The block stops if that file already exists. For later code deployments, use the existing file and go straight to the Worker deploy.

```bash
(
  set -euo pipefail
  test ! -e /etc/moonboys-waterfront.env
  umask 077
  brain_token=$(openssl rand -hex 32)
  printf '%s\n' "$brain_token" |
    npx --no-install wrangler secret put WATERFRONT_BRAIN_TOKEN --config workers/moonboys-api/wrangler.toml
  printf 'WATERFRONT_BRAIN_TOKEN=%s\nWATERFRONT_OLLAMA_MODEL=qwen3:4b-instruct\nWATERFRONT_BRAIN_PLAN=1\n'     "$brain_token" > /etc/moonboys-waterfront.env
)
```

Wrangler's secret command releases a version of the currently published Worker. Deploy the merged code next using the repository's provenance wrapper. Keep the existing `CLAN_LEADER_LORE_ENABLED` setting enabled for player chat.

```bash
node --input-type=module -e 'import { deployWorker } from "./scripts/deploy-worker-with-provenance.mjs"; deployWorker("moonboys-api", { keepVars: true });'
curl -fsS https://api.cryptomoonboys.com/deployment-info
```

If the benchmark used a different installed model, set `WATERFRONT_OLLAMA_MODEL` in `/etc/moonboys-waterfront.env` to that model before starting the service. Keep Ollama listening on `127.0.0.1:11434`; the VPS connects out to `https://api.cryptomoonboys.com`.

## 3. Start the service and check Waterfront

```bash
install -m 0644 scripts/waterfront-npc-brain.service /etc/systemd/system/moonboys-waterfront-brain.service
systemctl daemon-reload
systemctl enable --now moonboys-waterfront-brain.service
systemctl is-active moonboys-waterfront-brain.service
journalctl -u moonboys-waterfront-brain.service -n 25 --no-pager
```

After the website publishes, sign in to Waterfront and select a leader. Open their World journal and ask “What are you working on today?” Visit another leader to see a different job and journal. Until there are events for a particular relationship, the journal shows the current schedule and recent work.

The daemon polls about once every three seconds when idle, around 28,800 Worker requests per day at that cadence plus completions. Most polls do not change the simulation state. Stop the daemon with `systemctl stop moonboys-waterfront-brain.service` to suspend local inference. The Worker schedule and saved journals keep working. Restart the same service to resume. Repeat the file installation and restart on future daemon updates.
