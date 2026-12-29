const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const { Redis } = require('@upstash/redis');
const IORedis = require('ioredis');
const { metric } = require('@vercel/functions');
const isControlAuthorized = require('./control-auth');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { transports: ['websocket'] });
const FILE = path.join(__dirname, 'data.json');
const STATE_KEY = 'rank-mlbb:state';
const DEFAULT_STATE = { tier: 'Mythic', rankName: '', rankIcon: '', bintang: 0, target: 1000, win: 0, lose: 0 };
const IKON_RANK_VALID = new Set([
  'warrior', 'elite', 'master', 'grandmaster', 'epic',
  'legend', 'mythic', 'honor', 'glory', 'immortal',
]);
const useRedis = Boolean(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);

if (process.env.VERCEL && (!useRedis || !process.env.REDIS_URL)) {
  throw new Error('Vercel deployment requires the connected Upstash Redis environment variables.');
}
const controlConfigured = !process.env.VERCEL ||
  Boolean(process.env.CONTROL_TOKEN && process.env.CONTROL_TOKEN.length >= 32);
if (!controlConfigured) {
  console.error('CONTROL_TOKEN is missing or too short; overlay controls are disabled.');
}

const redis = useRedis ? Redis.fromEnv() : null;
let state;

function bacaStateLokal() {
  if (!fs.existsSync(FILE)) return { ...DEFAULT_STATE };
  try {
    return { ...DEFAULT_STATE, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) };
  } catch (error) {
    throw new Error(`Tidak bisa membaca ${FILE}: ${error.message}`);
  }
}

state = redis ? { ...DEFAULT_STATE } : bacaStateLokal();

let redisReady = Promise.resolve(true);
if (process.env.REDIS_URL) {
  const publisher = new IORedis(process.env.REDIS_URL);
  const subscriber = publisher.duplicate();
  publisher.on('error', (error) => console.error('Redis publisher error:', error.message));
  subscriber.on('error', (error) => console.error('Redis subscriber error:', error.message));
  io.adapter(createAdapter(publisher, subscriber));
  const whenReady = (client) => client.status === 'ready'
    ? Promise.resolve()
    : new Promise((resolve, reject) => {
      client.once('ready', resolve);
      client.once('error', reject);
    });
  redisReady = Promise.all([whenReady(publisher), whenReady(subscriber)])
    .then(() => true)
    .catch((error) => {
      console.error('Redis realtime adapter failed to connect:', error.message);
      return false;
    });
}

const angka = (v) => Math.max(0, Math.min(9999, parseInt(v, 10) || 0));

async function bacaState() {
  if (!redis) return state;

  const startedAt = performance.now();
  let outcome = 'error';
  try {
    const saved = await redis.get(STATE_KEY);
    if (saved === null) {
      await redis.set(STATE_KEY, state);
    } else {
      state = { ...DEFAULT_STATE, ...(typeof saved === 'string' ? JSON.parse(saved) : saved) };
    }
    outcome = 'success';
    return state;
  } finally {
    metric('rank.state.read', 1, { outcome });
    metric('rank.state.read_duration_ms', performance.now() - startedAt);
  }
}

async function simpan(d) {
  const startedAt = performance.now();
  let outcome = 'error';
  try {
    if (!await redisReady) throw new Error('Redis realtime adapter is unavailable.');
    const current = await bacaState();
    const icon = String(d.rankIcon !== undefined ? d.rankIcon : current.rankIcon);
    state = {
      tier: String(d.tier || current.tier).slice(0, 30),
      rankName: String(d.rankName !== undefined ? d.rankName : current.rankName).slice(0, 60),
      rankIcon: IKON_RANK_VALID.has(icon) ? icon : '',
      bintang: angka(d.bintang !== undefined ? d.bintang : current.bintang),
      target: angka(d.target !== undefined ? d.target : current.target) || 1,
      win: angka(d.win !== undefined ? d.win : current.win),
      lose: angka(d.lose !== undefined ? d.lose : current.lose),
    };

    if (redis) await redis.set(STATE_KEY, state);
    else fs.writeFileSync(FILE, JSON.stringify(state));
    io.emit('state', state);
    outcome = 'success';
    return state;
  } finally {
    metric('rank.state.write', 1, { outcome });
    metric('rank.state.write_duration_ms', performance.now() - startedAt);
  }
}

app.use(express.static(path.join(__dirname, 'public')));
require('./ml')(app, express, simpan);

io.on('connection', (socket) => {
  const controlToken = socket.handshake.auth && socket.handshake.auth.controlToken;
  socket.emit('control:status', {
    authorized: isControlAuthorized(controlToken),
    configured: controlConfigured,
  });

  redisReady.then((ready) => {
    if (!ready) throw new Error('Redis realtime adapter is unavailable.');
    return bacaState();
  })
    .then((current) => socket.emit('state', current))
    .catch((error) => {
      console.error('Failed to load rank state:', error.message);
      socket.emit('state:error', { pesan: 'Gagal memuat data overlay. Periksa koneksi penyimpanan.' });
    });

  socket.on('update', (d = {}) => {
      if (!isControlAuthorized(socket.handshake.auth && socket.handshake.auth.controlToken)) {
        socket.emit('state:error', { pesan: 'Masukkan token kontrol yang benar untuk mengubah overlay.' });
        return;
      }
    simpan(d).catch((error) => {
      console.error('Failed to save rank state:', error.message);
      socket.emit('state:error', { pesan: 'Gagal menyimpan perubahan overlay.' });
    });
  });
});

server.on('error', (error) => {
  console.error('HTTP server error:', error.message);
});

if (process.env.VERCEL) {
  server.listen(process.env.PORT || 3000);
} else {
  const port = process.env.PORT || 3000;
  server.listen(port, '127.0.0.1', () => {
    console.log(`Kontrol : http://localhost:${port}`);
    console.log(`Overlay : http://localhost:${port}/overlay.html`);
  });
}
