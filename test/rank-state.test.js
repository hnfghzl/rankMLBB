const test = require('node:test');
const assert = require('node:assert/strict');
const { hitungBintang, progressFromRank, rankAtProgress, progressRankForUpdate } = require('../rank-state');

test('adding a win adds one star', () => {
  assert.equal(
    hitungBintang(
      { bintang: 8, win: 20, lose: 5 },
      { win: 21 },
      { bintang: 8, win: 21, lose: 5 },
    ),
    9,
  );
});

test('adding a normal loss removes one star but never demotes below zero', () => {
  assert.equal(
    hitungBintang(
      { bintang: 8, win: 20, lose: 5 },
      { lose: 6 },
      { bintang: 8, win: 20, lose: 6 },
    ),
    7,
  );
  assert.equal(
    hitungBintang(
      { bintang: 0, win: 20, lose: 5 },
      { lose: 6 },
      { bintang: 0, win: 20, lose: 6 },
    ),
    0,
  );
});

test('protected loss increments the lose counter without changing rank progress', () => {
  const current = {
    tier: 'Mythic', division: null, bintang: 8, target: 25,
    rankProgress: 120, win: 20, lose: 5,
  };
  const next = { bintang: 8, win: 20, lose: 6 };
  const protectedUpdate = { lose: 6, protectedLose: true };
  assert.equal(hitungBintang(current, protectedUpdate, next), 8);
  assert.deepEqual(progressRankForUpdate(current, protectedUpdate, next), {
    tier: 'Mythic', division: null, rankName: '', rankIcon: 'mythic',
    bintang: 8, target: 25, rankProgress: 120,
  });
  assert.deepEqual(progressRankForUpdate(current, { lose: 6 }, next), {
    tier: 'Mythic', division: null, rankName: '', rankIcon: 'mythic',
    bintang: 7, target: 25, rankProgress: 119,
  });
});

test('unchanged counters do not move stars and resetting counters preserves stars', () => {
  const current = { bintang: 8, win: 20, lose: 5 };
  assert.equal(hitungBintang(current, { win: 20 }, current), 8);
  assert.equal(
    hitungBintang(current, { win: 0, lose: 0, bintang: 8 }, { bintang: 8, win: 0, lose: 0 }),
    8,
  );
});

test('manual star updates take precedence over counter deltas', () => {
  assert.equal(
    hitungBintang(
      { bintang: 8, win: 20, lose: 5 },
      { win: 21, bintang: 12 },
      { bintang: 12, win: 21, lose: 5 },
    ),
    12,
  );
});

test('division boundaries match the 112 stars from Warrior through Legend', () => {
  assert.deepEqual(rankAtProgress(0), {
    tier: 'Warrior', division: 3, rankName: '', rankIcon: 'warrior',
    bintang: 0, target: 3, rankProgress: 0,
  });
  assert.deepEqual(rankAtProgress(3), {
    tier: 'Warrior', division: 2, rankName: '', rankIcon: 'warrior',
    bintang: 0, target: 3, rankProgress: 3,
  });
  assert.deepEqual(rankAtProgress(9), {
    tier: 'Elite', division: 3, rankName: '', rankIcon: 'elite',
    bintang: 0, target: 4, rankProgress: 9,
  });
  assert.equal(rankAtProgress(21).tier, 'Master');
  assert.equal(rankAtProgress(37).tier, 'Grandmaster');
  assert.equal(rankAtProgress(62).tier, 'Epic');
  assert.equal(rankAtProgress(87).tier, 'Legend');
  assert.deepEqual(rankAtProgress(112), {
    tier: 'Mythic', division: null, rankName: '', rankIcon: 'mythic',
    bintang: 0, target: 25, rankProgress: 112,
  });
});

test('wins promote across divisions and normal losses demote across tier boundaries', () => {
  const current = {
    tier: 'Legend', division: 1, bintang: 4, target: 5,
    rankProgress: 111, win: 20, lose: 4,
  };
  const promoted = progressRankForUpdate(current, { win: 21 }, { win: 21, lose: 4, bintang: 4 });
  assert.equal(promoted.tier, 'Mythic');
  assert.equal(promoted.bintang, 0);

  const demoted = progressRankForUpdate(
    { ...promoted, win: 21, lose: 4 },
    { lose: 5 },
    { win: 21, lose: 5, bintang: 0 },
  );
  assert.equal(demoted.tier, 'Legend');
  assert.equal(demoted.division, 1);
  assert.equal(demoted.bintang, 4);
});

test('manual tier and division selection resets the rank progress origin', () => {
  assert.equal(progressFromRank({ tier: 'Grandmaster', division: 5, bintang: 0 }), 37);
  const selected = progressRankForUpdate(
    { tier: 'Mythic', division: null, bintang: 24, rankProgress: 136 },
    { tier: 'Warrior', division: 3, bintang: 0 },
    { bintang: 0, win: 0, lose: 0 },
  );
  assert.equal(selected.tier, 'Warrior');
  assert.equal(selected.division, 3);
  assert.equal(selected.rankProgress, 0);
});

test('decreasing a division star at zero demotes to the previous division', () => {
  const demoted = progressRankForUpdate(
    {
      tier: 'Warrior', division: 2, bintang: 0, target: 3,
      rankProgress: 3, win: 0, lose: 0,
    },
    { bintang: -1 },
    { bintang: 0, win: 0, lose: 0 },
  );
  assert.equal(demoted.tier, 'Warrior');
  assert.equal(demoted.division, 3);
  assert.equal(demoted.bintang, 2);
});

test('manually reducing Mythical Glory stars demotes to Honor at the 50-star boundary', () => {
  const current = {
    tier: 'Mythical Glory', division: null, bintang: 50, target: 100,
    rankProgress: 162, win: 20, lose: 4,
  };
  const demoted = progressRankForUpdate(
    current,
    { bintang: 49 },
    { bintang: 49, win: 20, lose: 4 },
  );
  assert.equal(demoted.tier, 'Mythical Honor');
  assert.equal(demoted.bintang, 49);
  assert.equal(demoted.rankProgress, 161);
});
