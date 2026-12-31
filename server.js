const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const IORedis = require('ioredis');
const { createStreamerStore } = require('./streamer-store');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  transports: ['websocket'],
});

if (process.env.VERCEL) app.set('trust proxy', 1);
if (process.env.VERCEL && !process.env.REDIS_URL) {
  throw new Error('REDIS_URL is required on Vercel to share realtime updates between functions.');
}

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

function respondError(res, message, error) {
  console.error(message, error.message);
  res.status(500).json({ pesan: message });
}

app.use((req, res, next) => {
  ready.then(
    () => next(),
    (error) => respondError(res, 'Server gagal diinisialisasi.', error),
  );
});

async function start() {
  const [{ auth, pool }, { toNodeHandler, fromNodeHeaders }] = await Promise.all([
    import('./auth.mjs'),
    import('better-auth/node'),
  ]);
  if (process.env.VERCEL && !(await redisReady)) {
    throw new Error('Could not connect to Redis on Vercel. Check REDIS_URL.');
  }
  const store = createStreamerStore(pool, io);
  await store.initialize();

  app.all('/api/auth/*', toNodeHandler(auth));
  app.use(express.static(path.join(__dirname, 'public')));
  app.use(express.json({ limit: '16kb' }));

  async function sessionForRequest(req) {
    return auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  }

  app.get('/api/me', async (req, res) => {
    try {
      const session = await sessionForRequest(req);
      if (!session) {
        res.status(401).json({ pesan: 'Silakan masuk terlebih dahulu.' });
        return;
      }

      const overlayId = await store.ensureStreamer(session.user.id);
      res.json({
        user: { id: session.user.id, name: session.user.name, email: session.user.email },
        overlayId,
      });
    } catch (error) {
      respondError(res, 'Gagal memuat sesi akun.', error);
    }
  });

  return { auth, store, fromNodeHeaders };
}

server.on('error', (error) => {
  console.error('HTTP server error:', error.message);
});

const ready = start().catch((error) => {
  console.error('Server startup failed:', error.message);
  throw error;
});
ready.catch(() => {});

io.on('connection', (socket) => {
  async function getAuthorizedUserId(auth, fromNodeHeaders) {
    const userId = socket.data.userId;
    if (!userId) throw new Error('Masuk ke akun untuk mengubah overlay.');

    const session = await auth.api.getSession({
      headers: fromNodeHeaders(socket.request.headers),
    });
    if (session?.user?.id !== userId) {
      socket.disconnect(true);
      throw new Error('Sesi berakhir. Masuk kembali untuk mengubah overlay.');
    }
    return userId;
  }

  function reportUpdateError(error) {
    console.error('Failed to save streamer state:', error.message);
    socket.emit('state:error', { pesan: error.message || 'Gagal menyimpan perubahan overlay.' });
  }

  async function initializeSocket() {
    const { auth, store, fromNodeHeaders } = await ready;
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(socket.request.headers),
    });

    if (session) {
      const userId = session.user.id;
      await store.ensureStreamer(userId);
      socket.data.userId = userId;
      await socket.join(`streamer:${userId}`);
      socket.emit('control:status', { authorized: true, configured: true });
      socket.emit('state', await store.getByUserId(userId));
      return;
    }

    const authData = socket.handshake.auth || {};
    const overlayId = authData.overlayId || socket.handshake.query.overlayId;
    if (typeof overlayId !== 'string' || !/^[a-f0-9]{32}$/.test(overlayId)) {
      socket.emit('control:status', { authorized: false, configured: true });
      socket.emit('state:error', { pesan: 'Link overlay tidak valid.' });
      socket.disconnect(true);
      return;
    }

    const streamer = await store.getByOverlayId(overlayId);
    if (!streamer) {
      socket.emit('control:status', { authorized: false, configured: true });
      socket.emit('state:error', { pesan: 'Link overlay tidak ditemukan.' });
      socket.disconnect(true);
      return;
    }

    await socket.join(`streamer:${streamer.userId}`);
    socket.emit('control:status', { authorized: false, configured: true });
    socket.emit('state', streamer.state);
  }

  initializeSocket().catch((error) => {
    console.error('Failed to initialize streamer connection:', error.message);
    socket.emit('state:error', { pesan: 'Gagal memuat overlay. Coba muat ulang halaman.' });
    socket.disconnect(true);
  });

  socket.on('update', async (updates = {}) => {
    try {
      const { auth, store, fromNodeHeaders } = await ready;
      const userId = await getAuthorizedUserId(auth, fromNodeHeaders);
      await store.update(userId, updates);
    } catch (error) {
      reportUpdateError(error);
    }
  });

  socket.on('protected-lose', async () => {
    try {
      const { auth, store, fromNodeHeaders } = await ready;
      const userId = await getAuthorizedUserId(auth, fromNodeHeaders);
      await store.update(userId, { protectedLose: true });
    } catch (error) {
      reportUpdateError(error);
    }
  });
});

module.exports = server;

if (require.main === module && !process.env.VERCEL) {
  ready.then(() => {
    const port = process.env.PORT || 3000;
    server.listen(port, '127.0.0.1', () => {
      console.log(`Dashboard : http://localhost:${port}`);
      console.log(`Overlay   : gunakan link publik dari dashboard`);
    });
  }).catch(() => {
    process.exitCode = 1;
  });
}
