const deepFreeze = (value) => {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
};

export const PET_GUIDANCE_PRIORITY = deepFreeze({
  evolution_ready: 100,
  season_reward: 90,
  personality: 80,
  achievement: 70,
  feature: 60,
  job: 50,
  shop: 40,
});

function positiveInteger(value) {
  return Math.max(0, Math.floor(Number(value) || 0));
}

export function buildPetGuidanceCandidates(state = {}) {
  const candidates = [];
  const evolution = state.evolution || null;
  if (evolution?.ready && evolution.evolution_id) {
    candidates.push({
      key: `evolution-ready:${evolution.evolution_id}`,
      type: 'evolution_ready',
      title: `${evolution.name} evolution is ready`,
      detail: 'All requirements are complete. Evolve now to unlock its new content and power.',
      callback_data: 'pet:evolve',
    });
  }
  for (const tier of state.season?.tiers || []) {
    if (!tier.unlocked || tier.claimed_at) continue;
    candidates.push({
      key: `season-ready:${tier.season_key || state.season.key}:${tier.tier_id}`,
      scope: 'account',
      season_key: tier.season_key || state.season.key,
      type: 'season_reward',
      title: `${tier.title} is ready to claim`,
      detail: `${positiveInteger(tier.required_xp)} season XP milestone reached.`,
      callback_data: `pet:season:claim:${tier.tier_id}:${tier.season_key || state.season.key}`,
    });
  }
  for (const trait of state.personalities || []) {
    if (!trait?.unlocked_at || !trait.trait_id) continue;
    candidates.push({
      key: `personality:${trait.trait_id}`,
      type: 'personality',
      title: `Personality unlocked: ${trait.name || trait.trait_id}`,
      detail: 'Your Moonpet now uses this trait in reactions and compatible encounters.',
      callback_data: 'pet:identity:personality',
    });
  }
  for (const achievement of state.achievements || []) {
    if (!achievement?.unlocked_at || !achievement.achievement_id) continue;
    candidates.push({
      key: `achievement:${achievement.achievement_id}`,
      type: 'achievement',
      title: `Achievement unlocked: ${achievement.title || achievement.achievement_id}`,
      detail: achievement.description || 'A permanent Moonpet achievement was added to your record.',
      callback_data: 'pet:achievements',
    });
  }
  for (const feature of state.features || []) {
    if (!feature?.key || !feature.available) continue;
    candidates.push({
      key: `feature:${feature.key}`,
      type: 'feature',
      title: `${feature.title} unlocked`,
      detail: feature.detail || 'A new Moonpet activity is now available.',
      callback_data: feature.callback_data || 'pet:coach',
    });
  }
  for (const job of state.jobs || []) {
    if (!job?.key || !job.available) continue;
    candidates.push({
      key: `job:${job.key}`,
      type: 'job',
      title: `New job available: ${job.title}`,
      detail: `Requires Level ${positiveInteger(job.min_level)} and evolution stage ${positiveInteger(job.min_evolution_stage)}.`,
      callback_data: 'pet:work',
    });
  }
  for (const item of state.shop_items || []) {
    if (!item?.key || !item.unlocked) continue;
    candidates.push({
      key: `shop:${item.key}`,
      type: 'shop',
      title: `Shop upgrade unlocked: ${item.title}`,
      detail: item.affordable ? 'You can afford it now.' : 'It is available once you collect the listed currency.',
      callback_data: 'pet:shop',
    });
  }
  return candidates.sort((left, right) => (PET_GUIDANCE_PRIORITY[right.type] || 0) - (PET_GUIDANCE_PRIORITY[left.type] || 0));
}

