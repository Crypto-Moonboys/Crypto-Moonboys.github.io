import { buildPetLiveSystemsState } from '../workers/moonboys-api/pets/live-systems.js';
import { __petMediaTestHooks as hooks } from '../workers/moonboys-api/worker.js';

// Model a current client request using the pet and activity rendered before dispatch.
// Explicit IDs and encounter previews, including null/empty ones, must never be repaired.
// Missing-ID regressions call the real dispatcher directly.
// HTTP/browser request handlers call the real dispatcher directly.
export async function dispatchRenderedPetAction(db, owner, user, body, token) {
  if (['activity_claim', 'activity_cancel'].includes(body.action) && !Object.hasOwn(body, 'session_id')) {
    const activity = await db.prepare(`SELECT id FROM telegram_pet_activity_sessions
      WHERE telegram_id=? AND (status='active' OR (status='completed' AND json_valid(metadata)=1
        AND json_extract(metadata,'$.claim_state')='claiming'))
      ORDER BY CASE WHEN status='active' THEN 0 ELSE 1 END, claimed_at ASC LIMIT 1`).bind(String(owner)).first();
    body = { ...body, session_id: activity?.id || null };
  }
  if (body.action === 'weekly_boss' && ['strike', 'outsmart', 'endure'].includes(body.move) && !Object.hasOwn(body, 'preview_key')) {
    const guidance = await hooks.buildPetGuidanceState(db, owner);
    body = { ...body, preview_key: guidance?.weekly_boss.preview_key };
  }
  const needsPreview = ['district_mission', 'seasonal_boss'].includes(body.action) && !Object.hasOwn(body, 'preview_key');
  if (needsPreview || !Object.hasOwn(body, 'displayed_pet_id')) {
    const pet = await hooks.getPetProfile(db, owner);
    body = { displayed_pet_id: pet?.pet_id || null, ...body };
    if (needsPreview && pet) {
      const live = await buildPetLiveSystemsState(db, owner, pet, {});
      const target = body.action === 'district_mission' ? live.regions.find(region => region.key === body.region_key) : live.seasonal_boss;
      body.preview_key = target?.preview_key;
    }
  }
  return hooks.processPetMiniAppAction(db, owner, user, body, token);
}
