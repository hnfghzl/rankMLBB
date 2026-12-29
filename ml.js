// Sambungan ke Mobile Legends lewat Rone Arena API (komunitas, TIDAK resmi)
const API = 'https://arena.fastapicloud.dev/api';
const LOOKUP_API = 'https://api.rantey.com/v1/mlbb';
const NAMA = ['Warrior', 'Elite', 'Master', 'Grandmaster', 'Epic', 'Legend'];
const { metric } = require('@vercel/functions');
const isControlAuthorized = require('./control-auth');
const IKON_RANK = [
  [10, 'warrior'],
  [25, 'elite'],
  [45, 'master'],
  [75, 'grandmaster'],
  [105, 'epic'],
  [135, 'legend'],
  [160, 'mythic'],
  [185, 'honor'],
  [235, 'glory'],
  [Infinity, 'immortal'],
];

function ikonRank(level) {
  const rank = IKON_RANK.find(([batas]) => level <= batas);
  return rank ? rank[1] : '';
}

async function panggil(url, opsi = {}) {
  const startedAt = performance.now();
  let outcome = 'error';
  try {
    const res = await fetch(API + url, { ...opsi, signal: AbortSignal.timeout(15000) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.code !== 0) throw new Error(j.msg || j.message || `API error ${res.status}`);
    outcome = 'success';
    return j.data;
  } finally {
    metric('mlbb.rone_api.requests', 1, { outcome });
    metric('mlbb.rone_api.duration_ms', performance.now() - startedAt);
  }
}

function hitungRank(level, ranks) {
  const teratas = ranks.reduce((a, b) => (b.rankid_end > a.rankid_end ? b : a));
  // Perkiraan: Mythical Glory mulai di 50 bintang, jadi Mythic 0 = awal Glory - 50
  const awalMythic = teratas.rankid_start - 50;
  if (level >= awalMythic) {
    const bintang = level - awalMythic;
    if (bintang >= 100) return { tier: 'Mythical Immortal', rankIcon: 'immortal', rankName: '', bintang, target: 1000 };
    if (bintang >= 50) return { tier: 'Mythical Glory', rankIcon: 'glory', rankName: '', bintang, target: 100 };
    if (bintang >= 25) return { tier: 'Mythical Honor', rankIcon: 'honor', rankName: '', bintang, target: 50 };
    return { tier: 'Mythic', rankIcon: 'mythic', rankName: '', bintang, target: 25 };
  }
  const r = ranks.find((x) => level >= x.rankid_start && level <= x.rankid_end);
  if (!r) throw new Error('rank_level tidak dikenali: ' + level);
  return {
    tier: NAMA[r.bigrank - 1] || 'Mythic',
    rankIcon: ikonRank(level),
    rankName: '',
    bintang: level - r.rankid_start + 1,
    target: r.rankid_end - r.rankid_start + 1,
  };
}

module.exports = (app, express, ubah) => {
  let timer;
  app.use('/ml', express.json());

  const rute = (nama, fn) => app.post('/ml/' + nama, async (req, res) => {
    if (!isControlAuthorized(req.get('X-Control-Token'))) {
      res.status(401).json({ pesan: 'Masukkan token kontrol yang benar untuk menggunakan kontrol akun.' });
      return;
    }
    try {
      const hasil = await fn(req.body);
      res.json(typeof hasil === 'string' ? { pesan: hasil } : hasil);
    } catch (e) {
      res.status(e.statusCode || 400).json({ pesan: e.message });
    }
  });
  const post = (url, body) => panggil(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });

  rute('lookup', async ({ id, server } = {}) => {
    if (!/^\d+$/.test(String(id || '')) || !/^\d+$/.test(String(server || ''))) {
      const e = new Error('Masukkan ID pemain dan ID server berupa angka.');
      e.statusCode = 400;
      throw e;
    }
    if (!process.env.RANTEY_API_KEY) {
      const e = new Error('Pencarian langsung belum dikonfigurasi. Tambahkan RANTEY_API_KEY pada environment server.');
      e.statusCode = 503;
      throw e;
    }

    const startedAt = performance.now();
    let outcome = 'error';
    try {
      let response;
      try {
        response = await fetch(`${LOOKUP_API}/${encodeURIComponent(id)}/${encodeURIComponent(server)}`, {
          headers: { 'X-Api-Key': process.env.RANTEY_API_KEY },
          signal: AbortSignal.timeout(15000),
        });
      } catch (e) {
        const error = new Error('Layanan pencarian rank tidak dapat dihubungi. Coba lagi nanti.');
        error.statusCode = 502;
        throw error;
      }

      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success || !result.data || !result.data.rank || !result.data.rank.current) {
        const error = new Error(result.message || result.error || `Layanan pencarian rank gagal (${response.status}).`);
        error.statusCode = response.status === 429 ? 429 : 502;
        throw error;
      }

      const { data } = result;
      const overall = data.statistics && data.statistics.overall;
      const totalMatches = Number(overall && overall.totalMatches);
      const winMatches = Number(overall && overall.winMatches);
      const statsAvailable = Boolean(overall) &&
        Number.isSafeInteger(totalMatches) &&
        Number.isSafeInteger(winMatches) &&
        totalMatches >= 0 && winMatches >= 0 && winMatches <= totalMatches;
      const mythicPoints = Number(data.rank.mythicPoints) || 0;
      const rank = data.rank.current.tierName || data.rank.current.majorTier || 'Rank tidak tersedia';
      const rankName = mythicPoints > 0 ? `${rank} · ${mythicPoints}★` : rank;
      const rankIcon = ikonRank(Number(data.rank.current.rankId));
      const updates = { rankName, rankIcon };
      if (statsAvailable) {
        updates.win = winMatches;
        updates.lose = totalMatches - winMatches;
      }
      await ubah(updates);
      outcome = 'success';

      return {
        pesan: statsAvailable
          ? 'Rank dan statistik total WIN/LOSE berhasil ditemukan.'
          : 'Rank ditemukan, tetapi statistik WIN/LOSE tidak tersedia; nilai overlay tidak diubah.',
        pemain: {
          nama: data.username || 'Nama tidak tersedia',
          rank,
          rankIcon,
          level: data.level,
          mythicPoints,
          win: statsAvailable ? winMatches : null,
          lose: statsAvailable ? totalMatches - winMatches : null,
        },
      };
    } finally {
      metric('mlbb.rantey_api.requests', 1, { outcome });
      metric('mlbb.rantey_api.duration_ms', performance.now() - startedAt);
    }
  });

  rute('kode', async ({ id, server }) => {
    await post('/user/auth/send-vc', { role_id: Number(id), zone_id: Number(server) });
    return 'Kode dikirim. Cek mail di dalam game.';
  });

  rute('login', async ({ id, server, kode }) => {
    const { jwt } = await post('/user/auth/login', { role_id: Number(id), zone_id: Number(server), vc: Number(kode) });
    const auth = { headers: { Authorization: 'Bearer ' + jwt } };
    const ranks = (await panggil('/academy/ranks?size=100')).records.map((x) => x.data);
    let awal; // win/lose saat mulai live
    clearInterval(timer);

    const sinkron = async () => {
      const info = await panggil('/user/info', auth);
      await ubah(hitungRank(info.rank_level, ranks));
      // Endpoint statistik berstatus deprecated: kalau gagal, win/lose tetap manual
      try {
        const s = await panggil('/user/stats', auth);
        const kini = { win: s.wc, lose: s.tc - s.wc };
        awal = awal || kini;
        await ubah({ win: kini.win - awal.win, lose: kini.lose - awal.lose });
        return 'Tersambung. Rank dan WIN/LOSE disinkron tiap 1 menit.';
      } catch (e) {
        return 'Rank tersambung, tapi WIN/LOSE gagal: ' + e.message;
      }
    };
    const pesan = await sinkron();
    if (!process.env.VERCEL) {
      timer = setInterval(() => sinkron().catch((e) => console.error(e.message)), 60000);
    }
    return pesan;
  });
};
