process.on('uncaughtException', e => {
  console.error('\nERRO: ' + (e.stack || e.message));
  if (!process.pkg) process.exit(1);
  console.error('\nTire um print desta janela. Aperte Enter para fechar.');
  process.stdin.resume();
  process.stdin.once('data', () => process.exit(1));
});
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

let PORT = Number(process.env.PORT) || 3000;
const DATA = process.env.DATA_FILE || path.join(process.pkg ? path.dirname(process.execPath) : __dirname, 'data.json');

/* ---------- contas ---------- */
let db = { users: {} };
try { db = JSON.parse(fs.readFileSync(DATA, 'utf8')); }
catch (e) { if (e.code !== 'ENOENT') { console.error('data.json ilegivel, abortando para nao apagar contas', e); process.exit(1); } }
let dirty = false;
function save() {
  if (!dirty) return;
  dirty = false;
  fs.writeFileSync(DATA + '.tmp', JSON.stringify(db));
  fs.renameSync(DATA + '.tmp', DATA);
}
setInterval(save, 3000);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { save(); process.exit(0); });

const SKINS = { poeira: 0, oceano: 60, floresta: 120, lava: 250, neon: 400, galaxia: 700, ouro: 1200, xverde: 2000 };
const hash = (pass, salt) => crypto.scryptSync(pass, salt, 32).toString('hex');
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const today = () => new Date().toISOString().slice(0, 10);
const get = k => Object.prototype.hasOwnProperty.call(db.users, k) ? db.users[k] : null;

function daily(u) {
  if (!u.daily || u.daily.day !== today()) u.daily = { day: today(), eaten: 0, done: false };
  return u.daily;
}
const online = new Map(); // key -> ws

