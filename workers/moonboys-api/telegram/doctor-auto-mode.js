// A private owner action authorizes future eligible website repairs.
export const WEBSITE_REPO = 'crypto-moonboys/crypto-moonboys.github.io';
export const AUTO_MODE = '(SELECT mode FROM doctor_auto_control ORDER BY revision DESC LIMIT 1)';
export const AUTO_REVISION = '(SELECT COALESCE(MAX(revision), 0) FROM doctor_auto_control)';

export async function doctorMode(db) {
  return await db.prepare('SELECT mode, revision FROM doctor_auto_control ORDER BY revision DESC LIMIT 1').first()
    || { mode: 'manual', revision: 0 };
}

export function autoModeButton(mode) {
  return { text: 'Enable Doctor Auto', callback_data: 'doctor:standing:' + mode.revision };
}

export async function setDoctorMode(db, mode, actor, { revision = null, messageId = null } = {}) {
  const result = await db.prepare(`INSERT INTO doctor_auto_control (revision, mode, actor_telegram_id, message_id, recorded_at)
    SELECT ${AUTO_REVISION} + 1, ?, ?, ?, ?
    WHERE (? IS NULL OR ${AUTO_REVISION} = ?)
      AND (? IS NULL OR ? > (SELECT COALESCE(MAX(message_id), 0) FROM doctor_auto_control))
      AND (? IS NOT NULL OR COALESCE(${AUTO_MODE}, 'manual') <> ?)`)
    .bind(mode, actor, messageId, Date.now(), revision, revision, messageId, messageId, messageId, mode).run();
  return result.meta.changes === 1;
}
