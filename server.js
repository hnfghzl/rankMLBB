const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const FILE = path.join(__dirname, 'data.json');
const IKON_RANK_VALID = new Set([
  'warrior', 'elite', 'master', 'grandmaster', 'epic',
  'legend', 'mythic', 'honor', 'glory', 'immortal',
]);

// Data rank, disimpan supaya tidak hilang saat server dimatikan
let state = { tier: 'Mythic', rankName: '', rankIcon: '', bintang: 0, target: 1000, win: 0, lose: 0 };
try { state = { ...state, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch {}

const angka = (v) => Math.max(0, Math.min(9999, parseInt(v, 10) || 0));

app.use(express.static(path.join(__dirname, 'public')));

function simpan(d) {
  state = { ...state, ...d };
  fs.writeFileSync(FILE, JSON.stringify(state));
  io.emit('state', state);
}
require('./ml')(app, express, simpan);

io.on('connection', (socket) => {
  socket.emit('state', state);
  socket.on('update', (d = {}) => {
    state = {
      tier: String(d.tier || state.tier).slice(0, 30),
      rankName: String(d.rankName !== undefined ? d.rankName : state.rankName).slice(0, 60),
      rankIcon: d.rankIcon === undefined
        ? state.rankIcon
        : (IKON_RANK_VALID.has(String(d.rankIcon)) ? String(d.rankIcon) : ''),
      bintang: angka(d.bintang),
      target: angka(d.target) || 1,
      win: angka(d.win),
      lose: angka(d.lose),
    };
    fs.writeFileSync(FILE, JSON.stringify(state));
    io.emit('state', state);
  });
});

// 127.0.0.1 = hanya bisa dibuka dari komputer ini
server.listen(3000, '127.0.0.1', () => {
  console.log('Kontrol : http://localhost:3000');
  console.log('Overlay : http://localhost:3000/overlay.html');
});