function profile(k) {
  const u = get(k);
  return { name: u.name, coins: u.coins, skins: u.skins, skin: u.skin, elo: u.elo, wins: u.wins, losses: u.losses, daily: daily(u) };
}
const card = k => ({ name: get(k).name, elo: get(k).elo, online: online.has(k), playing: !!online.get(k)?.room });
function sendMe(k) {
  const ws = online.get(k), u = get(k);
  if (!ws) return;
  const top = Object.keys(db.users).sort((a, b) => db.users[b].elo - db.users[a].elo).slice(0, 10).map(card);
  send(ws, { t: 'me', me: profile(k), friends: u.friends.map(card), requests: u.requests.map(card), top });
}
const notifyFriends = k => get(k)?.friends.forEach(sendMe);
const send = (ws, m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
const toast = (ws, msg) => send(ws, { t: 'toast', msg });

/* ---------- partidas ---------- */
const TICK = 1 / 30;
const rooms = new Set();
let rankedQueue = [];
let nextId = 1;
const rand = (a, b) => a + Math.random() * (b - a);

function spawnPoint(r) {
  const a = rand(0, Math.PI * 2), d = Math.sqrt(Math.random()) * r;
  return { x: Math.cos(a) * d, z: Math.sin(a) * d };
}
// tipo: 0 arbusto, 1 arvore, 2 carro, 3 casa | power: 4 turbo, 5 escudo, 6 ima
const MIN_R = [0, 2.2, 3.4, 5];
const VALUE = [0.5, 1.4, 3, 7];
function makeItem(radius) {
  const p = spawnPoint(radius), n = Math.random();
  const type = n < 0.55 ? 0 : n < 0.8 ? 1 : n < 0.91 ? 2 : n < 0.97 ? 3 : 4 + Math.floor(Math.random() * 3);
  return { id: nextId++, type, x: +p.x.toFixed(1), z: +p.z.toFixed(1) };
}

function createRoom(mode) {
  const size = mode === 'ranked' ? 70 : 100;
  const room = { mode, size, zone: size, time: mode === 'casual' ? Infinity : 120, wait: mode === 'casual' ? 0 : 3, players: new Map(), items: new Map(), n: 0, over: false };
  for (let i = 0; i < (mode === 'ranked' ? 150 : 260); i++) { const it = makeItem(size); room.items.set(it.id, it); }
  rooms.add(room);
  return room;
}

function spawn(p, room) {
  Object.assign(p, spawnPoint(room.zone * 0.8), { r: 1.5, vx: 0, vz: 0, alive: true, shield: 3, turbo: 0, magnet: 0, dash: 0, pull: 0, dead: 0, pulling: 0 });
}

function join(ws, room) {
  leave(ws);
  const p = { id: nextId++, ws, key: ws.key, ix: 0, iz: 0, coins: 0, kills: 0 };
  spawn(p, room);
  if (room.mode !== 'casual') { // lados opostos
    const side = room.players.size ? 1 : -1;
    p.x = side * room.size * 0.5; p.z = 0;
  }
  room.players.set(p.id, p);
  ws.room = room; ws.player = p;
  send(ws, { t: 'joined', id: p.id, mode: room.mode, size: room.size, items: [...room.items.values()] });
  notifyFriends(ws.key);
}

function leave(ws) {
  rankedQueue = rankedQueue.filter(w => w !== ws);
  const room = ws.room, p = ws.player;
  if (!room) return;
  room.players.delete(p.id);
  ws.room = ws.player = null;
  reward(p);
  // sair no meio de um duelo conta como derrota
  if (room.mode !== 'casual' && !room.over && room.players.size === 1) finish(room, [...room.players.values()][0], p);
  if (!room.players.size) rooms.delete(room);
  notifyFriends(ws.key);
  sendMe(ws.key);
}

function reward(p) {
  const u = get(p.key);
  const c = Math.floor(p.coins);
  if (c > 0) { u.coins += c; p.coins -= c; dirty = true; }
}

function eatProgress(p, n) {
  const u = get(p.key), d = daily(u);
  d.eaten += n; dirty = true;
  if (!d.done && d.eaten >= 100) { d.done = true; u.coins += 50; toast(p.ws, 'Missao diaria completa: +50 moedas'); }
}

function finish(room, winner, loser) {
  room.over = true;
  let delta = 0;
  if (winner) {
    const w = get(winner.key), l = loser && get(loser.key);
    if (room.mode === 'ranked' && l) {
      delta = Math.max(1, Math.round(32 * (1 - 1 / (1 + 10 ** ((l.elo - w.elo) / 400)))));
      w.elo += delta; l.elo = Math.max(0, l.elo - delta);
      w.wins++; l.losses++;
    }
    w.coins += room.mode === 'ranked' ? 40 : 10;
    dirty = true;
  }
  for (const p of room.players.values()) reward(p);
  const msg = { t: 'over', mode: room.mode, winner: winner ? get(winner.key).name : null, delta };
  for (const p of [...room.players.values()]) {
    send(p.ws, { ...msg, won: p === winner });
    p.ws.room = p.ws.player = null;
    notifyFriends(p.key); sendMe(p.key);
  }
  if (loser && online.has(loser.key) && !room.players.has(loser.id)) sendMe(loser.key);
  room.players.clear();
  rooms.delete(room);
}

function step(room, dt) {
  const events = [];
  if (room.wait > 0) { room.wait -= dt; return events; }
  room.time -= dt;
  if (room.mode !== 'casual') room.zone = room.size * Math.max(0.2, Math.min(1, room.time / 100));
  const list = [...room.players.values()];

  for (const p of list) {
    if (!p.alive) { p.dead -= dt; if (p.dead <= 0 && room.mode === 'casual') spawn(p, room); continue; }
    for (const k of ['shield', 'turbo', 'magnet', 'dash', 'pull', 'pulling']) p[k] = Math.max(0, p[k] - dt);
    const speed = (26 - Math.min(p.r, 12)) * (p.turbo > 0 ? 1.6 : 1);
    const ease = Math.min(1, dt * 5);
    p.vx += (p.ix * speed - p.vx) * ease;
    p.vz += (p.iz * speed - p.vz) * ease;
    p.x += p.vx * dt; p.z += p.vz * dt;
    const d = Math.hypot(p.x, p.z);
    if (d > room.zone) {
      if (room.mode === 'casual') { p.x *= room.zone / d; p.z *= room.zone / d; }
      else p.r = Math.max(1, p.r - dt * 0.8); // fora da zona voce encolhe
    }
    const reach = p.r * (p.magnet > 0 ? 3 : 1.2) + (p.pulling > 0 ? 9 : 0);
    let ate = 0;
    for (const it of room.items.values()) {
      const need = MIN_R[it.type] || 0;
      if (p.r < need || (it.x - p.x) ** 2 + (it.z - p.z) ** 2 > reach * reach) continue;
      room.items.delete(it.id);
      events.push({ e: 'eat', item: it.id, by: p.id });
      if (it.type === 4) p.turbo = 6;
      else if (it.type === 5) p.shield = 6;
      else if (it.type === 6) p.magnet = 8;
      else {
        p.r = Math.min(18, Math.sqrt(p.r * p.r + VALUE[it.type]));
        p.coins += VALUE[it.type] * 0.2; ate++;
      }
    }
    if (ate) eatProgress(p, ate);
  }

  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    let a = list[i], b = list[j];
    if (!a.alive || !b.alive) continue;
    if (b.r > a.r) [a, b] = [b, a];
    const d = Math.hypot(a.x - b.x, a.z - b.z);
    if (d > a.r + b.r * 0.3) continue;
    if (a.r > b.r * 1.15 && b.shield <= 0) {
      b.alive = false; b.dead = 3;
      a.r = Math.min(18, Math.sqrt(a.r * a.r + b.r * b.r * 0.6));
      a.coins += 10; a.kills++;
      events.push({ e: 'kill', a: get(a.key).name, b: get(b.key).name });
    } else { // ricochete
      const nx = (a.x - b.x) / (d || 1), nz = (a.z - b.z) / (d || 1);
      a.vx += nx * 25; a.vz += nz * 25; b.vx -= nx * 25; b.vz -= nz * 25;
    }
  }

  while (room.items.size < (room.mode === 'ranked' ? 150 : 260)) {
    const it = makeItem(room.zone);
    room.items.set(it.id, it);
    events.push({ e: 'new', item: it });
  }

  if (room.mode !== 'casual') {
    const alive = list.filter(p => p.alive);
    if (alive.length === 1 && list.length === 2) events.push({ e: 'end', w: alive[0], l: list.find(p => !p.alive) });
    else if (room.time <= 0) {
      const [w, l] = list.sort((a, b) => b.r - a.r);
      events.push({ e: 'end', w: Math.abs(w.r - l.r) < 0.05 ? null : w, l });
    }
  }
  return events;
}