function missionAction(mission = {}) {
  const key = `${mission.key || ''} ${mission.title || ''}`.toLowerCase();
  if (String(mission.key || '').includes('pet-daily-care-set')) {
    const next = (mission.steps || []).find((step) => ['feed', 'play', 'clean'].includes(step.key) && !step.completed);
    const choices = { feed: ['🍖 Feed Now', 'pet:feed'], play: ['🎮 Play Now', 'pet:play'], clean: ['🧼 Clean Now', 'pet:clean'] };
    return next ? { label: choices[next.key][0], callback_data: choices[next.key][1] }
      : { label: '📋 Open Care', callback_data: 'pet:details' };
  }
  if (key.includes('feed')) return { label: '🍖 Feed Now', callback_data: 'pet:feed' };
  if (key.includes('train')) return { label: '🏋️ Train Now', callback_data: 'pet:train' };
  if (key.includes('trade')) return { label: '💱 Open Trade', callback_data: 'pet:trade' };
  if (key.includes('shop') || key.includes('buy') || key.includes('equip')) return { label: '🛒 Open Shop', callback_data: 'pet:shop' };
  if (key.includes('adventure') || key.includes('run')) return { label: '🏃 Start Moon Run', callback_data: 'pet:run' };
  if (key.includes('bank')) return { label: '💼 Pet Jobs', callback_data: 'pet:work' };
  return { label: '🎯 View Missions', callback_data: 'pet:missions' };
}

function isSpecialActionAvailable(state = {}, key) {
  const status = state?.special_actions?.[key];
  return status ? status.available !== false : true;
}
function activityBlocksCare(state = {}) { return state.activity?.status === 'active'; }
function reviewBlockingActivity() {
  return { key: 'activity_running', title: 'Review your background activity', detail: 'Sleep and Train unlock after the activity ends. Other care and Contracts remain available while it runs.', label: '⏱ Check Activity', callback_data: 'pet:activity' };
}

