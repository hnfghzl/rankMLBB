const LOWER_RANKS = [
  { tier: 'Warrior', divisions: 3, starsPerDivision: 3, rankIcon: 'warrior' },
  { tier: 'Elite', divisions: 3, starsPerDivision: 4, rankIcon: 'elite' },
  { tier: 'Master', divisions: 4, starsPerDivision: 4, rankIcon: 'master' },
  { tier: 'Grandmaster', divisions: 5, starsPerDivision: 5, rankIcon: 'grandmaster' },
  { tier: 'Epic', divisions: 5, starsPerDivision: 5, rankIcon: 'epic' },
  { tier: 'Legend', divisions: 5, starsPerDivision: 5, rankIcon: 'legend' },
];
const LOWER_RANK_STARS = LOWER_RANKS.reduce(
  (total, rank) => total + rank.divisions * rank.starsPerDivision,
  0,
);
const HIGHER_RANKS = [
  { tier: 'Mythic', minimumStars: 0, target: 25, rankIcon: 'mythic' },
  { tier: 'Mythical Honor', minimumStars: 25, target: 50, rankIcon: 'honor' },
  { tier: 'Mythical Glory', minimumStars: 50, target: 100, rankIcon: 'glory' },
  { tier: 'Mythical Immortal', minimumStars: 100, target: 1000, rankIcon: 'immortal' },
];
const MAX_RANK_PROGRESS = LOWER_RANK_STARS + 9999;

function hitungBintang(current, updates, next) {
  if (updates.bintang !== undefined) return next.bintang;

  const deltaWin = updates.win === undefined ? 0 : next.win - current.win;
  const deltaLose = updates.protectedLose === true || updates.lose === undefined
    ? 0
    : next.lose - current.lose;
  return Math.max(0, Math.min(9999, current.bintang + deltaWin - deltaLose));
}

function progressFromRank(state) {
  if (Number.isSafeInteger(state.rankProgress)) {
    return Math.max(0, Math.min(MAX_RANK_PROGRESS, state.rankProgress));
  }

  const tierName = String(state.tier || '').toLowerCase();
  const rankIndex = LOWER_RANKS.findIndex((rank) => rank.tier.toLowerCase() === tierName);
  if (rankIndex !== -1) {
    const rank = LOWER_RANKS[rankIndex];
    const starsBeforeTier = LOWER_RANKS
      .slice(0, rankIndex)
      .reduce((total, previous) => total + previous.divisions * previous.starsPerDivision, 0);
    const division = Number(state.division);
    const currentDivision = Number.isInteger(division) && division >= 1 && division <= rank.divisions
      ? division
      : rank.divisions;
    const stars = Math.max(0, Number.parseInt(state.bintang, 10) || 0);
    return Math.min(MAX_RANK_PROGRESS, starsBeforeTier +
      (rank.divisions - currentDivision) * rank.starsPerDivision + stars);
  }

  const higherRank = HIGHER_RANKS.find((rank) => rank.tier.toLowerCase() === tierName) || HIGHER_RANKS[0];
  const stars = Math.max(higherRank.minimumStars, Number.parseInt(state.bintang, 10) || 0);
  return Math.min(MAX_RANK_PROGRESS, LOWER_RANK_STARS + stars);
}

function rankAtProgress(progress) {
  const rankProgress = Math.max(0, Math.min(MAX_RANK_PROGRESS, Math.trunc(progress)));
  let remaining = rankProgress;
  for (const rank of LOWER_RANKS) {
    const rankStars = rank.divisions * rank.starsPerDivision;
    if (remaining < rankStars) {
      const completedDivisions = Math.floor(remaining / rank.starsPerDivision);
      return {
        tier: rank.tier,
        division: rank.divisions - completedDivisions,
        rankName: '',
        rankIcon: rank.rankIcon,
        bintang: remaining % rank.starsPerDivision,
        target: rank.starsPerDivision,
        rankProgress,
      };
    }
    remaining -= rankStars;
  }

  const mythicStars = remaining;
  const rank = mythicStars >= 100
    ? HIGHER_RANKS[3]
    : mythicStars >= 50
      ? HIGHER_RANKS[2]
      : mythicStars >= 25
        ? HIGHER_RANKS[1]
        : HIGHER_RANKS[0];
  return {
    tier: rank.tier,
    division: null,
    rankName: '',
    rankIcon: rank.rankIcon,
    bintang: mythicStars,
    target: rank.target,
    rankProgress: LOWER_RANK_STARS + mythicStars,
  };
}

function progressRankForUpdate(current, updates, next) {
  const rankEdited = ['tier', 'division', 'bintang'].some((key) => updates[key] !== undefined);
  const countersEdited = updates.win !== undefined || updates.lose !== undefined;
  if (!rankEdited && !countersEdited) return null;

  if (rankEdited) {
    if (
      updates.tier === undefined &&
      updates.division === undefined &&
      Number(updates.bintang) < 0
    ) {
      return rankAtProgress(progressFromRank(current) + Math.trunc(Number(updates.bintang)));
    }
    if (
      updates.tier === undefined &&
      updates.division === undefined &&
      updates.bintang !== undefined
    ) {
      return rankAtProgress(
        progressFromRank(current) + next.bintang - current.bintang,
      );
    }
    return rankAtProgress(progressFromRank({
      ...current,
      ...updates,
      rankProgress: null,
      bintang: next.bintang,
    }));
  }

  const deltaWin = updates.win === undefined ? 0 : next.win - current.win;
  const deltaLose = updates.protectedLose === true || updates.lose === undefined
    ? 0
    : next.lose - current.lose;
  return rankAtProgress(progressFromRank(current) + deltaWin - deltaLose);
}

module.exports = { hitungBintang, progressFromRank, rankAtProgress, progressRankForUpdate };