let frame = 0;
setInterval(() => {
  frame++;
  for (const room of rooms) {
    const events = step(room, TICK);
    const end = events.find(e => e.e === 'end');
    const out = events.filter(e => e.e !== 'end');
    room.pending = (room.pending || []).concat(out);
    if (frame % 2 && !end) continue;
    const msg = {
      t: 's', zone: +room.zone.toFixed(1), time: room.time === Infinity ? null : Math.ceil(room.time), wait: Math.ceil(Math.max(0, room.wait)),
      events: room.pending,
      players: [...room.players.values()].map(p => ({
        id: p.id, n: get(p.key).name, skin: get(p.key).skin, x: +p.x.toFixed(2), z: +p.z.toFixed(2), r: +p.r.toFixed(2),
        a: p.alive, sh: p.shield > 0, pu: p.pulling > 0, k: p.kills, dash: Math.ceil(p.dash), pull: Math.ceil(p.pull), em: p.emoteUntil > Date.now() ? p.emote : null
      }))
    };
    room.pending = [];
    for (const p of room.players.values()) send(p.ws, msg);
    if (end) finish(room, end.w, end.l);
  }
}, TICK * 1000);

/* ---------- mensagens ---------- */
const attempts = new Map(); // ip -> contagem por minuto
setInterval(() => attempts.clear(), 60000);
const EMOTES = ['👋', '😂', '😎', '😡', '🌪️', 'GG'];

function login(ws, key, token) {
  const old = online.get(key);
  if (old && old !== ws) { toast(old, 'Sua conta entrou em outro lugar'); leave(old); old.key = null; old.close(); }
  ws.key = key;
  online.set(key, ws);
  if (token) send(ws, { t: 'token', token });
  sendMe(key); notifyFriends(key);
}

