(function () {
  'use strict';

  const app = document.getElementById('moonpet-app');
  if (!app) return;

  // Frame timing and action coverage follow the approved Moonpet OS VFX kit.
  const durations = Object.freeze({
    "victory": 1220,
    "defeat": 1040,
    "xp": 850,
    "gems": 1060,
    "gold": 890,
    "bonus": 1180,
    "unlock": 1060,
    "hatch": 1300,
    "evolution": 1370,
    "streak": 900,
    "rank": 1130,
    "crest": 1100,
    "attack": 560,
    "guard": 650,
    "travel": 780,
    "mission": 940,
    "tap": 320,
    "navigate": 430,
    "affection": 680,
    "feed": 700,
    "energy": 640,
    "clean": 680,
    "sleep": 860,
    "train": 720,
    "voice": 490,
    "radio": 500,
    "craft": 760,
    "equip": 710,
    "sync": 550,
    "blocked": 520,
    "damage": 670,
    "heal": 720
  });

  const actionCues = Object.freeze({
    "adopt": "hatch",
    "hatch": "hatch",
    "incubate": "energy",
    "feed": "feed",
    "use_item": "feed",
    "play": "affection",
    "cuddles": "affection",
    "clean": "clean",
    "sleep": "sleep",
    "train": "train",
    "work": "train",
    "energy_drink": "energy",
    "dance": "radio",
    "radio_request": "radio",
    "garden_plant": "equip",
    "garden_harvest": "bonus",
    "daily_chest": "bonus",
    "daily_completion_claim": "bonus",
    "buy_pet_slot": "unlock",
    "cosmetic_unlock": "unlock",
    "switch_pet_slot": "navigate",
    "delete_pet_slot": "navigate",
    "contract_start": "travel",
    "adventure": "travel",
    "run_start": "travel",
    "daily_run_start": "travel",
    "expedition": "travel",
    "district_mission": "travel",
    "event_chain": "travel",
    "contract_step": "travel",
    "run_step": "travel",
    "contract_claim": "bonus",
    "finale_claim": "bonus",
    "seasonal_boss_claim": "bonus",
    "weekly_boss_claim": "bonus",
    "bounty_claim": "bonus",
    "weekly_bounty_claim": "bonus",
    "season_claim": "bonus",
    "finale_start": "attack",
    "finale_retry": "attack",
    "arena_start": "attack",
    "kaiju_start": "attack",
    "finale_step": "attack",
    "arena_move": "attack",
    "event_recover": "sync",
    "event_close": "sync",
    "random_event": "travel",
    "daily_run_tactic": "equip",
    "run_extract": "travel",
    "arena_matchmake": "sync",
    "arena_ready": "sync",
    "kaiju_matchmake": "sync",
    "activity_start": "sync",
    "arena_forfeit": "navigate",
    "arena_queue_cancel": "navigate",
    "kaiju_queue_cancel": "navigate",
    "kaiju_match_cancel": "navigate",
    "activity_cancel": "navigate",
    "kaiju_card": "guard",
    "seasonal_boss": "attack",
    "weekly_boss": "attack",
    "activity_claim": "mission",
    "house_place": "equip",
    "furniture_arrange": "equip",
    "furniture_place": "equip",
    "furniture_remove": "equip",
    "equip": "equip",
    "style_equip": "equip",
    "furniture_buy": "gold",
    "market_buy": "gold",
    "buy": "gold",
    "trade": "gold",
    "gear_upgrade": "craft",
    "craft": "craft",
    "notification_set": "tap",
    "rename": "tap",
    "evolve": "evolution",
    "rare_morph": "evolution"
  });

  const moveCues = Object.freeze({
    "arena_move": {
      "field": "move",
      "cues": {
        "ah": "attack",
        "ab": "attack",
        "sp": "attack",
        "bh": "guard",
        "bb": "guard",
        "ch": "energy"
      }
    },
    "finale_step": {
      "field": "move",
      "cues": {
        "strike": "attack",
        "surge": "attack",
        "guard": "guard",
        "patch": "heal"
      }
    },
    "contract_step": {
      "field": "choice",
      "cues": {
        "cover": "guard",
        "bold": "attack",
        "search": "travel",
        "prepare_scout": "travel",
        "rest": "heal",
        "prepare_patch": "heal",
        "abandon": "navigate"
      }
    },
    "daily_run_tactic": {
      "field": "tactic_id",
      "cues": {
        "guardian": "guard",
        "striker": "attack",
        "scavenger": "equip"
      }
    },
    "run_step": {
      "field": "choice_key",
      "cues": {
        "fight": "attack",
        "challenge": "attack",
        "confront": "attack",
        "boss": "attack",
        "hide": "guard",
        "rest": "sleep",
        "search": "travel",
        "explore": "travel",
        "sneak": "travel",
        "sneak_past": "travel",
        "leave": "travel",
        "ignore": "travel",
        "retreat": "travel",
        "escape": "travel",
        "shortcut": "travel",
        "safe_route": "travel",
        "speed_route": "travel",
        "risk_route": "travel",
        "scan_cache": "travel",
        "open_cache": "travel",
        "loot": "travel",
        "steal_loot": "travel",
        "gamble": "travel",
        "trade": "gold",
        "buy_supplies": "gold",
        "help_artist": "affection",
        "tag_wall": "craft"
      }
    },
    "incubate": {
      "field": "care_type",
      "cues": {
        "warm": "energy",
        "talk": "voice",
        "music": "radio",
        "rest": "sleep"
      }
    },
    "activity_start": {
      "field": "activity_type",
      "cues": {
        "sleep": "sleep",
        "train": "train"
      }
    },
    "kaiju_card": {
      "field": "card_key",
      "cues": {
        "big-daddy-kong": "guard",
        "god-dzilla": "guard",
        "jet-jaguar": "guard",
        "mc-rodan": "guard",
        "mf-gidorah": "guard",
        "moth-def": "guard",
        "mecha-zilla": "guard"
      }
    }
  });

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const loaded = new Map();
  const active = [];
  const displayedResults = new Set();
  const cell = 160;
  const frameCount = 12;
  const maximumVisible = 5;
  const spriteLoadTimeoutMs = 15000;
  const labels = { win: 'Victory', loss: 'Defeat', draw: 'Draw' };
  const matchCues = { win: 'victory', loss: 'defeat', draw: 'guard' };
  const wonReasons = new Set([
    'boss_defeated', 'district_boss_defeated', 'seasonal_boss_defeated',
    'finale_won', 'contract_completed', 'run_completed', 'daily_run_completed',
  ]);
  const lostReasons = new Set([
    'finale_failed', 'finale_lost', 'contract_failed', 'run_failed', 'daily_room_failed', 'district_mission_setback',
  ]);
  const unlockedReasons = new Set(['pet_slot_purchased', 'cosmetic_unlocked']);
  const rewardCues = [
    ['pet_xp', 'xp', 'Pet XP'],
    ['moon_crystals', 'gems', 'gems'],
    ['moon_gold', 'gold', 'Moon Gold'],
    ['arcade_xp', 'xp', 'Arcade XP'],
    ['community_xp', 'xp', 'Community XP'],
    ['style_tokens', 'equip', 'Style'],
  ];

  function sprite(id) {
    if (!loaded.has(id)) {
      loaded.set(id, new Promise(resolve => {
        const art = new Image();
        const timer = setTimeout(() => {
          finish(null);
          art.removeAttribute('src');
        }, spriteLoadTimeoutMs);
        function finish(image) {
          clearTimeout(timer);
          art.onload = art.onerror = null;
          if (!image) loaded.delete(id);
          resolve(image);
        }
        art.onload = () => finish(art);
        art.onerror = () => finish(null);
        art.src = '/art/moonpet-fx/' + id + '-sprite-runtime.webp';
      }));
    }
    return loaded.get(id);
  }

  function framePoint(anchor, offset = 0, spread = 0, rise = 0) {
    if (anchor) {
      const box = anchor.getBoundingClientRect();
      return { x: box.right - Math.min(box.width / 2, 13), y: box.top + box.height / 2 };
    }
    const region = app.querySelector('.viewport');
    const box = region?.getBoundingClientRect();
    const view = box?.width && box?.height ? box : app.getBoundingClientRect();
    const inset = Math.min(54, innerWidth / 2);
    const center = Math.max(inset + spread, Math.min(innerWidth - inset - spread, view.left + view.width / 2));
    const height = Math.max(85, Math.min(innerHeight - 118, view.top + view.height * .4));
    return { x: center + offset, y: height + rise };
  }

  function clearAll() {
    while (active.length) active[0].clear();
  }

  function play(id, options = {}) {
    if (!Object.hasOwn(durations, id) || document.hidden || !app.isConnected) return;
    const size = options.size ?? 80;
    const position = framePoint(options.anchor, options.offset, options.spread, options.rise);
    const fx = document.createElement('div');
    fx.className = 'moonpet-vfx';
    fx.dataset.moonpetEffect = id;
    fx.setAttribute('aria-hidden', 'true');
    fx.style.left = position.x + 'px';
    fx.style.top = position.y + 'px';
    fx.style.setProperty('--moonpet-vfx-size', size + 'px');

    if (options.label) {
      const caption = document.createElement('span');
      caption.className = 'moonpet-vfx-label';
      caption.textContent = options.label;
      fx.append(caption);
    }
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = cell;
    fx.prepend(canvas);
    const context = canvas.getContext('2d');
    if (!context) return;

    let raf = 0;
    let timer = 0;
    const job = {
      clear() {
        cancelAnimationFrame(raf);
        clearTimeout(timer);
        fx.remove();
        const index = active.indexOf(job);
        if (index >= 0) active.splice(index, 1);
      },
    };
    if (active.length >= maximumVisible) active[0].clear();
    active.push(job);
    const fullscreen = document.fullscreenElement;
    (fullscreen?.contains(app) ? fullscreen : document.body).append(fx);
    // A quiet fallback acknowledges a first tap while its sprite is loading.
    if (options.anchor) fx.classList.add('moonpet-vfx-loading');
    sprite(id).then(art => {
      if (!fx.isConnected) return;
      if (!art || document.hidden) {
        job.clear();
        return;
      }
      fx.classList.remove('moonpet-vfx-loading');
      const duration = durations[id];
      function draw(frame) {
        const x = frame % 4 * cell, y = Math.floor(frame / 4) * cell;
        context.clearRect(0, 0, cell, cell);
        context.drawImage(art, x, y, cell, cell, 0, 0, cell, cell);
      }
      if (motion.matches) {
        draw(4);
        timer = setTimeout(job.clear, options.anchor ? 180 : 500);
        return;
      }
      let started;
      let previousFrame = -1;
      function tick(time) {
        if (document.hidden) {
          job.clear();
          return;
        }
        started ??= time;
        const elapsed = time - started;
        if (elapsed >= duration) {
          job.clear();
          return;
        }
        const frame = Math.floor(elapsed * frameCount / duration);
        if (frame !== previousFrame) {
          draw(frame);
          previousFrame = frame;
        }
        raf = requestAnimationFrame(tick);
      }
      raf = requestAnimationFrame(tick);
    });
  }

  function actionCue(action, payload) {
    const group = Object.hasOwn(moveCues, action) ? moveCues[action] : null;
    const value = group && payload?.[group.field];
    return group && Object.hasOwn(group.cues, value) ? group.cues[value]
      : Object.hasOwn(actionCues, action) ? actionCues[action] : 'tap';
  }

  function firstPresentation(key) {
    if (displayedResults.has(key)) return false;
    displayedResults.add(key);
    if (displayedResults.size > 40) displayedResults.delete(displayedResults.values().next().value);
    return true;
  }

  function matchResult(view) {
    const id = view?.battle_id || view?.match_id;
    const outcome = view?.outcome;
    if (!id || !Object.hasOwn(matchCues, outcome)) return null;
    const key = (view.battle_id ? 'arena:' : 'kaiju:') + id;
    if (!firstPresentation(key)) return null;
    return { id: matchCues[outcome], label: labels[outcome], size: 175 };
  }

  function combatTransition(before, after) {
    const arena = after?.arena_result;
    if (arena?.battle_id && before?.arena?.battle_id === arena.battle_id) return matchResult(arena);
    const kaiju = after?.kaiju?.result;
    if (kaiju?.match_id && before?.kaiju?.match?.match_id === kaiju.match_id) return matchResult(kaiju);
    return null;
  }

  function primaryEffect(action, payload, result, before, after, ceremony) {
    if (ceremony && ceremony.kind !== 'signal') {
      return { id: ['egg', 'hatch'].includes(ceremony.kind) ? 'hatch' : 'evolution', size: 162 };
    }
    const match = matchResult(result.battle) || matchResult(result.match) || combatTransition(before, after);
    if (match) return match;
    if (wonReasons.has(result.reason)) return { id: 'victory', label: 'Victory', size: 175 };
    if (lostReasons.has(result.reason)) return { id: 'defeat', label: 'Defeat', size: 164 };
    if (unlockedReasons.has(result.reason) || (action === 'cosmetic_unlock' && result.cosmetic)) return { id: 'unlock', label: 'Unlocked', size: 142 };
    const samePet = before?.pet?.pet_id && before.pet.pet_id === after?.pet?.pet_id;
    if (samePet && Number(after.pet.level) > Number(before.pet.level)) {
      return { id: 'rank', label: 'Level ' + after.pet.level, size: 142 };
    }
    if (samePet && Number(after.pet.streak_days) > Number(before.pet.streak_days)) {
      return { id: 'streak', label: 'Streak ' + after.pet.streak_days, size: 116 };
    }
    if (result.daily_journey?.accepted
      || (samePet && before?.weekly_journey && after?.weekly_journey?.weekly_crest_awarded && !before.weekly_journey.weekly_crest_awarded)) {
      return { id: 'crest', size: 125 };
    }
    if (result.reward_pending === true) return { id: 'sync', size: 65 };
    if (Number(result.damage) > 0 && result.participation_only !== true) {
      return { id: 'damage', label: Number(result.damage).toLocaleString() + ' damage', size: 100 };
    }
    if (['adopt', 'hatch', 'evolve', 'rare_morph'].includes(action)) return { id: 'sync', size: 65 };
    const id = actionCue(action, payload);
    return { id, size: id === 'bonus' ? 135 : id === 'tap' ? 52 : 96 };
  }

  function showResult(action, payload, result, before, after, rewards, ceremony = null) {
    if (!result || result.duplicate) return;
    if (result.accepted !== true) {
      play('blocked', { size: 70 });
      return;
    }
    const rewardsToShow = [];
    const amounts = { ...rewards };
    if (result.pet_xp_awarded != null) amounts.pet_xp = result.pet_xp_awarded;
    if (amounts.community_xp == null) amounts.community_xp = result.xp_awarded;
    const primary = primaryEffect(action, payload, result, before, after, ceremony);
    for (const [key, id, title] of rewardCues) {
      const amount = Number(amounts[key]);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      rewardsToShow.push({ id, label: '+' + amount.toLocaleString() + ' ' + title, size: 88 });
    }
    const priorRun = before?.run;
    const latestRun = result.run || after?.run;
    const scoreAdded = priorRun?.run_id && priorRun.run_id === latestRun?.run_id
      ? Number(latestRun.score) - Number(priorRun.score) : 0;
    if (['run_step', 'daily_run_tactic'].includes(action) && Number.isFinite(scoreAdded) && scoreAdded > 0) {
      rewardsToShow.push({ id: 'xp', label: '+' + scoreAdded.toLocaleString() + ' Score', size: 88 });
    }
    const priorContract = before?.contracts?.run;
    const latestContract = after?.contracts?.run;
    if (action === 'contract_step' && result.reason === 'contract_completed'
      && priorContract?.contract_id && priorContract.contract_id === latestContract?.contract_id
      && Number(latestContract.rank_points) > 0) {
      rewardsToShow.push({ id: 'xp', label: '+' + Number(latestContract.rank_points).toLocaleString() + ' Rank points', size: 88 });
    }
    play(primary.id, primary);
    const extra = rewardsToShow.slice(0, maximumVisible - 1);
    const stride = Math.max(0, Math.min(108, (innerWidth - 108) / Math.max(1, extra.length - 1)));
    const spread = stride * Math.max(0, extra.length - 1) / 2;
    extra.forEach((effect, index) => play(effect.id, { ...effect, offset: index * stride - spread, spread, rise: 76 }));
  }

  function showLiveResult(before, after) {
    if (!before?.pet?.pet_id || before.pet.pet_id !== after?.pet?.pet_id) return;
    const match = combatTransition(before, after);
    if (match) play(match.id, match);
  }

  function showNotice(notice) {
    if (!notice?.key || !['feature', 'job', 'achievement', 'season_reward'].includes(notice.type)) return;
    if (!firstPresentation('notice:' + notice.key)) return;
    const id = notice.type === 'season_reward' ? 'bonus' : notice.type === 'achievement' ? 'crest' : 'unlock';
    play(id, { size: 125 });
  }

  app.addEventListener('click', event => {
    const control = event.target.closest?.('button, a[href], summary, [role="button"]');
    if (!control || control.matches(':disabled, [aria-disabled="true"]')) return;
    const { utility, deskScreen, screen, jump, localEmote } = control.dataset;
    let effect = 'tap';
    if (utility === 'sync' || control.id === 'moonpet-desk-refresh') effect = 'sync';
    else if (utility === 'audio' || utility === 'radio' || localEmote === 'groove' || control.id === 'moonpet-desk-mute') effect = 'radio';
    else if (control.id === 'moonpet-pocket-talk') effect = 'voice';
    else if (localEmote || control.hasAttribute('data-pet-greet') || control.id === 'moonpet-canvas') {
      effect = localEmote === 'stretch' ? 'train' : 'affection';
    } else if (deskScreen || screen || jump || control.matches('a[href], summary, #moonpet-desk-next, #moonpet-desk-previous, #moonpet-desk-enter, #moonpet-desk-exit')) effect = 'navigate';
    play(effect, { anchor: control, size: 38 });
  }, true);

  app.addEventListener('change', event => {
    if (event.target.matches?.('select, input[type="checkbox"], input[type="radio"]')) {
      play('tap', { anchor: event.target, size: 34 });
    }
  }, true);

  document.addEventListener('visibilitychange', () => { if (document.hidden) clearAll(); });
  addEventListener('pagehide', clearAll);
  window.MoonpetEffects = Object.freeze({ showResult, showLiveResult, showNotice, play });
}());
