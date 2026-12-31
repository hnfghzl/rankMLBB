const crypto = require('crypto');
const { metric } = require('@vercel/functions');
const {
  hitungBintang,
  progressFromRank,
  progressRankForUpdate,
  rankAtProgress,
} = require('./rank-state');

const DEFAULT_STATE = {
  tier: 'Warrior',
  division: 3,
  rankName: '',
  rankIcon: 'warrior',
  bintang: 0,
  target: 3,
  rankProgress: 0,
  win: 0,
  lose: 0,
};
const VALID_ICONS = new Set([
  'warrior', 'elite', 'master', 'grandmaster', 'epic',
  'legend', 'mythic', 'honor', 'glory', 'immortal',
]);

function angka(value) {
  return Math.max(0, Math.min(9999, Number.parseInt(value, 10) || 0));
}

function targetRank(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 1000 ? parsed : fallback;
}

function isMythicTier(tier) {
  return ['Mythic', 'Mythical Honor', 'Mythical Glory', 'Mythical Immortal'].includes(tier);
}

function bacaJson(value) {
  const parsed = typeof value === 'string' ? JSON.parse(value) : value;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Streamer state must be a JSON object.');
  }
  const merged = {
    ...DEFAULT_STATE,
    ...parsed,
    division: parsed.division === undefined ? null : parsed.division,
  };
  const rankProgress = Number.isSafeInteger(parsed.rankProgress)
    ? parsed.rankProgress
    : progressFromRank({ ...merged, rankProgress: null });
  const rank = rankAtProgress(rankProgress);
  return {
    ...merged,
    ...rank,
    target: isMythicTier(rank.tier) ? targetRank(parsed.target, rank.target) : rank.target,
  };
}

function createStreamerStore(pool, io) {
  async function initialize() {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS streamer_state (
        user_id VARCHAR(128) NOT NULL PRIMARY KEY,
        overlay_id CHAR(32) NOT NULL UNIQUE,
        state JSON NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB
    `);
  }

  async function ensureStreamer(userId) {
    const overlayId = crypto.randomBytes(16).toString('hex');
    await pool.execute(
      'INSERT IGNORE INTO streamer_state (user_id, overlay_id, state) VALUES (?, ?, ?)',
      [userId, overlayId, JSON.stringify(DEFAULT_STATE)],
    );
    const [rows] = await pool.execute(
      'SELECT overlay_id FROM streamer_state WHERE user_id = ?',
      [userId],
    );
    if (!rows.length) throw new Error('Could not initialize streamer overlay state.');
    return rows[0].overlay_id;
  }

  async function getByUserId(userId) {
    const startedAt = performance.now();
    let outcome = 'error';
    try {
      const [rows] = await pool.execute(
        'SELECT state FROM streamer_state WHERE user_id = ?',
        [userId],
      );
      if (!rows.length) return null;
      outcome = 'success';
      return bacaJson(rows[0].state);
    } finally {
      metric('rank.state.read', 1, { outcome });
      metric('rank.state.read_duration_ms', performance.now() - startedAt);
    }
  }

  async function getByOverlayId(overlayId) {
    const [rows] = await pool.execute(
      'SELECT user_id, state FROM streamer_state WHERE overlay_id = ?',
      [overlayId],
    );
    if (!rows.length) return null;
    return { userId: rows[0].user_id, state: bacaJson(rows[0].state) };
  }

  async function update(userId, updates = {}) {
    const startedAt = performance.now();
    let outcome = 'error';
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute(
        'SELECT state FROM streamer_state WHERE user_id = ? FOR UPDATE',
        [userId],
      );
      if (!rows.length) throw new Error('Streamer state is not initialized.');
      const current = bacaJson(rows[0].state);
      const next = {
        bintang: angka(updates.bintang !== undefined ? updates.bintang : current.bintang),
        win: angka(updates.win !== undefined ? updates.win : current.win),
        lose: angka(updates.lose !== undefined
          ? updates.lose
          : updates.protectedLose === true ? current.lose + 1 : current.lose),
      };
      const progression = progressRankForUpdate(current, updates, next);
      const icon = String(updates.rankIcon !== undefined ? updates.rankIcon : current.rankIcon);
      const tier = progression ? progression.tier : updates.tier || current.tier;
      const target = progression
        ? isMythicTier(tier)
          ? targetRank(
            updates.target,
            isMythicTier(current.tier) ? current.target : progression.target,
          )
          : progression.target
        : targetRank(updates.target, current.target);
      const state = {
        tier: String(tier).slice(0, 30),
        division: progression ? progression.division : current.division,
        rankName: progression
          ? ''
          : String(updates.rankName !== undefined ? updates.rankName : current.rankName).slice(0, 60),
        rankIcon: progression
          ? progression.rankIcon
          : VALID_ICONS.has(icon) ? icon : '',
        bintang: progression ? progression.bintang : hitungBintang(current, updates, next),
        target,
        rankProgress: progression ? progression.rankProgress : current.rankProgress,
        win: next.win,
        lose: next.lose,
      };

      await connection.execute(
        'UPDATE streamer_state SET state = ? WHERE user_id = ?',
        [JSON.stringify(state), userId],
      );
      await connection.commit();
      io.to(`streamer:${userId}`).emit('state', state);
      outcome = 'success';
      return state;
    } catch (error) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error('Failed to roll back streamer state update:', rollbackError.message);
      }
      throw error;
    } finally {
      connection.release();
      metric('rank.state.write', 1, { outcome });
      metric('rank.state.write_duration_ms', performance.now() - startedAt);
    }
  }

  return { initialize, ensureStreamer, getByUserId, getByOverlayId, update };
}

module.exports = { createStreamerStore };