const handlers = {
  register(ws, m) {
    const name = String(m.name || '').trim(), pass = String(m.pass || '');
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) return toast(ws, 'Nome: 3 a 16 letras, numeros ou _');
    if (pass.length < 6 || pass.length > 64) return toast(ws, 'Senha: pelo menos 6 caracteres');
    const key = name.toLowerCase();
    if (get(key) || key in Object.prototype) return toast(ws, 'Esse nome ja existe');
    const salt = crypto.randomBytes(16).toString('hex'), token = crypto.randomBytes(24).toString('hex');
    db.users[key] = { name, salt, pass: hash(pass, salt), token: sha(token), coins: 0, skins: ['poeira'], skin: 'poeira', elo: 1000, wins: 0, losses: 0, friends: [], requests: [] };
    dirty = true;
    login(ws, key, token);
  },
  login(ws, m) {
    const key = String(m.name || '').trim().toLowerCase(), u = get(key);
    if (!u || hash(String(m.pass || '').slice(0, 64), u.salt) !== u.pass) return toast(ws, 'Nome ou senha errados');
    const token = crypto.randomBytes(24).toString('hex');
    u.token = sha(token); dirty = true;
    login(ws, key, token);
  },
  resume(ws, m) {
    const h = sha(String(m.token || ''));
    const key = Object.keys(db.users).find(k => db.users[k].token === h);
    if (key) login(ws, key); else send(ws, { t: 'logout' });
  },
  casual(ws) {
    const room = [...rooms].find(r => r.mode === 'casual' && r.players.size < 12) || createRoom('casual');
    if (ws.room !== room) join(ws, room);
  },
  ranked(ws) {
    leave(ws);
    rankedQueue = rankedQueue.filter(w => w.readyState === 1 && w.key);
    const me = get(ws.key).elo;
    rankedQueue.sort((a, b) => Math.abs(get(a.key).elo - me) - Math.abs(get(b.key).elo - me));
    const other = rankedQueue.shift();
    if (!other) { rankedQueue.push(ws); return send(ws, { t: 'queue' }); }
    const room = createRoom('ranked');
    join(other, room); join(ws, room);
  },
  leave(ws) { leave(ws); send(ws, { t: 'left' }); },
  input(ws, m) {
    const p = ws.player;
    if (!p) return;
    let x = Number(m.x) || 0, z = Number(m.z) || 0;
    const l = Math.hypot(x, z);
    if (l > 1) { x /= l; z /= l; }
    p.ix = x; p.iz = z;
  },
  skill(ws, m) {
    const p = ws.player;
    if (!p || !p.alive || ws.room.wait > 0) return;
    if (m.s === 'dash' && p.dash <= 0) { p.vx += p.ix * 70; p.vz += p.iz * 70; p.dash = 5; }
    if (m.s === 'pull' && p.pull <= 0) { p.pulling = 1.5; p.pull = 12; }
  },
  emote(ws, m) {
    const p = ws.player;
    if (p && EMOTES.includes(m.e)) { p.emote = m.e; p.emoteUntil = Date.now() + 2500; }
  },
  skin(ws, m) {
    const u = get(ws.key), s = String(m.id);
    if (!Object.prototype.hasOwnProperty.call(SKINS, s)) return;
    if (!u.skins.includes(s)) {
      if (u.coins < SKINS[s]) return toast(ws, 'Moedas insuficientes');
      u.coins -= SKINS[s]; u.skins.push(s);
    }
    u.skin = s; dirty = true; sendMe(ws.key);
  },
  addFriend(ws, m) {
    const k = String(m.name || '').trim().toLowerCase(), other = get(k), u = get(ws.key);
    if (!other || k === ws.key) return toast(ws, 'Jogador nao encontrado');
    if (u.friends.includes(k)) return toast(ws, 'Voces ja sao amigos');
    if (u.requests.includes(k)) return handlers.answer(ws, { name: k, ok: true });
    if (!other.requests.includes(ws.key) && other.requests.length < 50) other.requests.push(ws.key);
    dirty = true; sendMe(k); toast(ws, 'Pedido enviado');
  },
  answer(ws, m) {
    const k = String(m.name || '').toLowerCase(), u = get(ws.key);
    if (!u.requests.includes(k)) return;
    u.requests = u.requests.filter(x => x !== k);
    if (m.ok) {
      const o = get(k);
      o.requests = o.requests.filter(x => x !== ws.key);
      if (!u.friends.includes(k)) u.friends.push(k);
      if (!o.friends.includes(ws.key)) o.friends.push(ws.key);
    }
    dirty = true; sendMe(ws.key); sendMe(k);
  },
  removeFriend(ws, m) {
    const k = String(m.name || '').toLowerCase(), u = get(ws.key);
    if (!u.friends.includes(k)) return;
    u.friends = u.friends.filter(x => x !== k);
    get(k).friends = get(k).friends.filter(x => x !== ws.key);
    dirty = true; sendMe(ws.key); sendMe(k);
  },
  invite(ws, m) {
    const k = String(m.name || '').toLowerCase(), o = online.get(k);
    if (!get(ws.key).friends.includes(k) || !o) return toast(ws, 'Amigo offline');
    if (o.room) return toast(ws, 'Seu amigo esta em partida');
    ws.invited = k;
    send(o, { t: 'invite', from: get(ws.key).name });
    toast(ws, 'Convite enviado');
  },
  accept(ws, m) {
    const host = online.get(String(m.from || '').toLowerCase());
    if (!host || host.invited !== ws.key || host.room) return toast(ws, 'Convite expirou');
    host.invited = null;
    const room = createRoom('duel');
    join(host, room); join(ws, room);
  }
};