export function choosePetNextAction(state = {}) {
  const pet = state.pet || null;
  if (!pet) return null;
  if (state.weekly_boss?.pending_rewards?.length) {
    return { key: 'weekly-boss-reward', title: 'Recover your saved Weekly Boss reward', detail: 'Open the boss board to collect the original victory reward without energy or another attack.', label: '🎁 Saved Boss Reward', callback_data: 'pet:boss' };
  }
  if (state.activity?.ready) {
    return { key: 'claim_activity', title: state.activity.recovery_pending ? 'Recover the saved activity reward' : 'Claim the finished activity', detail: state.activity.recovery_pending ? 'Retry the saved claim; the reward will not be issued twice.' : 'Rewards are ready now. Compare the next duration preview before claiming.', label: '🎁 Claim', callback_data: 'pet:claim' };
  }
  if (state.active_run) {
    const runId = String(state.active_run.run_id || '');
    if (state.active_run.status === 'extractable' && runId) {
      return { key: 'extract-run', title: 'Bank your Moon Run rewards', detail: 'The current run can be safely extracted now.', label: '🏦 Extract', callback_data: `pet:run:${runId}:extract` };
    }
    return { key: 'continue-run', title: 'Continue your active Moon Run', detail: 'Resolve the current route before starting another grind.', label: '🏃 Continue Run', callback_data: 'pet:run' };
  }
  if (positiveInteger(pet.health) <= 45) return { key: 'health', title: 'Stabilise health first', detail: 'Feed, clean, rest and play before taking risks.', label: '📋 Check Needs', callback_data: 'pet:details' };
  if (positiveInteger(pet.hunger) >= 75) return { key: 'feed', title: 'Feed your Moonpet', detail: 'Hunger is high and will drag health down.', label: '🍖 Feed Now', callback_data: 'pet:feed' };
  if (positiveInteger(pet.cleanliness) <= 35) return { key: 'clean', title: 'Clean your Moonpet', detail: 'Cleanliness is low and needs attention.', label: '🧼 Clean Now', callback_data: 'pet:clean' };
  if (positiveInteger(pet.energy) <= 25) {
    if (isSpecialActionAvailable(state, 'energy_drink')) {
      return { key: 'energy_drink', title: 'Restore energy', detail: 'Use ENERGY DRINK in the Care Console before training, boss fights or Moon Runs.', label: '⚡ Open Care', callback_data: 'pet:details' };
    }
    if (activityBlocksCare(state)) return reviewBlockingActivity();
    return { key: 'sleep', title: 'Restore energy with sleep', detail: 'ENERGY DRINK is on cooldown or capped today, so sleep now to recover safely.', label: '😴 Sleep Now', callback_data: 'pet:sleep' };
  }
  if (positiveInteger(pet.happiness) <= 35) {
    if (isSpecialActionAvailable(state, 'dance')) {
      return { key: 'dance', title: 'Raise happiness', detail: 'Use DANCE in the Care Console for a bounded happiness boost.', label: '🎵 Open Care', callback_data: 'pet:details' };
    }
    if (isSpecialActionAvailable(state, 'cuddles')) {
      return { key: 'cuddles', title: 'Raise happiness', detail: 'DANCE is blocked right now. Use CUDDLES in the Care Console for a bounded happiness boost.', label: '💞 Open Care', callback_data: 'pet:details' };
    }
    return { key: 'play', title: 'Raise happiness with play', detail: 'DANCE and CUDDLES are blocked right now, so play to recover happiness.', label: '🎮 Play Now', callback_data: 'pet:play' };
  }
  const readyTier = (state.season?.tiers || []).find((tier) => tier.unlocked && !tier.claimed_at);
  if (readyTier) return { key: `season:${readyTier.tier_id}`, title: `Claim ${readyTier.title}`, detail: 'This reward is unlocked and waiting.', label: '🎁 Claim Reward', callback_data: `pet:season:claim:${readyTier.tier_id}:${readyTier.season_key || state.season.key}` };
  if (state.evolution?.ready) return { key: 'evolve', title: `Evolve into ${state.evolution.name}`, detail: 'Every requirement is complete; this unlocks the next content tier.', label: '🧬 Evolve Now', callback_data: 'pet:evolve' };
  if (state.evolution && Array.isArray(state.evolution.missing) && state.evolution.missing.length) {
    const missing = state.evolution.missing[0];
    return { key: `evolution-grind:${missing.key || 'requirement'}`, title: `Work toward ${state.evolution.name}`, detail: `${missing.label}: ${positiveInteger(missing.current)}/${positiveInteger(missing.required)}. ${missing.source || 'Keep progressing to obtain it.'}`, label: missing.action_label || (missing.callback_data?.includes('boss') ? '👑 Fight Boss' : '🏃 Start Moon Run'), callback_data: missing.callback_data || 'pet:run' };
  }
  const economyAction = [...(state.economy_actions || [])]
    .filter((entry) => entry?.callback_data)
    .sort((left, right) => positiveInteger(right.priority) - positiveInteger(left.priority))[0];
  if (economyAction && positiveInteger(economyAction.priority) >= 80) return economyAction;
  const mission = (state.missions || []).find((entry) => !entry.completed);
  if (mission) {
    const action = missionAction(mission);
    if (action.callback_data === 'pet:train' && activityBlocksCare(state)) return reviewBlockingActivity();
    return { key: `mission:${mission.key}`, title: mission.title, detail: 'Complete this next to advance today’s mission set.', ...action };
  }
  if (state.weekly_boss?.available) return { key: 'weekly-boss', title: `Use today’s attack on ${state.weekly_boss.title || 'the Weekly Boss'}`, detail: 'One attempt is available before the UTC reset.', label: '👑 Weekly Boss', callback_data: 'pet:boss' };
  if (economyAction) return economyAction;
  const upgrade = (state.shop_items || []).find((item) => item.unlocked && item.affordable && !item.equipped);
  if (upgrade) return { key: `buy:${upgrade.key}`, title: `Equip ${upgrade.title}`, detail: 'You already have enough currency for this upgrade.', label: '🛒 Open Shop', callback_data: 'pet:shop' };
  if (state.activity) return { key: 'activity_running', title: 'Activity is accumulating', detail: 'You can keep playing while the activity runs, or leave and return to claim.', label: '⏱ Check Activity', callback_data: 'pet:activity' };
  return { key: 'timed-work', title: 'Choose a timed activity', detail: 'Compare recovery, training, work and exploration rewards by duration.', label: '⏱ Activities', callback_data: 'pet:activity' };
}

export function mergePetGuidanceReplyMarkup(replyMarkup = null, nextAction = null) {
  const existing = Array.isArray(replyMarkup?.inline_keyboard) ? replyMarkup.inline_keyboard : [];
  if (!nextAction?.callback_data) return { inline_keyboard: existing };
  const guidanceRow = [
    { text: nextAction.label || '🧭 Next Move', callback_data: nextAction.callback_data },
    { text: '🧭 Coach', callback_data: 'pet:coach' },
  ];
  const duplicate = existing.some((row) => row.some((button) => button.callback_data === nextAction.callback_data));
  return { inline_keyboard: [duplicate ? [{ text: '🧭 Coach', callback_data: 'pet:coach' }] : guidanceRow, ...existing] };
}
