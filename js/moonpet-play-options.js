(function (root) {
  'use strict';

  // Navigation only. Opening a route never issues a gameplay request or reward.
  function route(next) {
    var key = [next && next.key, next && next.action, next && next.callback_data].filter(Boolean).join(' ').toLowerCase();
    var routes = [
      [/daily.completion/, 'missions', 'daily-completion'],
      [/finale/, 'missions', 'season-finale'],
      [/weekly[_-]journey/, 'missions', 'weekly-journey'],
      [/daily[_-]journey|daily[_-]objectives/, 'missions', 'daily-objectives'],
      [/daily[_-]run|daily_(combat|explorer|extraction|boss)/, 'explore', 'moon-run'],
      [/contract/, 'missions', 'contracts'],
      [/district/, 'explore', 'districts'],
      [/event.chain|story/, 'explore', 'story-chains'],
      [/seasonal.boss/, 'explore', 'seasonal-boss'],
      [/weekly.boss|pet:boss/, 'explore', 'weekly-boss'],
      [/adventure/, 'explore', 'adventure'],
      [/random.event|pet:event/, 'explore', 'street-event'],
      [/arena/, 'explore', 'arena'], [/kaiju/, 'explore', 'kaiju'],
      [/activity|timed/, 'work', 'timed-activity'],
      [/run/, 'explore', 'moon-run'],
      [/job|work|bank/, 'work', 'jobs'],
      [/bount/, 'economy', 'bounties'], [/expedition/, 'economy', 'expedition'],
      [/craft/, 'economy', 'crafting'], [/material/, 'economy', 'materials'],
      [/market/, 'economy', 'market'], [/trade/, 'economy', 'trade'],
      [/cosmetic/, 'economy', 'style-lab'], [/gear|upgrade/, 'economy', 'equipment'],
      [/shop|buy|equip/, 'economy', 'shop'],
      [/use.item|inventory/, 'economy', 'inventory'],
      [/daily.chest|daily.cache/, 'home', 'care'],
      [/incubat|hatch/, 'home', 'incubation'],
      [/egg_emotes/, 'home', 'pet-emotes'],
      [/feed|sleep|clean|play|health|train|care|dance|cuddle|energy.drink/, 'home', 'care'],
      [/rare.morph/, 'profile', 'rare-morph'],
      [/evol/, 'profile', 'evolution'], [/season/, 'profile', 'season'],
      [/achievement|trait/, 'missions', 'achievements'], [/mission/, 'missions', 'missions'],
    ];
    for (var entry of routes) if (entry[0].test(key)) return { screen: entry[1], focus: entry[2] };
    return { screen: 'home', focus: 'care' };
  }

  function objectiveRoutes(key, snapshot) {
    var id = String(key || '').replace(/^mission:/, '').split(':')[0];
    var s = snapshot || {}, g = s.guidance || {};
    // Omitted Explore data is deferred authority, not evidence of a lock or
    // an available run. These buttons only navigate; Explore resolves the gates.
    var partial = Boolean(s.hydration && s.hydration.full === false);
    var deferredDaily = partial && !Object.prototype.hasOwnProperty.call(s, 'daily_run') && !Object.prototype.hasOwnProperty.call(s, 'run');
    if (deferredDaily && /^daily_(combat|explorer|extraction|boss)$/.test(id)) {
      return [Object.assign({ title: 'OPEN OFFICIAL DAILY RUN', detail: 'Open Explore to check today’s official attempt, saved run and requirements for this pet. Only the official Daily Run advances this goal; Contracts do not.' }, route({ key: id }))];
    }
    if (deferredDaily && id === 'weekly_run') {
      return [Object.assign({ title: 'OPEN MOON RUNS', detail: 'Open Explore to check saved runs, energy and official Daily Run availability. Standard run completions/extractions and official Daily Run finishes count; Contracts do not.' }, route({ key: id }))];
    }
    if (partial && id === 'weekly_boss_attempt' && !Object.prototype.hasOwnProperty.call(g, 'weekly_boss')) {
      return [Object.assign({ title: 'OPEN WEEKLY BOSS', detail: 'Open Explore to check the boss’s level, energy, daily attack and weekly reset requirements. Seasonal raids are separate.' }, route({ key: id }))];
    }
    if (snapshot && /^daily_(combat|explorer|extraction|boss)$/.test(id)) {
      var daily = s.daily_run || {}, currentPet = s.pet && s.pet.pet_id;
      var ownRun = daily.pet_id && daily.pet_id === currentPet;
      var playable = Boolean(daily.available || daily.resumable && ownRun && s.run && s.run.run_id === daily.run_id && (runAvailability(s).step || s.run.settlement_pending && runAvailability(s).extract));
      var title = daily.available ? 'OPEN OFFICIAL DAILY RUN' : playable ? s.run.settlement_pending ? 'FINISH SAVED DAILY RUN' : 'CONTINUE OFFICIAL DAILY RUN' : 'CHECK OFFICIAL DAILY RUN';
      var detail = 'Only today’s official Daily Run for this pet advances this goal. Contracts and standard Moon Runs do not.';
      if (daily.attempted && !daily.resumable) {
        title = 'DAILY ATTEMPT USED';
        detail = 'Unfinished official run goals wait until the next UTC day. Continue Contracts for repeatable play; they do not advance this goal.';
      } else if (daily.pet_id && !ownRun) {
        detail = 'This account’s official attempt belongs to another pet. Its progress stays with that source pet; switching pets does not grant another attempt.';
      } else if (s.run && !playable) {
        detail = 'Finish the saved run first. Only a new official attempt for this pet and UTC day can advance this goal.';
      }
      return [Object.assign({ title: title, detail: detail, available: playable }, route({ key: id }))];
    }
    var targets = {
      weekly_care: [['CARE', 'care', 'Accepted Feed, Play, Clean or Sleep actions count.']],
      weekly_training: [['TRAINING', 'train', 'Use the Train care action. A timed activity is a separate action.']],
      weekly_run: [['MOON RUNS', 'run', 'Accepted standard run completions/extractions and official Daily Run finishes count. Contracts do not.']],
      weekly_boss_attempt: [['WEEKLY BOSS', 'weekly_boss', 'Use an available Weekly Boss attack. Seasonal raids are separate.']],
      weekly_check_in: [['DAILY CACHE', 'daily_chest', 'Collect Daily Cache on two UTC days. One account cache is available each day.']],
      'pet-daily-shop': [['SHOP', 'shop', 'Buy new permanent gear. Market, crafting and free switches do not count.'], ['EQUIPMENT', 'gear_upgrade', 'An accepted equipment upgrade also counts.']],
      'pet-daily-adventure': [['ADVENTURE', 'adventure'], ['MOON RUN', 'run'], ['DISTRICTS', 'district'], ['STORY CHOICES', 'story'], ['SEASONAL RAID', 'seasonal_boss']],
      'pet-daily-bank': [['PET JOBS', 'work', 'Reach 50 Moon Gold once today. The goal stays complete if you spend gold later.'], ['DAILY CACHE', 'daily_chest', 'An unclaimed Daily Cache adds 40 Moon Gold.']],
    };
    var routes = !Object.prototype.hasOwnProperty.call(targets, id)
      ? [Object.assign({ title: 'OPEN OBJECTIVE ROUTE' }, route({ key: key }))]
      : targets[id].map(function (entry) { return Object.assign({ title: 'OPEN ' + entry[0], detail: entry[2] || 'Accepted actions count. Check this route’s energy, cooldown and level requirements.' }, route({ key: entry[1] })); });
    if (!snapshot) return routes;
    var careEvents = { daily_care: ['feed', 'play', 'clean', 'sleep'], weekly_care: ['feed', 'play', 'clean', 'sleep'], weekly_training: ['train'] };
    var available, waiting;
    if (Object.prototype.hasOwnProperty.call(careEvents, id)) {
      available = bountyRouteOptions({ event_types: careEvents[id] }, s).some(function (entry) { return entry.available; });
      waiting = 'Qualifying care is waiting on cooldowns, energy or a background activity. Open care to check; Contracts remain replayable.';
    } else if (id === 'weekly_check_in') {
      available = Boolean(g.daily_cache && g.daily_cache.available);
      waiting = 'Daily Cache is not available now. This target needs cache claims on two UTC days; switching pets cannot claim another account cache today.';
    } else if (id === 'weekly_boss_attempt') {
      available = Boolean(g.weekly_boss && g.weekly_boss.available);
      waiting = 'No Weekly Boss attack is available now. Open the boss panel for its level, energy, daily attack and weekly reset requirements.';
    } else if (id === 'weekly_run') {
      var sourceMatches = !s.run || !s.run.pet_id && !(s.run.source_pet && s.run.source_pet.pet_id)
        || (s.run.source_pet && s.run.source_pet.pet_id || s.run.pet_id) === (s.pet && s.pet.pet_id);
      available = sourceMatches && (s.run ? runAvailability(s).step || runAvailability(s).extract : Number(s.pet && s.pet.energy) >= 12 || Boolean(s.daily_run && s.daily_run.available));
      waiting = sourceMatches ? 'Restore run energy or check the official Daily Run availability. Contracts do not count toward this target.' : 'The saved run credits its original pet. Finish it before starting a qualifying run for this pet.';
    }
    if (available !== undefined) routes = routes.map(function (entry) {
      return Object.assign({}, entry, { available: Boolean(available), title: available ? entry.title : entry.title.replace(/^OPEN /, 'CHECK '), detail: available ? entry.detail : waiting });
    });
    return routes;
  }

  function bountyRoutes(bounty) {
    var labels = { feed: 'CARE', play: 'CARE', clean: 'CARE', sleep: 'CARE', train: 'CARE', work: 'PET JOBS',
      random_event: 'STREET EVENT', activity_claim: 'TIMED ACTIVITY', run_complete: 'MOON RUN', run_extract: 'MOON RUN',
      adventure: 'ADVENTURE', daily_chest: 'DAILY CACHE', kaiju_battle: 'KAIJU', weekly_boss: 'WEEKLY BOSS',
      seasonal_boss: 'SEASONAL RAID', use_item: 'INVENTORY', use_item_reward: 'INVENTORY' };
    var destinations = [];
    (bounty.event_types || []).forEach(function (event) {
      if (!Object.prototype.hasOwnProperty.call(labels, event)) return;
      var target = route({ key: event });
      if (!destinations.some(function (entry) { return entry.screen === target.screen && entry.focus === target.focus; })) {
        destinations.push(Object.assign({ title: 'OPEN ' + labels[event] }, target));
      }
    });
    return destinations;
  }

  function runAvailability(snapshot) {
    var s = snapshot || {}, run = s.run;
    var source = Boolean(run && run.source_available !== false);
    var energy = Number(run && run.source_pet ? run.source_pet.energy : s.pet && s.pet.energy || 0);
    var progress = run && (run.daily ? Number(run.current_room != null ? run.current_room : run.depth || 0) : Number(run.depth || 0));
    return { step: source && !run.settlement_pending && (Boolean(run.daily) || energy > 0), extract: source && progress > 0 };
  }

  function itemMealCooldown(snapshot, item) {
    if (!item || !['street_pizza', 'moon_burger', 'garden_veggies'].includes(item.key || item.item_key)) return null;
    return (snapshot && snapshot.cooldowns && snapshot.cooldowns.entries || []).find(function (entry) {
      return entry && entry.key === 'action:meal' && Number(entry.remaining_seconds) > 0;
    }) || null;
  }

  function hasUsableBagItem(snapshot) {
    return (snapshot.inventory || []).some(function (item) {
      return item && (item.usable || item.kind === 'usable_item')
        && Number(item.count == null ? item.quantity : item.count) > 0 && !itemMealCooldown(snapshot, item);
    });
  }

  // Recommendations only. The server still validates every gameplay action.
  function bountyRouteOptions(bounty, snapshot) {
    var s = snapshot || {}, g = s.guidance || {}, energy = Number(s.pet && s.pet.energy || 0);
    var ready = function (event) {
      if (!s.adopted || !s.lifecycle || s.lifecycle.phase === 'egg') return false;
      var cooldown = (s.cooldowns && s.cooldowns.entries || []).some(function (entry) {
        return entry && entry.key === 'action:' + event && Number(entry.remaining_seconds) > 0;
      });
      if (cooldown) return false;
      if (['feed', 'play', 'clean'].includes(event)) return true;
      if (event === 'sleep' || event === 'train') return !(g.activity && g.activity.status === 'active') && (event !== 'train' || energy >= 18);
      if (event === 'work') return (g.jobs || []).some(function (job) { return job.available; });
      if (event === 'random_event') return Boolean(s.encounter && (s.encounter.choices || []).some(function (choice) { return !choice.preview || choice.preview.available !== false; }));
      if (event === 'activity_claim') return Boolean(g.activity && g.activity.ready);
      if (event === 'run_complete' || event === 'run_extract') return s.run
        ? !s.run.daily && (runAvailability(s).step || runAvailability(s).extract)
        : energy >= 12;
      if (event === 'adventure') return Boolean(s.adventure && s.adventure.available && (s.adventure.choices || []).some(function (choice) { return !choice.preview || choice.preview.available !== false; }));
      if (event === 'daily_chest') return Boolean(g.daily_cache && g.daily_cache.available);
      if (event === 'weekly_boss') return Boolean(g.weekly_boss && g.weekly_boss.available);
      if (event === 'seasonal_boss') {
        var boss = s.live_systems && s.live_systems.seasonal_boss;
        return Boolean(boss && boss.available && (boss.pending_move && boss.retry_energy_charged ||
          (boss.choices || [{ key: 'strike', energy: 18 }]).some(function (choice) {
            return (!boss.pending_move || choice.key === boss.pending_move) && energy >= choice.energy;
          })));
      }
      if (event === 'kaiju_battle') {
        var capability = s.capabilities && s.capabilities.systems && s.capabilities.systems.kaiju;
        return s.capabilities_version === 1 && Boolean(capability && capability.state === 'AVAILABLE' && capability.unlocked === true && capability.active === true);
      }
      if (event === 'use_item' || event === 'use_item_reward') return hasUsableBagItem(s);
      return false;
    };
    return bountyRoutes(bounty).map(function (target) {
      var available = (bounty.event_types || []).some(function (event) {
        var destination = route({ key: event });
        return destination.screen === target.screen && destination.focus === target.focus && ready(event);
      });
      return Object.assign({}, target, { available: available,
        detail: available ? 'A qualifying action is available in the latest game state. Review its costs before playing.' : 'No qualifying action is ready here now. Open to review its unlocks, cooldowns or resources; Contracts remain available.' });
    });
  }

  function bagStackSpace(snapshot, itemKey) {
    var item = (snapshot.inventory || []).find(function (entry) { return (entry.key || entry.item_key) === itemKey; }) || {};
    var count = Math.max(0, Math.floor(Number(item.count == null ? item.quantity : item.count) || 0));
    return 999999 - count;
  }

  function craftingGoal(snapshot, recipeKey) {
    var s = snapshot || {}, economy = s.guidance && s.guidance.economy || {};
    var recipe = (s.live_systems && s.live_systems.crafting || []).find(function (r) { return r.key === recipeKey; });
    if (!s.adopted || !recipe || !recipe.output) return null;
    var amount = function (n) { return Math.max(0, Math.floor(Number(n) || 0)); };
    var label = function (key) { return String(key).replace(/_/g, ' '); };
    var ingredients = Object.entries(recipe.cost || {}).map(function (entry) {
      var material = (s.materials || []).find(function (m) { return m.key === entry[0]; }) || {};
      var owned = amount(material.quantity), required = amount(entry[1]);
      return { key: entry[0], title: material.label || label(entry[0]), owned: owned, required: required, missing: Math.max(0, required - owned) };
    });
    var missing = ingredients.filter(function (m) { return m.missing > 0; });
    var space = bagStackSpace(s, recipe.output.item_key);
    var outputCount = 999999 - space;
    var full = space < amount(recipe.output.quantity);
    var hatched = Boolean(s.lifecycle && s.lifecycle.phase !== 'egg');
    var routes = [];
    var needed = function (reward) { return missing.filter(function (m) { return amount(reward && reward.materials && reward.materials[m.key]) > 0; }); };
    if (hatched) {
      (s.regions || []).forEach(function (region) {
        var material = missing.find(function (m) { return m.key === (region.mission && region.mission.material_reward); });
        if (!region.available || !material || !(region.retry_energy_charged || Number(s.pet && s.pet.energy) >= Number(region.energy_cost || 10))) return;
        routes.push({ screen: 'explore', focus: 'districts', title: 'DISTRICT // ' + (region.title || label(region.key)),
          detail: 'Possible ' + material.title + ' on a clear. Compare approaches and risk. ' + (region.retry_energy_charged ? 'Saved energy payment; resume the original choice.' : (region.energy_cost || 10) + ' energy; daily route limit.') });
      });
      (economy.expedition_options || []).forEach(function (entry) {
        if (!entry.available || !(entry.rewards || []).some(function (reward) { return needed(reward).length; })) return;
        routes.push({ screen: 'economy', focus: 'expedition', title: 'EXPEDITION // ' + entry.title,
          detail: 'Possible materials for this goal; the find is not guaranteed. ' + entry.energy + ' energy and one shared daily attempt.' });
      });
      (economy.market_offers || []).forEach(function (offer) {
        if (offer.purchased || !offer.unlocked || !offer.affordable || offer.capacity && !offer.capacity.available || offer.available === false) return;
        var direct = amount(offer.reward && offer.reward.items && offer.reward.items[recipe.output.item_key]);
        if (direct && direct > space) return;
        if (!needed(offer.reward).length && !direct) return;
        routes.push({ screen: 'economy', focus: 'market', title: 'MARKET // ' + offer.title,
          detail: (direct ? 'Buy the finished item instead of crafting. ' : 'Buy missing materials. ') + 'Cost: ' + Object.entries(offer.cost || {}).map(function (entry) { return amount(entry[1]) + ' ' + label(entry[0]); }).join(' + ') + '. One purchase of this offer today.' });
      });
    }
    return { recipe: recipe, ingredients: ingredients, missing: missing, output_count: outputCount, output_full: full,
      ready: hatched && recipe.unlocked === true && recipe.affordable === true && !missing.length && !full, routes: routes };
  }

  function options(snapshot, preferences) {
    var s = snapshot || {}, g = s.guidance || {}, live = s.live_systems || {};
    if (!s.adopted) return [];
    var choices = [];
    var add = function (key, title, detail, destination) {
      choices.push(Object.assign({}, destination || route({ key: key }), { key: key, title: title, detail: detail }));
    };
    var egg = s.lifecycle && s.lifecycle.phase === 'egg';
    if ((g.daily_completion && g.daily_completion.pending || []).some(function (claim) { return claim.pet_id || !egg; })) add('daily_completion', 'CLAIM DAILY 7/7 BONUS', 'Collect a saved daily checklist reward. One per account / UTC day.');
    if ((s.season_finales && s.season_finales.pets || []).some(function (pet) { return pet.status === 'won' && !pet.claimed || pet.playable !== false && (pet.status === 'active' || pet.status === 'failed' || pet.eligible && pet.status === 'not_started'); })) add('finale', 'SEASON FINALE // SIGNAL SOVEREIGN', 'Choose a build, resume a saved battle or collect your victory reward. No pet energy cost.');
    var goal = craftingGoal(s, preferences && preferences.crafting_goal);
    if (goal && !egg) add('craft_goal', (goal.ready ? 'READY TO CRAFT // ' : 'CRAFTING GOAL // ') + goal.recipe.title,
      goal.ready ? 'Materials are ready. Review the recipe and choose when to craft.' : 'Compare missing materials, district risks, expedition finds and current market alternatives.');
    if (g.weekly_boss && (g.weekly_boss.pending_rewards || []).length) add('weekly_boss_claim', 'RECOVER WEEKLY BOSS REWARDS', 'Collect saved victories, including earlier weeks. No energy, new attack or current level requirement.');
    if (s.contracts && (s.contracts.pending_rewards || []).length) add('contract_claim', 'RECOVER SAVED CONTRACT XP', 'Collect saved bonuses for the pets that earned them, including earlier seasons. No new run or energy cost.');
    if (!egg && g.daily_cache && g.daily_cache.available) add('daily_chest', 'OPEN DAILY CACHE', 'One account cache per UTC day. Check the current XP allowance before claiming.', { screen: 'home', focus: 'care' });
    var bounties = g.economy && g.economy.bounties || [];
    var ready = bounties.filter(function (b) { return b.complete && !b.claimed; });
    if (ready.length) add('bounty_claims', 'CLAIM READY BOUNTIES // ' + ready.length, 'Open the board to collect verified account rewards. Already earned rewards remain claimable with an egg.');
    if (live.seasonal_boss && (live.seasonal_boss.pending_rewards || []).length) add('seasonal_boss_claim', 'CLAIM SAVED RAID REWARDS', 'Collect saved victories for the pets that earned them, including earlier seasons. No energy cost.');
    if (!egg) {
      var seasonClaims = (g.season && g.season.tiers || []).filter(function (tier) { return tier.unlocked && !tier.claimed_at; });
      if (seasonClaims.length) add('season_claims', 'CLAIM SEASON REWARDS // ' + seasonClaims.length, 'Open your unlocked season tiers and choose which rewards to collect. Each tier can be claimed once.');
      if ((s.regions || []).some(function (region) { return region.available && region.pending_choice_key && (region.retry_energy_charged || Number(s.pet && s.pet.energy) >= 10); })) add('district_retry', 'RESUME SAVED DISTRICT CHOICE', 'Finish an interrupted decision without changing its reward or charging energy twice.');
      if (g.activity && g.activity.ready) add('activity', g.activity.recovery_pending ? 'RECOVER SAVED ACTIVITY REWARD' : 'CLAIM OR CONTINUE ACTIVITY', g.activity.recovery_pending ? 'Retry the interrupted claim. Its saved reward is protected against duplicate payment.' : 'Compare the current reward with the next duration checkpoint before claiming.');
      var nextBounty = bounties.filter(function (b) { return !b.complete && !b.claimed; }).map(function (b) {
        return { bounty: b, routes: bountyRouteOptions(b, s).filter(function (r) { return r.available; }) };
      }).filter(function (entry) { return entry.routes.length; }).sort(function (a, b) {
        return Number(b.bounty.progress || 0) / Math.max(1, Number(b.bounty.required)) - Number(a.bounty.progress || 0) / Math.max(1, Number(a.bounty.required));
      })[0];
      if (nextBounty) add('bounty_target', 'NEXT BOUNTY // ' + nextBounty.bounty.title, nextBounty.bounty.progress + '/' + nextBounty.bounty.required + ' // ' + (nextBounty.bounty.detail || '') + ' A qualifying route is ready; review its costs.', nextBounty.routes[0]);
    }

    // Room actions are navigation suggestions only. The current room is a
    // server-saved per-pet selection; never silently change it from a shortcut.
    var room = s.pet_house && s.pet_house.available === true && s.pet_house.pet_id === s.pet?.pet_id
      ? s.pet_house.layout && s.pet_house.layout.room || 'main' : null;
    var homeDestination = function (target, focus) {
      return room === target ? { screen: 'home', focus: focus } : { screen: 'profile', focus: 'pet-house' };
    };
    var bonusClaims = [
      ['bonus_bounties', 'extra_bounty_claims', 'CLAIM EXTRA DAILY CHALLENGES', 'bonus-bounties'],
      ['weekly_bounties', 'weekly_bounty_claims', 'CLAIM WEEKLY BOUNTY BLOCKS', 'weekly-bounties']
    ];
    bonusClaims.forEach(function (row) {
      var board = g.economy && g.economy[row[0]];
      if (!Array.isArray(board)) return;
      var count = board.filter(function (item) { return item && item.complete === true && !item.claimed; }).length;
      if (count) add(row[1], row[2] + ' // ' + count, 'Collect completed server-tracked rewards before the UTC board resets. Already claimed rewards are excluded.', { screen:'economy', focus:row[3] });
    });
    if (!egg) {
      var garden = s.pet_garden;
      if (garden && garden.available === true && garden.pet_id === s.pet?.pet_id) {
        if (garden.status === 'ready' && s.hydration?.full !== false && bagStackSpace(s, 'garden_veggies') >= 1) add('garden_harvest', 'HARVEST VEGGIES', 'One Garden Veggie Box is ready in this pet’s saved Garden plot. Collect it once; no harvest XP.', homeDestination('garden','garden'));
        else if (garden.status === 'empty') add('garden_plant', 'PLANT VEGGIE PATCH', 'Optional free six-hour Garden plot. Choose Garden in Home Customization if it is not the selected room.', homeDestination('garden','garden'));
      }
      var recipes = (live.crafting || []).filter(function (item) {
        if (!item || !['pizza_night','moon_grill','veggie_patch'].includes(item.key)) return false;
        return item.unlocked === true && item.affordable === true &&
          Boolean(item.output && item.output.item_key && Number(item.output.quantity) > 0) &&
          s.hydration?.full !== false && bagStackSpace(s, item.output.item_key) >= item.output.quantity;
      });
      if (recipes.length) add('kitchen_ready', 'COOK AVAILABLE MEAL', 'Your saved recipe data shows ' + recipes.length + ' affordable unlocked Kitchen recipe(s). Review ingredients and choose Cook.', homeDestination('kitchen','kitchen'));
      var pet = s.pet || {}, activity = g.activity;
      var trainBlocked = (s.cooldowns && s.cooldowns.entries || []).some(function (entry) {
        return entry && ['action:train','train'].includes(entry.key) && Number(entry.remaining_seconds || 0) > 0;
      });
      if (Number(pet.energy) >= 18 && !activity && !trainBlocked && s.hydration && s.hydration.full === true) {
        add('gym_train', 'TRAIN NOW IN GYM', 'Your pet has at least 18 Energy. Review the normal Train cooldown and rewards before starting.', homeDestination('gym','gym'));
      }
      var shop = s.pet_furniture;
      if (shop && shop.available === true && shop.arrangements_available === true && shop.pet_id === pet.pet_id) {
        var currentRoom = room || 'main', saved = shop.arrangements && shop.arrangements[currentRoom];
        var catalog = shop.catalog || {}, owned = Array.isArray(shop.owned) ? shop.owned : [];
        var placed = Array.isArray(saved) ? saved.map(function (item) { return item && item.key; }) : null;
        var eligible = owned.filter(function (key) { return Object.hasOwn(catalog,key) && (!placed || !placed.includes(key)); });
        if (placed && placed.length < 8 && eligible.length) add('room_furniture', 'CUSTOMIZE ROOM FURNITURE', 'You own ' + eligible.length + ' unplaced paid furniture item(s). This room has ' + (8-placed.length) + ' free display slots; adding them has no extra cost.', { screen:'profile', focus:'pet-house' });
      }
    }
    if (s.contracts && s.contracts.available) add('contract', s.contracts.run && s.contracts.run.status === 'active' ? 'CONTINUE CONTRACT' : 'CONTINUING CONTRACTS', 'Choose a quest, build and route length. Saved rank and upgrade drafts. New quests after every finish; no pet energy cost.');
    if (egg) {
      var incubation = s.lifecycle.incubation || {};
      if (incubation.ready) add('hatch', 'HATCH BOT', 'Your Secret Bot is ready for breakout. Open the chamber to hatch when you choose.');
      else if (incubation.daily_cap > 0 && incubation.actions_today >= incubation.daily_cap) {
        add('egg_emotes', 'PLAY PET EMOTES', 'Signal care returns at 00:00 UTC. Play a free animation while your egg grows.');
      } else add('incubate', 'SECRET BOT CARE', 'Care and reveal remain server-controlled. Hatch to unlock Contracts.');
      return choices;
    }
    if (!g.activity && (g.activity_options || []).length) add('activity', 'CHOOSE A BACKGROUND ACTIVITY', 'Compare four activities and duration rewards. Keep playing contracts while it accumulates.');
    else if (g.activity && !g.activity.ready) add('activity', 'CHECK BACKGROUND ACTIVITY', 'Your timer continues while you play other routes. Check its next reward preview.');
    if (s.run) {
      var playableRun = runAvailability(s);
      if (s.run.settlement_pending && playableRun.extract) add('run', 'FINISH SAVED DAILY RUN', 'The final boss room is saved. Retry its reward and completion without another fight.');
      else if (playableRun.step && s.run.daily) add('run', 'CONTINUE OFFICIAL DAILY RUN', 'Choose the next room. Extracting after a clear ends this account’s attempt for the UTC day.');
      else if (playableRun.step || playableRun.extract) add('run', playableRun.step ? 'CONTINUE STANDARD MOON RUN' : 'EXTRACT SAVED MOON RUN',
        playableRun.step ? 'Choose the next room or extract after a clear to bank this run’s loot.' : 'Your original run pet has no energy for another room. You can still extract and bank this saved run.');
    }
    else {
      if (Number(s.pet && s.pet.energy) >= 12) add('run', 'STANDARD MOON RUN', 'Start a repeatable run with at least 12 energy. Bank your loot by extracting or completing the run.');
      if (s.daily_run && s.daily_run.available) add('daily_run', 'OFFICIAL DAILY RUN', 'One official attempt per account / UTC day. Advances Daily Journey.');
    }
    if ((live.chains || []).some(function (x) { return x.available; })) add('event_chain', 'STORY CHOICES', 'Continue a story with one rewarded step per pet, per chain, per UTC day.');
    if (s.adventure && s.adventure.available && (s.adventure.choices || []).some(function (choice) { return !choice.preview || choice.preview.available !== false; })) add('adventure', 'ADVENTURE CHOICES', 'Compare the current encounter’s outcome odds and costs. Entry requires ' + s.adventure.minimum_energy + ' energy. The 30-minute cooldown is account-wide.');
    if (s.encounter && (s.encounter.choices || []).some(function (choice) { return !choice.preview || choice.preview.available !== false; })) add('random_event', 'STREET EVENT CHOICES', 'Compare rewards, costs and setbacks. Repeated-play scaling and daily reward caps apply.');
    if ((g.jobs || []).some(function (job) { return job.available; })) add('work', 'AVAILABLE PET JOBS', 'Choose among jobs your pet has unlocked; each job keeps its costs and reward rules.');
    if ((g.economy && g.economy.expedition_options || []).some(function (entry) { return entry.available; })) add('expedition', 'CHOOSE AN EXPEDITION', 'Compare unlocked destinations, energy costs and possible finds. Three shared attempts per UTC day.');
    if ((s.regions || []).some(function (x) { return x.available; }) && Number(s.pet && s.pet.energy) >= 10) add('district_mission', 'DISTRICT MISSIONS', 'Spend 10 energy on a safe, balanced or bold approach. Each pet can attempt each district once per UTC day.');
    if (g.weekly_boss && g.weekly_boss.available) add('weekly_boss', g.weekly_boss.participation_available ? 'WEEKLY BOSS PARTICIPATION' : 'WEEKLY BOSS', g.weekly_boss.participation_available ? 'Spend 12 energy on this pet’s Weekly Journey attempt. No extra victory payout.' : 'Strike, outsmart or endure for 12 energy. Your account gets one attack per UTC day.');
    if (live.seasonal_boss && live.seasonal_boss.available && (live.seasonal_boss.pending_move && live.seasonal_boss.retry_energy_charged || (live.seasonal_boss.choices || [{ key: 'strike', energy: 18 }]).some(function (choice) { return (!live.seasonal_boss.pending_move || choice.key === live.seasonal_boss.pending_move) && Number(s.pet && s.pet.energy) >= choice.energy; }))) add('seasonal_boss', 'SEASONAL RAID', 'Conserve energy, strike steadily or counter the boss weakness. One attack per pet / UTC day.');
    var systems = s.capabilities && s.capabilities.systems || {};
    if (s.capabilities_version === 1) for (var name of ['arena', 'kaiju']) {
      var capability = systems[name];
      if (capability && capability.state === 'AVAILABLE' && capability.unlocked === true && capability.active === true) {
        add(name, name === 'arena' ? 'PET ARENA' : 'KAIJU STICKER BATTLE', name === 'arena'
          ? 'Find a player by pet rank, face the computer-controlled CRT rival or return to a saved battle.'
          : 'Find a player, face the computer-controlled CRT rival or resume a match. Choose a card for the active category.');
      }
    }
    add('daily_journey', 'DAILY JOURNEY OBJECTIVES', 'See Growth Mark goals and the official Daily Run requirements.');
    add('weekly_journey', 'WEEKLY JOURNEY TARGETS', 'Open care, training, run, boss and cache routes directly from unfinished targets.');
    add('mission', 'DAILY MISSIONS', 'Compare qualifying routes for today’s seven mission targets.');
    add('bounty', 'BOUNTY BOARD', 'Check server-tracked targets and claim only completed bounties.');
    if (g.season && (g.season.tiers || []).length && !seasonClaims.length) {
      var nextTier = g.season.tiers.find(function (tier) { return !tier.unlocked; });
      add('season', nextTier ? 'NEXT SEASON REWARD // ' + nextTier.title : 'SEASON REWARDS COMPLETE', nextTier ? Math.max(0, Number(nextTier.required_xp) - Number(g.season.xp || 0)) + ' more season XP to unlock. Rewarded routes keep their daily XP caps.' : 'All current tiers collected. Contracts and pet progression remain available.');
    }
    return choices;
  }

  // Rank navigation choices, never perform actions or promise a universally best build.
  function recommendations(snapshot, preferences) {
    var s = snapshot || {}, g = s.guidance || {}, lifecycle = s.lifecycle || {};
    if (!s.adopted) return [];
    var candidates = options(s, preferences).map(function (entry, index) {
      var rank = 60;
      if (/claim|daily_completion/.test(entry.key)) rank = 10;
      else if (entry.key === 'activity' && g.activity && g.activity.ready) rank = 12;
      else if (entry.key === 'run' && s.run) rank = 20;
      else if (entry.key === 'contract' && s.contracts.run && s.contracts.run.status === 'active') rank = 22;
      else if (entry.key === 'district_retry') rank = 23;
      else if (entry.key === 'finale') rank = (s.season_finales.pets || []).some(function (pet) { return pet.status === 'won' && !pet.claimed; }) ? 10 : 24;
      else if (entry.key === 'incubate' || entry.key === 'hatch') rank = 25;
      else if (entry.key === 'daily_chest') rank = 30;
      else if (entry.key === 'bounty_target') rank = 38;
      else if (entry.key === 'garden_harvest') rank = 27;
      else if (entry.key === 'kitchen_ready') rank = 66;
      else if (entry.key === 'gym_train') rank = 69;
      else if (entry.key === 'garden_plant') rank = 77;
      else if (entry.key === 'room_furniture') rank = 96;
      else if (entry.key === 'craft_goal') { var goal = craftingGoal(s, preferences && preferences.crafting_goal); rank = goal && goal.ready ? 40 : goal && goal.routes.length ? 70 : 85; }
      else if (entry.key === 'daily_run' || entry.key === 'weekly_boss') rank = 45;
      else if (['daily_journey', 'weekly_journey', 'mission', 'bounty', 'season'].includes(entry.key)) rank = 85;
      else if (entry.key === 'activity' && g.activity && !g.activity.ready) rank = 90;
      return Object.assign({}, entry, { rank: rank, order: index });
    });
    function add(key, title, detail, destination, rank) {
      candidates.push(Object.assign({}, destination, { key: key, title: title, detail: detail, rank: rank, order: candidates.length }));
    }
    if (lifecycle.phase !== 'egg') {
      var pet = s.pet || {};
      [['feed', Number(pet.hunger) >= 60], ['clean', Number(pet.cleanliness) <= 35], ['play', Number(pet.happiness) <= 35], ['sleep', Number(pet.energy) < 12]].forEach(function (entry) {
        if (entry[1] && bountyRouteOptions({ event_types: [entry[0]] }, s).some(function (r) { return r.available; })) {
          add(entry[0], 'CARE // ' + entry[0].toUpperCase(), 'Restore this need before choosing a costly route. Other ready care is in the same section.', route({ key: entry[0] }), 28);
        }
      });
      [['daily_journey', 'DAILY GOAL'], ['weekly_journey', 'WEEKLY GOAL']].forEach(function (group) {
        (s[group[0]] && s[group[0]].objectives || []).filter(function (goal) {
          return !goal.completed && Number(goal.progress || 0) < Number(goal.target || 1);
        }).forEach(function (goal) {
          // Only advertise objectives whose qualifying route has an explicit ready check.
          var target = objectiveRoutes(goal.objective_id || goal.challenge_id || goal.key, s).find(function (r) { return r.available === true; });
          if (target) add(group[0] + ':' + (goal.objective_id || goal.challenge_id || goal.key), group[1] + ' // ' + (goal.title || goal.label || goal.description || goal.objective_id || goal.challenge_id || goal.key),
            String(goal.progress || 0) + '/' + String(goal.target || 1) + '. ' + (target.detail || 'A qualifying route is ready.'), target, 36);
        });
      });
      if (s.arena && ['readying', 'active'].includes(s.arena.status)) add('arena_resume', 'RETURN TO ARENA MATCH', 'Check the current round before the match expires.', route({ key: 'arena' }), 18);
      if (s.kaiju && s.kaiju.match && ['open', 'selecting'].includes(s.kaiju.match.status)) add('kaiju_resume', 'RETURN TO KAIJU MATCH', 'Review your cards and the current match.', route({ key: 'kaiju' }), 19);
      if (g.evolution && g.evolution.ready) add('evolution_ready', 'EVOLUTION READY // ' + g.evolution.name, 'Your requirements are met. Review the new form and perk before evolving.', route({ key: 'evolution' }), 41);
      if (lifecycle.rare && lifecycle.rare.ready) add('rare_morph', 'ANSWER THE HIDDEN SIGNAL', 'A morph path is ready. Review it before choosing.', route({ key: 'rare_morph' }), 42);
      if ((s.live_systems && s.live_systems.upgrades || []).some(function (item) { return item.unlocked && item.affordable && !item.maxed && item.quote_version; })) {
        add('gear_upgrade', 'REVIEW EQUIPMENT UPGRADES', 'An upgrade is affordable. Compare its benefit and material cost before spending.', route({ key: 'gear_upgrade' }), 75);
      }
      if (!preferences || !preferences.crafting_goal) {
        if ((s.live_systems && s.live_systems.crafting || []).some(function (recipe) { var goal = craftingGoal(s, recipe.key); return goal && goal.ready; })) {
          add('craft', 'REVIEW READY RECIPES', 'You can craft an item. Choose a recipe and check its material cost.', route({ key: 'craft' }), 74);
        }
      }
      if (hasUsableBagItem(s)) {
        add('inventory', 'REVIEW USABLE ITEMS', 'You have items in your bag. Check each effect before choosing whether to use one.', route({ key: 'inventory' }), 72);
      }
      if ((g.economy && g.economy.market_offers || []).some(function (offer) {
        return offer.unlocked && offer.affordable && !offer.purchased && offer.available !== false && (!offer.capacity || offer.capacity.available);
      })) {
        add('market', 'COMPARE AVAILABLE MARKET BUNDLES', 'Optional purchase with game currency. Compare costs, contents and storage before buying.', route({ key: 'market' }), 78);
      }
      if ((g.shop_items || []).some(function (item) { return item.unlocked && item.affordable && !item.equipped; })) {
        add('shop', 'COMPARE AFFORDABLE SHOP ITEMS', 'Optional gear choices are within your budget. Review bonuses and costs before buying.', route({ key: 'shop' }), 79);
      }
      if ((s.live_systems && s.live_systems.cosmetics || []).some(function (item) { return ['profile_frame', 'victory_pose', 'run_trail'].includes(item.key) && item.affordable && (!item.unlocked || item.repeatable); })) {
        add('cosmetic', 'EXPLORE AVAILABLE STYLES', 'Optional cosmetic collection. Review the game-currency cost before choosing a style.', route({ key: 'cosmetic' }), 80);
      }
      // Preserve server guidance only where it agrees with a currently available route.
      // Browsing a locked panel is useful, but must not become a "ready" recommendation.
      var next = s.next;
      if (next && next.title) {
        var destination = route(next);
        var match = candidates.find(function (entry) { return entry.key === next.key && entry.screen === destination.screen && entry.focus === destination.focus && entry.rank < 85; });
        if (match) add('server:' + next.key, next.title, next.detail || match.detail, destination, Math.max(29, match.rank - 1));
      }
    }
    var seen = new Set();
    return candidates.sort(function (a, b) { return a.rank - b.rank || a.order - b.order; }).filter(function (entry) {
      var destination = entry.screen + ':' + entry.focus;
      if (seen.has(destination)) return false;
      seen.add(destination); return true;
    });
  }

  // Only explicit saved claims count. Journey Marks/Crests settle automatically;
  // unfinished quests, timers and unlocked battles are not unclaimed rewards.
  function missionClaims(snapshot) {
    var s = snapshot || {}, g = s.guidance || {}, groups = [];
    if (!s.adopted || !s.pet) return groups;
    var egg = !s.lifecycle || s.lifecycle.phase === 'egg';
    function add(key, title, entries, identity, eligible, countLowerBound) {
      var seen = new Set();
      (entries || []).forEach(function (entry) {
        var id = identity(entry);
        if (id && eligible(entry)) seen.add(id);
      });
      if (seen.size) groups.push(Object.assign({ key: key, title: title, count: seen.size, countLowerBound: Boolean(countLowerBound) }, route({ key: key })));
    }
    var bonus = g.daily_completion;
    if (bonus && bonus.available !== false) add('daily_completion', 'DAILY 7/7 BONUS', bonus.pending,
      function (entry) { return entry.utc_day; }, function (entry) { return Boolean(entry.pet_id || !egg); });
    var contracts = s.contracts || {};
    add('contract_claim', 'SAVED CONTRACT XP', contracts.pending_rewards,
      function (entry) { return entry.contract_id; }, function (entry) { return Boolean(entry.pet_id || contracts.pet_id); },
      // The deployed Contract inbox is capped at ten. A full page cannot
      // establish an exact total, even when exactly ten receipts remain.
      (contracts.pending_rewards || []).length >= 10);
    var finales = s.season_finales;
    if (finales && finales.available !== false) add('finale_claim', 'FINALE VICTORY REWARD', finales.pets,
      function (entry) { return entry.pet_id && entry.competition_season_key && entry.pet_id + ':' + entry.competition_season_key; },
      function (entry) { return entry.status === 'won' && !entry.claimed; });
    return groups;
  }

  function missionStatus(snapshot) {
    var s = snapshot || {}, g = s.guidance || {};
    var loaded = s.adopted && s.pet && !(s.hydration && s.hydration.full === false && !(s.hydration.modules || []).includes('missions'));
    var missions = loaded && Array.isArray(g.missions) ? g.missions : [];
    var completed = missions.filter(function (mission) { return mission.completed; }).length;
    var remaining = missions.filter(function (mission) { return !mission.completed; });
    var next = remaining[0] || null;
    var bonus = g.daily_completion;
    var status = !missions.length ? 'SYNCING' : completed < missions.length ? 'IN PROGRESS'
      : bonus && bonus.available !== false && bonus.claimed ? 'BONUS CLAIMED'
      : bonus && bonus.available !== false && bonus.ready ? 'COMPLETE' : 'CHECKLIST COMPLETE';
    return { available: Boolean(missions.length), completed: completed, total: missions.length, next: next, status: status, claims: missionClaims(s) };
  }

  function roadmapEvolutionBlockers(evolution, lifecycle) {
    var requirements = lifecycle.requirements || {};
    var journeyKeys = [
      ['min_age_days', 'Pet age (days)', 'Age of this pet'],
      ['growth_marks', 'Growth Marks', 'Daily Journey'],
      ['weekly_crests', 'Weekly Crests', 'Weekly Journey'],
    ];
    var journey = [];
    var known = new Set();
    journeyKeys.forEach(function (field) {
      var progress = requirements[field[0]];
      if (!progress || !Number.isFinite(progress.current) || !Number.isFinite(progress.required)) return;
      known.add(field[0]);
      if (progress.current < progress.required) {
        journey.push({ label: field[1], current: progress.current, required: progress.required, source: field[2] });
      }
    });
    return (evolution.missing || []).filter(function (entry) {
      return !known.has(entry.key) && !(journey.length && entry.key === 'authority:requirements_not_met');
    }).concat(journey);
  }

  // Lifetime Road to Legendary projection. This is navigation-only guidance:
  // it reads already-authoritative pet state and never submits an action,
  // awards XP, settles a Journey receipt or guesses a missing requirement.
  function legendaryRoadmap(snapshot) {
    var s = snapshot || {}, g = s.guidance || {}, pet = s.pet || {};
    if (!s.adopted || !pet.pet_id) return { available: false, status: 'LOCKED', routes: [] };
    if (s.hydration && s.hydration.full === false) {
      return { available: false, status: 'SYNCING', routes: [] };
    }
    var slots = s.season_slots && Array.isArray(s.season_slots.slots) ? s.season_slots.slots : [];
    var active = slots.find(function (slot) { return slot && slot.active; }) || {};
    var progression = active.pet && active.pet.progression || {};
    var lifecycle = progression.lifecycle || {};
    var growth = progression.growth_marks || {};
    var crests = progression.weekly_crests || {};
    if (![lifecycle.current_stage, lifecycle.total_stages, growth.earned, growth.required, crests.earned, crests.required].every(Number.isFinite)) {
      return { available: false, status: 'SYNCING', routes: [] };
    }
    var relicCount = s.relics_available === false || !Array.isArray(s.relics) ? null
      : new Set(s.relics.map(function (entry) { return String(entry && entry.relic_id || ''); }).filter(Boolean)).size;
    var materialMap = {};
    (s.materials || []).forEach(function (entry) {
      var key = String(entry && (entry.key || entry.material_key) || '');
      if (key) materialMap[key] = Math.max(0, Number(entry.quantity) || 0);
    });
    var evolution = g.evolution || null;
    var egg = s.lifecycle && s.lifecycle.phase === 'egg';
    var finalForm = lifecycle.current_stage === lifecycle.total_stages;
    var incubation = egg && s.next && s.next.key === 'incubate' ? s.next : {};
    var blockers = evolution ? roadmapEvolutionBlockers(evolution, lifecycle) : [];
    var evolutionReady = Boolean(evolution && evolution.ready === true && !blockers.length);
    var bestJob = (g.jobs || []).filter(function (job) { return job && job.available === true; })
      .sort(function (left, right) { return Number(right.pet_xp || 0) - Number(left.pet_xp || 0); })[0] || null;
    var activity = g.activity;
    var exploreActivityAvailable = !activity && (g.activity_options || []).some(function (offer) { return offer && offer.key === 'explore'; });
    var activityRoute = { title: 'TIMED ACTIVITY', screen: 'work', focus: 'timed-activity',
      detail: 'Review the timed activities the server currently offers.' };
    if (activity) {
      activityRoute.title = 'REVIEW CURRENT ACTIVITY';
      activityRoute.detail = 'Open Work to check the saved session before starting another activity.';
      if (!activity.unavailable && (activity.ready === true || activity.recovery_pending === true)) {
        activityRoute.title = 'REVIEW ACTIVITY REWARD';
        activityRoute.detail = 'Open Work to review and collect the saved reward before starting another activity.';
      }
    } else if (exploreActivityAvailable) {
      activityRoute.title = 'TIMED EXPLORE';
      activityRoute.detail = 'Compare Explore durations, rewards and energy costs in Work.';
    }
    var routes = egg ? [
      { title: incubation.title || 'OPEN INCUBATION', screen: 'home', focus: 'incubation', detail: incubation.detail || 'Review this Secret Bot’s signal and hatch progress.' },
    ] : [
      { title: 'DAILY JOURNEY', screen: 'missions', focus: 'daily-journey', detail: 'Complete genuine Daily Journey objectives and earn the pet’s Growth Mark.' },
      { title: 'WEEKLY JOURNEY', screen: 'missions', focus: 'weekly-journey', detail: 'Complete the five weekly objectives for this pet’s Crest.' },
      { title: 'DAILY RUN + BOSSES', screen: 'explore', focus: 'moon-run', detail: 'Extracting ends your one official Daily Run attempt for the UTC day. Only the repeatable Moon Run banks its XP bag on extraction. Boss rewards settle separately.' },
      activityRoute,
      { title: bestJob ? 'BEST UNLOCKED JOB // ' + bestJob.title : 'JOBS // CHECK UNLOCKS', screen: 'work', focus: 'jobs', detail: bestJob ? 'Highest base Pet XP among jobs the server marks available in this snapshot: ' + String(Math.max(0, Number(bestJob.pet_xp) || 0)) + '. Review cooldowns and current caps before choosing it.' : 'No eligible job is advertised in this snapshot. Review the server job board for current unlock requirements.' },
      { title: 'RELICS + MATERIALS', screen: 'economy', focus: 'relics', detail: finalForm
        ? 'Review the permanent relic and material collection earned across this Moonpet’s lifetime.'
        : 'Review collected relics and the material sources needed for later evolutions.' },
      finalForm
        ? { title: 'LIFETIME PROGRESS', screen: 'profile', focus: 'evolution', detail: 'Final evolution is complete. Review this Moonpet’s permanent identity and lifetime progression.' }
        : { title: 'EVOLUTION', screen: 'profile', focus: 'evolution', detail: 'Review the next saved evolution gate and evolve only when the Worker says it is ready.' },
    ];
    var mission = missionStatus(s);
    var daily = s.daily_journey || {};
    var weekly = s.weekly_journey || {};
    var statuses = menuStatuses(s);
    var claimsReady = 0;
    var claimsLowerBound = false;
    Object.keys(statuses).forEach(function (screen) {
      statuses[screen].entries.forEach(function (entry) {
        if (entry.kind !== 'claim') return;
        claimsReady += entry.count;
        if (entry.countLowerBound) claimsLowerBound = true;
      });
    });
    var nextAction = recommendations(s)[0] || routes[0] || null;
    return {
      available: true,
      status: progression.lifetime_complete === true ? 'LEGENDARY COMPLETE'
        : egg ? 'INCUBATING' : evolutionReady ? 'EVOLUTION READY' : 'IN PROGRESS',
      stage: s.lifecycle && Number.isInteger(s.lifecycle.evolution_stage) ? s.lifecycle.evolution_stage : lifecycle.current_stage - 1,
      finalForm: finalForm,
      level: Math.max(0, Number(pet.level) || 0),
      petXp: Math.max(0, Number(pet.pet_xp) || 0),
      growthMarks: { earned: Math.max(0, Number(growth.earned) || 0), required: Math.max(0, Number(growth.required) || 0) },
      weeklyCrests: { earned: Math.max(0, Number(crests.earned) || 0), required: Math.max(0, Number(crests.required) || 0) },
      relics: relicCount,
      materials: {
        scrapMetal: Math.max(0, Number(materialMap.scrap_metal) || 0),
        evolutionFragments: Math.max(0, Number(materialMap.evolution_fragment) || 0),
      },
      nextEvolution: evolution ? {
        name: evolution.name || 'NEXT EVOLUTION',
        ready: evolutionReady,
        missing: blockers,
      } : null,
      bestJob: bestJob ? { key: bestJob.key, title: bestJob.title, basePetXp: Math.max(0, Number(bestJob.pet_xp) || 0) } : null,
      exploreActivityAvailable: exploreActivityAvailable,
      journey: {
        now: nextAction ? { title: nextAction.title, detail: nextAction.detail || '', screen: nextAction.screen, focus: nextAction.focus } : null,
        claimsReady: claimsReady,
        claimsLowerBound: claimsLowerBound,
        today: {
          available: !egg && daily.authority_available !== false && daily.reason !== 'active_pet_required' &&
            Number(daily.required_objectives) > 0,
          journeyCurrent: Math.max(0, Number(daily.completed_objectives) || 0),
          journeyTarget: Math.max(0, Number(daily.required_objectives) || 0),
          markAwarded: Boolean(daily.growth_mark_awarded),
          missionsCurrent: mission.available ? mission.completed : null,
          missionsTarget: mission.available ? mission.total : null,
        },
        week: {
          current: Math.max(0, Number(weekly.completed_objectives) || 0),
          target: Math.max(0, Number(weekly.required_objectives) || 0),
          crestAwarded: Boolean(weekly.weekly_crest_awarded),
          available: !egg && weekly.state === 'AVAILABLE' && weekly.authority_available !== false &&
            Number(weekly.required_objectives) > 0,
        },
      },
      routes: routes,
    };
  }

  // Read-only menu inbox. Ready claims, saved sessions and completed goals have
  // different meanings; a timer reaching zero locally is never claim authority.
  function menuStatuses(snapshot) {
    var s = snapshot || {}, g = s.guidance || {}, live = s.live_systems || {};
    var menus = {};
    ['home', 'missions', 'explore', 'work', 'economy', 'profile'].forEach(function (screen) {
      menus[screen] = { loaded: Boolean(s.adopted && s.pet && (screen === 'home' || !s.hydration || s.hydration.full !== false || (s.hydration.modules || []).includes(screen))), entries: [] };
    });
    if (!s.adopted || !s.pet) return menus;
    var egg = !s.lifecycle || s.lifecycle.phase === 'egg';
    function add(screen, key, title, status, kind, focus, detail, extra) {
      if (!menus[screen].loaded) return;
      menus[screen].entries.push(Object.assign({ key: key, title: title, status: status, kind: kind, count: 1, screen: screen, focus: focus, detail: detail }, extra || {}));
    }
    function claims(screen, key, title, entries, identity, eligible, focus, cap, filteredAfterLimit) {
      var seen = new Set();
      (entries || []).forEach(function (entry) { var id = identity(entry); if (id && eligible(entry)) seen.add(id); });
      if (seen.size) add(screen, key, title, 'CLAIM READY', 'claim', focus,
        'Review the saved reward, then choose to claim. Its original owner and limits still apply.',
        { count: seen.size, countLowerBound: Boolean(filteredAfterLimit || cap && (entries || []).length >= cap) });
    }
    var cache = g.daily_cache;
    if (!egg && cache && cache.available === true && !cache.claimed && !cache.syncing) add('home', 'daily_cache', 'DAILY CACHE', 'CLAIM READY', 'claim', 'care', 'One account claim per UTC day. Review the current reward before opening.');
    if (egg && s.lifecycle && s.lifecycle.incubation && s.lifecycle.incubation.ready === true) add('home', 'hatch', 'EGGYONE BREAKOUT', 'READY TO HATCH', 'ready', 'incubation', 'Start the saved hatch when you are ready; identity stays hidden until Stage 3.');

    missionClaims(s).forEach(function (claim) { add('missions', claim.key, claim.title, 'CLAIM READY', 'claim', claim.focus,
      'Review the saved reward, then choose to claim. Switching pets does not redirect it.', claim); });
    var contract = s.contracts && s.contracts.run;
    if (contract && s.contracts.available === true) add('missions', 'contract_session', contract.title || 'CONTINUING CONTRACT',
      contract.status === 'active' ? 'SAVED // RESUME' : contract.status === 'completed' ? 'COMPLETE' : 'ENDED // ' + String(contract.status || 'UNKNOWN').toUpperCase(),
      contract.status === 'active' ? 'resume' : 'complete', 'contracts',
      'Goal ' + Number(contract.progress || 0) + '/' + Number(contract.target || 0) + ' // Rooms ' + Number(contract.depth || 0) + '/' + Number(contract.max_depth || 0) + '. Contracts are repeatable; only a successful clear earns rank.');
    function journey(key, title, board, focus, awarded, requiredState) {
      if (egg || !board || !(Number(board.required_objectives) > 0) || requiredState && board.state !== requiredState) return;
      var done = Number(board.completed_objectives || 0), target = Number(board.required_objectives);
      add('missions', key, title, board[awarded] ? 'SETTLED' : board.duplicate_blocked ? 'ALREADY AWARDED' : done >= target ? 'COMPLETE // SETTLEMENT PENDING' : 'IN PROGRESS', 'progress', focus,
        done + '/' + target + ' objectives. Marks and Crests settle through the server; there is no extra claim button.', { cooldown: board.cooldown });
    }
    journey('daily_journey', 'DAILY JOURNEY', s.daily_journey, 'daily-journey', 'growth_mark_awarded');
    journey('weekly_journey', 'WEEKLY JOURNEY', s.weekly_journey, 'weekly-journey', 'weekly_crest_awarded', 'AVAILABLE');
    var finales = s.season_finales;
    if (finales && finales.available !== false) {
      var activeFinales = (finales.pets || []).filter(function (pet) { return pet.pet_id && pet.competition_season_key && pet.status === 'active' && pet.playable !== false; });
      var finaleIds = new Set(activeFinales.map(function (pet) { return pet.pet_id + ':' + pet.competition_season_key; }));
      if (finaleIds.size) add('missions', 'finale_session', 'SAVED FINALE BATTLES', 'SAVED // RESUME', 'resume', 'season-finale', 'Resume the saved round. Battle health and supplies are separate from pet resources.', { count: finaleIds.size });
      var failedFinales = (finales.pets || []).filter(function (pet) { return pet.pet_id && pet.competition_season_key && pet.status === 'failed' && pet.playable !== false; });
      var retryIds = new Set(failedFinales.map(function (pet) { return pet.pet_id + ':' + pet.competition_season_key; }));
      if (retryIds.size) add('missions', 'finale_retry', 'SAVED FINALE RETRIES', 'RETRY READY', 'ready', 'season-finale', 'Choose a build in the original Finale panel to retry. No pet energy cost; this is not a reward claim.', { count: retryIds.size });
    }

    // Weekly victory payout is account-wide, even if several pets have victory
    // evidence for the same boss/week. Raid payout is per original pet/rotation.
    var weekly = g.weekly_boss || {};
    // The Weekly projection also filters stale boss IDs after LIMIT 10. Even a
    // shorter visible list cannot prove that no later valid payouts remain.
    claims('explore', 'weekly_boss_claim', 'SAVED WEEKLY BOSS REWARDS', weekly.pending_rewards,
      function (entry) { return entry.week_key && entry.boss_id && entry.week_key + ':' + entry.boss_id; }, function (entry) { return Boolean(entry.pet_id); }, 'weekly-boss', 10, true);
    var raid = live.seasonal_boss || {};
    claims('explore', 'seasonal_boss_claim', 'SAVED RAID REWARDS', raid.pending_rewards,
      function (entry) { return entry.pet_id && entry.boss_key && entry.season_instance && entry.pet_id + ':' + entry.boss_key + ':' + entry.season_instance; }, function () { return true; }, 'seasonal-boss', 10);
    var run = s.run;
    if (run) {
      var runOpen = runAvailability(s), source = run.source_available !== false && !egg;
      add('explore', 'run_session', run.daily ? 'OFFICIAL DAILY RUN' : 'STANDARD MOON RUN',
        !source ? 'SOURCE PET NEEDS REVIEW' : run.settlement_pending ? 'FINISH SAVED RESULT' : !runOpen.step ? 'SOURCE PET NEEDS ENERGY' : 'SAVED // RESUME',
        !source ? 'review' : run.settlement_pending ? 'recovery' : 'resume', 'moon-run',
        'Cleared ' + Number(run.daily ? run.current_room != null ? run.current_room : run.depth || 0 : run.depth || 0) + '/' + Number(run.max_room || run.max_depth || 0) + ' rooms. ' +
        (run.settlement_pending ? 'Finish the saved ending without another fight or attempt.' : run.daily ? 'One account attempt per UTC day; extraction ends this attempt.' : 'Extract to secure the unbanked bag; a failed room loses it.'));
    } else if (s.daily_run && s.daily_run.attempted === true) add('explore', 'daily_run_finished', 'TODAY’S OFFICIAL DAILY RUN', 'ATTEMPT USED // ' + String(s.daily_run.status || 'SAVED').toUpperCase(), 'complete', 'moon-run', 'Depth ' + Number(s.daily_run.depth || 0) + ' // Score ' + Number(s.daily_run.score || 0) + '. The account attempt resets at 00:00 UTC.', { cooldown: s.daily_run.cooldown });
    function combat(key, title, match, queue, focus, locked) {
      if (match) add('explore', key, title, egg ? 'SAVED MATCH NEEDS REVIEW' : locked ? 'WAITING FOR RESOLUTION' : match.status === 'readying' ? match.ready ? 'WAITING FOR RIVAL' : 'MATCH FOUND // READY UP' : 'SAVED // RESUME',
        egg ? 'review' : locked || match.status === 'readying' && match.ready ? 'waiting' : 'resume', focus,
        'Review the original match. Locked choices stay saved; waiting does not require another move.');
      else if (queue) add('explore', key, title, 'MATCHMAKING', 'waiting', focus, 'Queue position ' + Number(queue.position || 0) + '. Review or cancel through the original panel.');
    }
    combat('arena_session', 'PET ARENA', s.arena, s.arena_queue, 'arena', s.arena && s.arena.own_move_locked);
    combat('kaiju_session', 'KAIJU CODE CARDS', s.kaiju && s.kaiju.match, s.kaiju && s.kaiju.queue, 'kaiju', s.kaiju && s.kaiju.match && s.kaiju.match.own_card_locked);
    (s.pending_street_events || []).forEach(function (entry) {
      add('explore', 'street_event:' + entry.event_id, 'SAVED STREET EVENT', entry.recoverable ? 'RECOVER SAVED OUTCOME' : 'HISTORY NEEDS REVIEW', 'review', egg ? 'saved-street-events' : 'street-event',
        entry.recoverable ? 'Recover the original pet’s saved outcome, without choosing another event.' : 'No verified payout is promised. Review the saved history before choosing to close it.');
    });
    (s.regions || []).forEach(function (region) {
      if (region.pending_choice_key || region.settling) add('explore', 'district:' + region.key, region.title || 'DISTRICT CHOICE', region.settling ? 'SETTLING' : 'SAVED CHOICE // RESUME', region.settling ? 'waiting' : 'resume', 'districts', 'Resume only the original district choice. The panel shows whether energy is already paid.');
    });
    (live.chains || []).forEach(function (chain) {
      if (chain.pending_choice_key || chain.settling) add('explore', 'story:' + chain.key, chain.title || 'STREET STORY', chain.settling ? 'SETTLING' : 'SAVED CHOICE // RESUME', chain.settling ? 'waiting' : 'resume', 'story-chains', 'Step ' + (Number(chain.step_index || 0) + 1) + '/' + (chain.steps || []).length + '. Resume the original pet’s saved choice.');
      else add('explore', 'story:' + chain.key, chain.title || 'STREET STORY', chain.used_today ? 'TODAY’S CHOICE COMPLETE' : 'NEXT STORY STEP', 'progress', 'story-chains', 'Next step ' + (Number(chain.step_index || 0) + 1) + '/' + (chain.steps || []).length + ' // ' + Number(chain.completed_cycles || 0) + ' full cycles finished. Each pet can complete one choice per chain each UTC day.', { cooldown: chain.cooldown });
    });
    if (raid.pending_move || raid.settling) add('explore', 'raid_attack', 'SEASONAL RAID ATTACK', raid.settling ? 'SETTLING' : 'SAVED ATTACK // RESUME', raid.settling ? 'waiting' : 'resume', 'seasonal-boss', 'Resume the original attack; the panel shows energy and source-pet requirements.');
    else if (raid.defeated_at) add('explore', 'raid_finished', 'CURRENT SEASONAL RAID', raid.reward_claimed_at ? 'VICTORY REWARD CLAIMED' : 'VICTORY SAVED', 'complete', 'seasonal-boss', 'This pet’s victory is recorded. Review any saved rewards; starting another attack is not required.');
    if (weekly.defeated) add('explore', 'weekly_boss_finished', 'CURRENT WEEKLY BOSS', weekly.reward_claimed ? 'VICTORY REWARD CLAIMED' : 'VICTORY SAVED', 'complete', 'weekly-boss', 'Shared boss defeated. A separate participation challenge may still be available for this pet’s Weekly Journey.', { cooldown: weekly.rotation_cooldown });

    var activity = g.activity;
    if (activity) add('work', 'activity_session', String(activity.activity_type || 'TIMED ACTIVITY').replace(/_/g, ' ').toUpperCase(),
      activity.unavailable ? 'REFRESH REQUIRED' : activity.recovery_pending ? 'RECOVER SAVED REWARD' : activity.ready === true ? 'CLAIM READY' : 'RUNNING',
      activity.unavailable ? 'review' : activity.recovery_pending ? 'recovery' : activity.ready === true ? 'claim' : 'waiting', 'timed-activity',
      activity.recovery_pending ? 'Finish the original saved claim once; no new activity is started.' : 'One activity at a time. Claiming ends it; compare the next duration reward first.', { cooldown: !activity.ready && !activity.unavailable ? activity.cooldown : null });
    var economy = g.economy || {};
    claims('economy', 'bounty_claim', 'COMPLETED DAILY BOUNTIES', economy.bounties,
      function (entry) { return entry.key; }, function (entry) { return entry.complete === true && !entry.claimed; }, 'bounties');
    claims('economy', 'extra_bounty_claim', 'EXTRA DAILY CHALLENGES', economy.bonus_bounties,
      function (entry) { return entry.key; }, function (entry) { return entry.complete === true && !entry.claimed; }, 'bonus-bounties');
    claims('economy', 'weekly_bounty_claim', 'WEEKLY BOUNTY BLOCKS', economy.weekly_bounties,
      function (entry) { return entry.key; }, function (entry) { return entry.complete === true && !entry.claimed; }, 'weekly-bounties');
    var bountyList = economy.bounties || [];
    if (bountyList.length) add('economy', 'bounty_progress', 'DAILY BOUNTY BOARD', bountyList.every(function (entry) { return entry.claimed; }) ? 'ALL CLAIMED' : 'TODAY’S TARGETS', 'progress', 'bounties',
      bountyList.filter(function (entry) { return entry.complete; }).length + '/' + bountyList.length + ' complete // ' + bountyList.filter(function (entry) { return entry.claimed; }).length + ' claimed. Account targets reset at 00:00 UTC.');
    var season = g.season || {};
    claims('profile', 'season_claim', 'UNLOCKED SEASON TIERS', season.tiers,
      function (entry) { return entry.tier_id && (entry.season_key || season.key) && (entry.season_key || season.key) + ':' + entry.tier_id; }, function (entry) { return entry.unlocked === true && !entry.claimed_at; }, 'season');
    if (g.evolution && g.evolution.ready === true) add('profile', 'evolution_ready', g.evolution.name || 'NEXT EVOLUTION', 'READY TO EVOLVE', 'ready', 'evolution', 'Review the saved requirements and costs before evolving. This is an upgrade, not a reward claim.');
    if (s.lifecycle && s.lifecycle.rare && s.lifecycle.rare.ready === true) add('profile', 'rare_morph_ready', 'HIDDEN MORPH SIGNAL', 'READY TO REVIEW', 'ready', 'rare-morph', 'Review the saved hidden signal before choosing Answer Rare Signal.');
    return menus;
  }

  function menuBadge(menu) {
    var entries = menu && menu.loaded ? menu.entries : [];
    var attention = entries.filter(function (entry) { return ['claim', 'ready', 'recovery', 'review'].includes(entry.kind); });
    var active = entries.filter(function (entry) { return ['resume', 'waiting'].includes(entry.kind); });
    var shown = attention.length ? attention : active;
    var count = shown.reduce(function (sum, entry) { return sum + entry.count; }, 0);
    var kind = !attention.length ? 'active' : attention.every(function (entry) { return entry.kind === 'claim'; }) ? 'claims'
      : attention.some(function (entry) { return ['recovery', 'review'].includes(entry.kind); }) ? 'review' : 'ready';
    return { count: count, countLowerBound: shown.some(function (entry) { return entry.countLowerBound; }), kind: kind, activeCount: active.reduce(function (sum, entry) { return sum + entry.count; }, 0) };
  }

  var api = { journeyDashboardVersion: 1, menuStatuses: menuStatuses, menuBadge: menuBadge, missionStatus: missionStatus, missionClaims: missionClaims, legendaryRoadmap: legendaryRoadmap, recommendations: recommendations, route: route, objectiveRoutes: objectiveRoutes, bountyRoutes: bountyRoutes, bountyRouteOptions: bountyRouteOptions, itemMealCooldown: itemMealCooldown, runAvailability: runAvailability, bagStackSpace: bagStackSpace, craftingGoal: craftingGoal, options: options };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MoonpetPlayOptions = api;
})(typeof window !== 'undefined' ? window : globalThis);