/* ---------- http ---------- */
const three = path.join(path.dirname(require.resolve('three')), 'three.module.js');
const files = {
  '/': ['public/index.html', 'text/html'],
  '/game.js': ['public/game.js', 'text/javascript'],
  '/style.css': ['public/style.css', 'text/css'],
  '/three.js': [three, 'text/javascript']
};
const server = http.createServer((req, res) => {
  const f = files[req.url.split('?')[0]];
  if (!f) { res.writeHead(404); return res.end('404'); }
  res.writeHead(200, { 'content-type': f[1] + '; charset=utf-8', 'x-content-type-options': 'nosniff' });
  fs.createReadStream(path.resolve(__dirname, f[0])).pipe(res);
});

const wss = new WebSocketServer({ server, maxPayload: 2048 });
wss.on('connection', (ws, req) => {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',').pop().trim();
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', raw => {
    try {
      const m = JSON.parse(raw);
      if (!m || !Object.prototype.hasOwnProperty.call(handlers, m.t)) return;
      const auth = m.t === 'login' || m.t === 'register';
      if (auth) {
        const n = (attempts.get(ip) || 0) + 1;
        attempts.set(ip, n);
        if (n > 15) return toast(ws, 'Muitas tentativas, espere 1 minuto');
      } else if (m.t !== 'resume' && !ws.key) return;
      handlers[m.t](ws, m);
    } catch (e) { console.error(e.message); }
  });
  ws.on('close', () => {
    const k = ws.key;
    if (!k || online.get(k) !== ws) return;
    leave(ws);
    online.delete(k);
    notifyFriends(k);
  });
});
setInterval(() => wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; ws.ping(); }), 15000);

server.once('listening', () => {
  const url = 'http://localhost:' + PORT;
  console.log('xverdes aberto em ' + url);
  if (!process.pkg) return;
  for (const n of Object.values(require('os').networkInterfaces()).flat())
    if (n.family === 'IPv4' && !n.internal) console.log('Na mesma rede Wi-Fi, os amigos abrem: http://' + n.address + ':' + PORT);
  console.log('Deixe esta janela aberta enquanto joga.');
  if (process.platform === 'win32') require('child_process').exec('start "" ' + url);
});
// se a porta estiver ocupada, o executavel tenta a proxima
let tries = 0;
server.on('error', e => {
  if (e.code === 'EADDRINUSE' && process.pkg && tries++ < 10) return server.listen(++PORT);
  throw e;
});
wss.on('error', () => {}); // o erro ja e tratado em server.on('error')
server.listen(PORT);

