const test = require('node:test');
const assert = require('node:assert/strict');
const { createStreamerStore } = require('../streamer-store');

function createMemoryPool() {
  const rows = new Map();
  return {
    async execute(query, params = []) {
      if (query.includes('INSERT IGNORE INTO streamer_state')) {
        const [userId, overlayId, state] = params;
        if (!rows.has(userId)) rows.set(userId, { user_id: userId, overlay_id: overlayId, state });
        return [[], []];
      }
      if (query.includes('SELECT overlay_id FROM streamer_state')) {
        const record = rows.get(params[0]);
        return [record ? [{ overlay_id: record.overlay_id }] : [], []];
      }
      if (query.includes('SELECT user_id, state FROM streamer_state')) {
        const record = [...rows.values()].find((item) => item.overlay_id === params[0]);
        return [record ? [{ user_id: record.user_id, state: record.state }] : [], []];
      }
      if (query.includes('SELECT state FROM streamer_state')) {
        const record = rows.get(params[0]);
        return [record ? [{ state: record.state }] : [], []];
      }
      if (query.includes('UPDATE streamer_state SET state')) {
        const record = rows.get(params[1]);
        record.state = params[0];
        return [[], []];
      }
      return [[], []];
    },
    async getConnection() {
      return {
        execute: this.execute.bind(this),
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
      };
    },
  };
}

test('streamer states and public overlay IDs are isolated by account', async () => {
  const emissions = [];
  const io = { to: (room) => ({ emit: (event, state) => emissions.push({ room, event, state }) }) };
  const pool = createMemoryPool();
  const store = createStreamerStore(pool, io);
  await store.initialize();

  const firstOverlay = await store.ensureStreamer('streamer-a');
  const secondOverlay = await store.ensureStreamer('streamer-b');
  assert.match(firstOverlay, /^[a-f0-9]{32}$/);
  assert.match(secondOverlay, /^[a-f0-9]{32}$/);
  assert.notEqual(firstOverlay, secondOverlay);

  await store.update('streamer-a', { tier: 'Mythic', bintang: 10 });
  const updated = await store.update('streamer-a', { win: 1 });
  assert.equal(updated.win, 1);
  assert.equal(updated.bintang, 11);
  assert.equal((await store.getByUserId('streamer-b')).bintang, 0);
  assert.equal((await store.getByOverlayId(firstOverlay)).state.bintang, 11);
  assert.equal((await store.getByOverlayId(secondOverlay)).state.bintang, 0);
  assert.equal(emissions[1].room, 'streamer:streamer-a');

  await store.update('streamer-b', { tier: 'Mythic', division: null, bintang: 24 });
  const customTarget = await store.update('streamer-b', { target: 250 });
  assert.equal(customTarget.target, 250);
  const afterWin = await store.update('streamer-b', { win: 1 });
  assert.equal(afterWin.tier, 'Mythical Honor');
  assert.equal(afterWin.target, 250);
  assert.equal((await store.getByUserId('streamer-b')).target, 250);
  const afterLoss = await store.update('streamer-b', { lose: 1 });
  assert.equal(afterLoss.lose, 1);
  assert.equal(afterLoss.tier, 'Mythic');
  assert.equal(afterLoss.bintang, afterWin.bintang - 1);
  const afterProtectedLoss = await store.update('streamer-b', { protectedLose: true });
  assert.equal(afterProtectedLoss.lose, 2);
  assert.equal(afterProtectedLoss.tier, 'Mythic');
  assert.equal(afterProtectedLoss.bintang, afterLoss.bintang);
  assert.equal(afterProtectedLoss.rankProgress, afterLoss.rankProgress);
  assert.equal(afterProtectedLoss.target, 250);

  const lowerRank = await store.update('streamer-b', {
    tier: 'Elite',
    division: 3,
    bintang: 0,
    target: 250,
  });
  assert.equal(lowerRank.target, 4);

  await store.update('streamer-a', { tier: 'Legend', division: 1, bintang: 4 });
  const promoted = await store.update('streamer-a', { win: 2 });
  assert.equal(promoted.tier, 'Mythic');
  assert.equal(promoted.bintang, 0);
  assert.equal(promoted.rankProgress, 112);

  const legacyOverlay = await store.ensureStreamer('streamer-legacy');
  await pool.execute('UPDATE streamer_state SET state = ? WHERE user_id = ?', [
    JSON.stringify({
      tier: 'Elite',
      rankName: '',
      rankIcon: 'elite',
      bintang: 0,
      target: 100,
      win: 0,
      lose: 0,
    }),
    'streamer-legacy',
  ]);
  const migrated = (await store.getByOverlayId(legacyOverlay)).state;
  assert.equal(migrated.tier, 'Elite');
  assert.equal(migrated.division, 3);
  assert.equal(migrated.target, 4);
  assert.equal(migrated.rankProgress, 9);
});
