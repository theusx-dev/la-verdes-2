import * as THREE from '/three.js';

const $ = id => document.getElementById(id);
const SKINS = {
  poeira: ['Poeira', 0, 0xc9b08a, 0x8d7453], oceano: ['Oceano', 60, 0x4fc3ff, 0x1565c0], floresta: ['Floresta', 120, 0x8bd65a, 0x2e6b30],
  lava: ['Lava', 250, 0xffb300, 0xd32f2f], neon: ['Neon', 400, 0xff3df0, 0x00f0ff], galaxia: ['Galáxia', 700, 0xb388ff, 0x1a1060],
  ouro: ['Ouro', 1200, 0xfff1a8, 0xd4a017], xverde: ['xVerde', 2000, 0x4dff91, 0x003d1f]
};
const EMOTES = ['👋', '😂', '😎', '😡', '🌪️', 'GG'];
let me = null, myId = 0, playing = false, state = null, inviteFrom = '';

/* ---------- conexão ---------- */
let ws;
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => { const t = token(); if (t) tx({ t: 'resume', token: t }); };
  ws.onmessage = e => { const m = JSON.parse(e.data); on[m.t]?.(m); };
  ws.onclose = () => { stopGame(); show('auth'); toast('Conexão perdida, reconectando…'); setTimeout(connect, 2000); };
}
const tx = m => ws.readyState === 1 && ws.send(JSON.stringify(m));
const token = () => { try { return localStorage.getItem('xv_token'); } catch { return null; } };
const setToken = t => { try { t ? localStorage.setItem('xv_token', t) : localStorage.removeItem('xv_token'); } catch {} };

/* ---------- interface ---------- */
function el(tag, text, onclick, cls) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  if (onclick) e.onclick = onclick;
  if (cls) e.className = cls;
  return e;
}
function show(id) {
  for (const s of ['auth', 'menu', 'queue', 'result']) $(s).hidden = s !== id;
  $('hud').hidden = id !== 'hud';
}
let toastTimer;
function toast(msg) {
  $('toast').textContent = msg; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 2800);
}

const on = {
  token: m => setToken(m.token),
  logout: () => setToken(null),
  toast: m => toast(m.msg),
  me: m => {
    me = m.me;
    if (!$('auth').hidden) show('menu');
    renderMenu(m);
  },
  queue: () => show('queue'),
  left: () => { stopGame(); show('menu'); },
  joined: m => startGame(m),
  s: m => playing && onState(m),
  over: m => {
    stopGame(); show('result');
    m.won ? sfx.win() : sfx.lose();
    $('resultTitle').textContent = !m.winner ? 'Empate' : m.won ? 'Você venceu! 🏆' : 'Você perdeu';
    $('resultText').textContent = m.winner ? `Vencedor: ${m.winner}` + (m.mode === 'ranked' ? ` · ${m.won ? '+' : '−'}${m.delta} pontos` : '') : '';
  },
  invite: m => { inviteFrom = m.from; $('invite').querySelector('span').textContent = `${m.from} te chamou para um duelo`; $('invite').hidden = false; }
};

const NEXT = [[1050, 0], [1200, 1050], [1400, 1200]];
const league = elo => elo >= 1400 ? 'Furacão' : elo >= 1200 ? 'Ciclone' : elo >= 1050 ? 'Ventania' : 'Brisa';
function renderMenu({ friends, requests, top }) {
  const step = NEXT.find(([to]) => me.elo < to);
  $('bar').style.width = step ? Math.max(4, (me.elo - step[1]) / (step[0] - step[1]) * 100) + '%' : '100%';
  $('next').textContent = step ? `Faltam ${step[0] - me.elo} pontos para ${league(step[0])}` : 'Liga máxima';
  $('stats').textContent = `${me.name} · 🪙 ${me.coins} · ${league(me.elo)} ${me.elo} · ${me.wins}V ${me.losses}D`;
  $('mission').textContent = me.daily.done ? '✅ Missão diária completa' : `🎯 Missão diária: absorva 100 objetos (${me.daily.eaten}/100) e ganhe 50 moedas`;
  $('requests').replaceChildren(...requests.map(r => {
    const li = el('li');
    li.append(el('span', `${r.name} quer ser seu amigo`), el('button', 'Aceitar', () => tx({ t: 'answer', name: r.name, ok: true })), el('button', 'Recusar', () => tx({ t: 'answer', name: r.name }), 'alt'));
    return li;
  }));
  $('friendList').replaceChildren(...friends.map(f => {
    const li = el('li');
    li.append(el('span', `${f.online ? '🟢' : '⚪'} ${f.name} · ${f.elo}${f.playing ? ' · jogando' : ''}`));
    if (f.online && !f.playing) li.append(el('button', 'Duelar', () => tx({ t: 'invite', name: f.name })));
    li.append(el('button', '✕', () => confirm(`Remover ${f.name}?`) && tx({ t: 'removeFriend', name: f.name }), 'alt'));
    return li;
  }));
  if (!friends.length) $('friendList').append(el('li', 'Nenhum amigo ainda. Adicione pelo nome.'));
  $('skins').replaceChildren(...Object.entries(SKINS).map(([id, [label, price, a, b]]) => {
    const btn = el('button', null, () => tx({ t: 'skin', id }), me.skin === id ? 'on' : '');
    const sw = el('i');
    sw.style.background = `linear-gradient(90deg,#${a.toString(16).padStart(6, '0')},#${b.toString(16).padStart(6, '0')})`;
    btn.append(sw, el('div', label), el('small', me.skin === id ? 'Equipada' : me.skins.includes(id) ? 'Equipar' : `🪙 ${price}`));
    return btn;
  }));
  $('top').replaceChildren(...top.map(p => el('li', `${p.name} · ${p.elo} · ${league(p.elo)}`)));
}

$('authForm').onsubmit = e => { e.preventDefault(); tx({ t: e.submitter?.value || 'login', name: $('name').value, pass: $('pass').value }); };
$('addForm').onsubmit = e => { e.preventDefault(); tx({ t: 'addFriend', name: $('friendName').value }); $('friendName').value = ''; };
$('casual').onclick = () => tx({ t: 'casual' });
$('ranked').onclick = () => tx({ t: 'ranked' });
$('cancel').onclick = $('exit').onclick = () => tx({ t: 'leave' });
$('back').onclick = () => show('menu');
$('yes').onclick = () => { $('invite').hidden = true; tx({ t: 'accept', from: inviteFrom }); };
$('no').onclick = () => { $('invite').hidden = true; };
document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.tab').forEach(t => t.hidden = t.id !== b.dataset.tab);
});
EMOTES.forEach(e => $('emotes').append(el('button', e, () => tx({ t: 'emote', e }))));

/* ---------- cena 3D ---------- */
const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true, powerPreference: 'high-performance' });
const mobile = matchMedia('(pointer:coarse)').matches;
renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : 2));
renderer.shadowMap.enabled = !mobile;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;

function paint(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const scene = new THREE.Scene();
scene.background = paint(4, 256, (c, w, h) => {
  const gr = c.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#1d3146'); gr.addColorStop(0.55, '#5d8291'); gr.addColorStop(1, '#b4cdbf');
  c.fillStyle = gr; c.fillRect(0, 0, w, h);
});
scene.fog = new THREE.Fog(0x8aa89f, 90, 250);
const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 600);
scene.add(new THREE.HemisphereLight(0xdff2ff, 0x35502f, 1.6));
const sun = new THREE.DirectionalLight(0xffe9bd, 2.2);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 250 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);

const grass = paint(512, 512, (c, w) => {
  c.fillStyle = '#4c8a48'; c.fillRect(0, 0, w, w);
  for (let i = 0; i < 2600; i++) {
    c.fillStyle = ['#437f41', '#579450', '#4f8c46', '#3d763c', '#679c52'][i % 5];
    const s = 2 + Math.random() * (i < 80 ? 40 : 7);
    c.globalAlpha = i < 80 ? 0.2 : 0.45;
    c.beginPath(); c.arc(Math.random() * w, Math.random() * w, s, 0, 7); c.fill();
  }
});
grass.wrapS = grass.wrapT = THREE.RepeatWrapping; grass.repeat.set(10, 10); grass.anisotropy = 4;
const ground = new THREE.Mesh(new THREE.CircleGeometry(220, 72), new THREE.MeshLambertMaterial({ map: grass }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

const zoneTex = paint(4, 64, (c, w, h) => {
  const gr = c.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, 'rgba(77,255,145,0)'); gr.addColorStop(1, 'rgba(77,255,145,.9)');
  c.fillStyle = gr; c.fillRect(0, 0, w, h);
});
const zone = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 10, 128, 1, true), new THREE.MeshBasicMaterial({ map: zoneTex, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
zone.position.y = 5; zone.scale.set(100, 1, 100); scene.add(zone);

function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

const mats = new Map();
const mat = c => mats.get(c) || mats.set(c, new THREE.MeshLambertMaterial({ color: c, flatShading: true })).get(c);
function part(geometry, color, x, y, z) {
  const m = new THREE.Mesh(geometry, mat(color));
  m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
  return m;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const geo = {
  bush: new THREE.IcosahedronGeometry(0.7), trunk: new THREE.CylinderGeometry(0.22, 0.34, 1.6, 6), leaf: new THREE.ConeGeometry(1.35, 2.2, 8), leaf2: new THREE.ConeGeometry(1, 1.8, 8),
  car: box(2.6, 0.7, 1.4), cab: box(1.3, 0.65, 1.3), glass: box(1.34, 0.35, 1.34), wheel: new THREE.CylinderGeometry(0.36, 0.36, 1.55, 10).rotateX(Math.PI / 2),
  house: box(3.2, 2.6, 3.2), roof: new THREE.ConeGeometry(2.75, 1.8, 4), door: box(0.1, 1.3, 0.8), window: box(0.1, 0.7, 0.7), chimney: box(0.45, 1.3, 0.45),
  power: new THREE.OctahedronGeometry(1), halo: new THREE.TorusGeometry(1.5, 0.08, 6, 32).rotateX(Math.PI / 2),
  chunk: new THREE.TetrahedronGeometry(0.14)
};
function makeItemMesh(it) {
  const g = new THREE.Group();
  if (it.type === 0) { const b = part(geo.bush, 0x2f9e44, -0.4, 0.45, 0.2); b.scale.setScalar(0.7); g.add(part(geo.bush, 0x37a84c, 0.1, 0.55, 0), b); }
  if (it.type === 1) g.add(part(geo.trunk, 0x6b4a2b, 0, 0.8, 0), part(geo.leaf, 0x1f6f3a, 0, 2.3, 0), part(geo.leaf2, 0x2b8a49, 0, 3.4, 0));
  if (it.type === 2) g.add(part(geo.car, [0xe03131, 0x1c7ed6, 0xf59f00][it.id % 3], 0, 0.75, 0), part(geo.cab, 0xe9ecef, -0.2, 1.4, 0), part(geo.glass, 0x1b3a52, -0.2, 1.45, 0),
    part(geo.wheel, 0x17191c, 0.85, 0.36, 0), part(geo.wheel, 0x17191c, -0.85, 0.36, 0));
  if (it.type === 3) {
    const roof = part(geo.roof, [0xa5422a, 0x46566b, 0x7a3b2e][it.id % 3], 0, 3.5, 0); roof.rotation.y = Math.PI / 4;
    g.add(part(geo.house, [0xf1e3c6, 0xdfe7ea, 0xf3c9a0][it.id % 3], 0, 1.3, 0), roof, part(geo.door, 0x5b3a22, 1.61, 0.65, 0),
      part(geo.window, 0x2b5672, 1.61, 1.6, 1.05), part(geo.window, 0x2b5672, 1.61, 1.6, -1.05), part(geo.chimney, 0x8a4b3a, -0.9, 3.5, 0.8));
  }
  if (it.type >= 4) {
    const c = [0xffd43b, 0x74c0fc, 0xda77f2][it.type - 4];
    g.add(part(geo.power, c, 0, 1.6, 0), part(geo.halo, c, 0, 0.2, 0));
  }
  g.position.set(it.x, 0, it.z);
  g.rotation.y = it.id;
  g.userData.type = it.type;
  return g;
}

/* ---------- tornado ---------- */
const streaks = paint(256, 256, (c, w) => {
  c.fillStyle = 'rgba(255,255,255,.38)'; c.fillRect(0, 0, w, w);
  c.lineCap = 'round';
  for (let i = 0; i < 170; i++) {
    const x = Math.random() * w, y = Math.random() * w, len = 30 + Math.random() * 110;
    c.strokeStyle = `rgba(255,255,255,${0.15 + Math.random() * 0.75})`; c.lineWidth = 1 + Math.random() * 6;
    for (const o of [-w, 0]) { c.beginPath(); c.moveTo(x + o, y); c.lineTo(x + o + len, y - len * 0.22); c.stroke(); }
  }
});
streaks.wrapS = streaks.wrapT = THREE.RepeatWrapping;
const dot = paint(64, 64, c => {
  const gr = c.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = gr; c.fillRect(0, 0, 64, 64);
});
const funnel = scale => new THREE.LatheGeometry(Array.from({ length: 16 }, (_, i) => {
  const t = i / 15;
  return new THREE.Vector2((0.18 + t * 0.25 + t ** 3 * 1.05) * scale, 0.05 + t * 3.6);
}), 32);

function makeTornado(skin) {
  const [, , a, b] = SKINS[skin] || SKINS.poeira;
  const g = new THREE.Group(), layers = [], debris = [], light = new THREE.Color(a), dark = new THREE.Color(b);
  [[0.65, dark, 1], [1, dark.clone().lerp(light, 0.35), 0.95], [1.3, light, 0.6]].forEach(([s, color, opacity], i) => {
    const tex = streaks.clone(); tex.repeat.set(2 + i, 1.5);
    const m = new THREE.Mesh(funnel(s), new THREE.MeshBasicMaterial({ color, map: tex, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false }));
    m.renderOrder = i + 1; g.add(m); layers.push(m);
  });
  for (let i = 0; i < 26; i++) {
    const m = new THREE.Mesh(geo.chunk, mat(i % 3 ? 0x6b5a43 : a));
    Object.assign(m.userData, { h: Math.random() * 3.4, a: Math.random() * 7, v: 3 + Math.random() * 5, o: Math.random() * 0.5 });
    g.add(m); debris.push(m);
  }
  const dust = [];
  for (let i = 0; i < 9; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: 0xcbbd9a, transparent: true, opacity: 0.4, depthWrite: false }));
    g.add(s); dust.push(s);
  }
  const shield = new THREE.Mesh(new THREE.IcosahedronGeometry(2.1, 2), new THREE.MeshBasicMaterial({ color: 0x74c0fc, wireframe: true, transparent: true, opacity: 0.2 }));
  shield.position.y = 1.8; g.add(shield);
  g.userData = { layers, debris, dust, shield, label: el('div'), r: 1.5 };
  $('labels').append(g.userData.label);
  return g;
}
function animateTornado(t, dt, now) {
  const u = t.userData, boost = u.pulling ? 2.2 : 1;
  u.layers.forEach((m, i) => {
    m.material.map.offset.x -= dt * (1.5 - i * 0.3) * boost;
    m.material.map.offset.y -= dt * 0.35;
    m.rotation.y += dt * (5 - i) * boost;
    m.position.x = Math.sin(now * 2.4 + i) * 0.07; m.position.z = Math.cos(now * 1.9 + i) * 0.07;
  });
  for (const m of u.debris) {
    const d = m.userData; d.a += dt * d.v * boost;
    const k = d.h / 3.6, rad = 0.45 + k ** 3 * 1.4 + d.o;
    m.position.set(Math.cos(d.a) * rad, d.h, Math.sin(d.a) * rad); m.rotation.x += dt * 9; m.rotation.z += dt * 7;
  }
  u.dust.forEach((s, i) => {
    const ang = now * 3 + i * 0.7, life = (now * 0.8 + i / 9) % 1;
    s.position.set(Math.cos(ang) * (0.5 + life * 1.4), 0.2 + life * 0.7, Math.sin(ang) * (0.5 + life * 1.4));
    s.scale.setScalar(0.6 + life * 1.3); s.material.opacity = 0.55 * (1 - life);
  });
  u.shield.rotation.y += dt;
}

const items = new Map(), tornados = new Map(), flying = [];
function addItem(it) { const m = makeItemMesh(it); items.set(it.id, m); scene.add(m); }
function clearWorld() {
  for (const m of items.values()) scene.remove(m);
  for (const f of flying) scene.remove(f.m);
  for (const id of [...tornados.keys()]) removeTornado(id);
  items.clear(); flying.length = 0;
}
function removeTornado(id) {
  const t = tornados.get(id), u = t.userData;
  scene.remove(t); u.label.remove();
  for (const m of u.layers) { m.geometry.dispose(); m.material.map.dispose(); m.material.dispose(); }
  for (const s of u.dust) s.material.dispose();
  u.shield.geometry.dispose(); u.shield.material.dispose();
  tornados.delete(id);
}

/* ---------- som (gerado no navegador) ---------- */
let audio, master, wind, muted = false;
try { muted = localStorage.getItem('xv_mute') === '1'; } catch {}
function initAudio() {
  if (audio) return audio.resume();
  audio = new AudioContext(); master = audio.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(audio.destination);
  const buf = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate), data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = audio.createBufferSource(); src.buffer = buf; src.loop = true;
  const filter = audio.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 420;
  wind = audio.createGain(); wind.gain.value = 0;
  src.connect(filter).connect(wind).connect(master); src.start();
}
function beep(freq, to, time, type = 'sine', vol = 0.2, delay = 0) {
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + delay;
  o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(to, t + time);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + time);
  o.connect(g).connect(master); o.start(t); o.stop(t + time);
}
const sfx = {
  eat: () => beep(260 + Math.random() * 200, 720, 0.09, 'triangle', 0.15),
  power: () => [440, 660, 880].forEach((f, i) => beep(f, f * 1.05, 0.14, 'square', 0.08, i * 0.07)),
  dash: () => beep(180, 900, 0.25, 'sawtooth', 0.09),
  pull: () => beep(600, 90, 0.7, 'sawtooth', 0.1),
  kill: () => beep(220, 45, 0.5, 'square', 0.2),
  count: () => beep(520, 520, 0.12, 'sine', 0.2),
  go: () => beep(1040, 1040, 0.3, 'sine', 0.2),
  win: () => [523, 659, 784, 1046].forEach((f, i) => beep(f, f, 0.22, 'triangle', 0.2, i * 0.12)),
  lose: () => [392, 330, 262].forEach((f, i) => beep(f, f * 0.95, 0.28, 'triangle', 0.2, i * 0.16))
};
addEventListener('pointerdown', initAudio);
const soundLabel = () => $('sound').textContent = muted ? '🔇' : '🔊';
$('sound').onclick = () => {
  muted = !muted; if (master) master.gain.value = muted ? 0 : 0.5;
  try { localStorage.setItem('xv_mute', muted ? '1' : '0'); } catch {}
  soundLabel();
};
soundLabel();
$('helpBtn').onclick = () => $('help').hidden = false;
$('helpClose').onclick = () => $('help').hidden = true;

/* ---------- minimapa ---------- */
const radar = $('radar').getContext('2d');
function drawRadar() {
  const s = 150, k = (s / 2 - 4) / zone.userData.size, at = v => s / 2 + v * k;
  radar.clearRect(0, 0, s, s);
  radar.fillStyle = 'rgba(5,20,12,.75)'; radar.beginPath(); radar.arc(s / 2, s / 2, s / 2 - 1, 0, 7); radar.fill();
  radar.strokeStyle = '#4dff91'; radar.lineWidth = 2; radar.beginPath(); radar.arc(s / 2, s / 2, state.zone * k, 0, 7); radar.stroke();
  for (const m of items.values()) {
    if (m.userData.type < 3) continue;
    radar.fillStyle = m.userData.type === 3 ? '#8a9a90' : '#ffd43b';
    radar.fillRect(at(m.position.x) - 1, at(m.position.z) - 1, 3, 3);
  }
  for (const p of state.players) {
    if (!p.a) continue;
    radar.fillStyle = p.id === myId ? '#fff' : '#ff5a5a';
    radar.beginPath(); radar.arc(at(p.x), at(p.z), Math.max(3, p.r * k), 0, 7); radar.fill();
  }
}

function startGame(m) {
  clearWorld();
  myId = m.id; playing = true; state = null;
  m.items.forEach(addItem);
  zone.scale.set(m.size, 1, m.size); zone.userData.size = m.size;
  $('feed').replaceChildren(); $('big').textContent = ''; $('invite').hidden = true; $('help').hidden = true;
  document.body.classList.add('ingame');
  initAudio();
  show('hud');
}
function stopGame() {
  playing = false; clearWorld(); keys.clear(); stick.x = stick.z = 0; $('big').textContent = '';
  document.body.classList.remove('ingame');
  if (wind) wind.gain.value = 0;
}

function onState(m) {
  const before = state?.players.find(p => p.id === myId), beforeWait = state?.wait;
  state = m;
  for (const ev of m.events) {
    if (ev.e === 'new') addItem(ev.item);
    if (ev.e === 'eat') {
      const mesh = items.get(ev.item);
      if (mesh) {
        items.delete(ev.item); flying.push({ m: mesh, by: ev.by, t: 0 });
        if (ev.by === myId) mesh.userData.type >= 4 ? sfx.power() : sfx.eat();
      }
    }
    if (ev.e === 'kill') {
      const line = el('div', `🌪️ ${ev.a} engoliu ${ev.b}`);
      $('feed').append(line); setTimeout(() => line.remove(), 4000);
      sfx.kill();
    }
  }
  const seen = new Set();
  for (const p of m.players) {
    seen.add(p.id);
    let t = tornados.get(p.id);
    if (!t) { t = makeTornado(p.skin); t.position.set(p.x, 0, p.z); t.scale.setScalar(p.r); scene.add(t); tornados.set(p.id, t); }
    Object.assign(t.userData, { x: p.x, z: p.z, r: p.r, pulling: p.pu });
    t.visible = p.a;
    t.userData.shield.visible = p.sh;
    t.userData.label.textContent = (p.em ? p.em + '\n' : '') + (p.id === myId ? '▼ você' : p.n);
    t.userData.label.className = p.id === myId ? 'mine' : '';
  }
  for (const id of [...tornados.keys()]) if (!seen.has(id)) removeTornado(id);
  const mine = m.players.find(p => p.id === myId);
  if (!mine) return;
  if (m.wait && m.wait !== beforeWait) sfx.count();
  if (!m.wait && beforeWait) sfx.go();
  if (before && mine.dash > before.dash) sfx.dash();
  if (before && mine.pull > before.pull) sfx.pull();
  if (wind) wind.gain.value = mine.a ? Math.min(0.9, 0.25 + mine.r * 0.05) : 0.05;
  $('info').textContent = `🌪️ ${mine.r.toFixed(1)}   ·   ${m.time == null ? `💀 ${mine.k}` : `⏱ ${Math.floor(m.time / 60)}:${String(m.time % 60).padStart(2, '0')}`}`;
  $('big').textContent = m.wait ? m.wait : !mine.a ? 'Você foi engolido!' : '';
  $('board').replaceChildren(el('b', 'PLACAR'), ...[...m.players].sort((a, b) => b.r - a.r).slice(0, 5).map((p, i) => el('div', `${i + 1}. ${p.n}  ${p.r.toFixed(1)}`, null, p.id === myId ? 'mine' : '')));
  for (const [s, name] of [['dash', 'Arrancada'], ['pull', 'Vórtice']]) {
    $(s).disabled = mine[s] > 0;
    $(s).firstChild.textContent = mine[s] > 0 ? `${mine[s]}s` : name;
  }
  drawRadar();
}

/* ---------- controles ---------- */
const keys = new Set(), stick = { x: 0, z: 0, id: null };
addEventListener('keydown', e => {
  if (!playing) return;
  keys.add(e.code);
  if (e.code === 'Space') { e.preventDefault(); tx({ t: 'skill', s: 'dash' }); }
  if (e.code === 'KeyE') tx({ t: 'skill', s: 'pull' });
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
$('dash').onpointerdown = () => tx({ t: 'skill', s: 'dash' });
$('pull').onpointerdown = () => tx({ t: 'skill', s: 'pull' });
const knob = $('stick').firstElementChild;
function moveStick(e) {
  if (e.pointerId !== stick.id) return;
  const r = $('stick').getBoundingClientRect();
  let x = (e.clientX - r.left - 55) / 45, z = (e.clientY - r.top - 55) / 45;
  const l = Math.hypot(x, z); if (l > 1) { x /= l; z /= l; }
  stick.x = x; stick.z = z; knob.style.transform = `translate(${x * 35}px,${z * 35}px)`;
}
$('stick').onpointerdown = e => { stick.id = e.pointerId; $('stick').setPointerCapture(e.pointerId); moveStick(e); };
$('stick').onpointermove = moveStick;
$('stick').onpointerup = $('stick').onpointercancel = () => { stick.id = null; stick.x = stick.z = 0; knob.style.transform = ''; };
setInterval(() => {
  if (!playing) return;
  const k = (...c) => c.some(x => keys.has(x)) ? 1 : 0;
  tx({ t: 'input', x: stick.x + k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft'), z: stick.z + k('KeyS', 'ArrowDown') - k('KeyW', 'ArrowUp') });
}, 50);

/* ---------- animação ---------- */
const clock = new THREE.Clock(), v = new THREE.Vector3(), look = new THREE.Vector3();
const showcase = makeTornado('xverde');
showcase.scale.setScalar(4.2); showcase.userData.shield.visible = false; showcase.userData.label.remove();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05), now = clock.elapsedTime, ease = Math.min(1, dt * 12);
  for (const t of tornados.values()) {
    const u = t.userData;
    t.position.x += (u.x - t.position.x) * ease; t.position.z += (u.z - t.position.z) * ease;
    const s = t.scale.x + (u.r - t.scale.x) * ease; t.scale.setScalar(s);
    animateTornado(t, dt, now);
    v.set(t.position.x, s * 4.1, t.position.z).project(camera);
    u.label.style.left = (v.x + 1) / 2 * innerWidth + 'px';
    u.label.style.top = (1 - v.y) / 2 * innerHeight + 'px';
    u.label.hidden = !t.visible || v.z > 1;
  }
  for (const m of items.values()) if (m.userData.type >= 4) { m.rotation.y += dt * 2; m.position.y = Math.sin(now * 3) * 0.25; }
  for (let i = flying.length - 1; i >= 0; i--) {
    const f = flying[i], t = tornados.get(f.by);
    f.t += dt * 2.2;
    if (!t || f.t >= 1) { scene.remove(f.m); flying.splice(i, 1); continue; }
    const swirl = now * 14 + i, rad = (1 - f.t) * t.scale.x;
    f.m.position.lerp(v.set(t.position.x + Math.cos(swirl) * rad, t.scale.x * 2.6 * f.t, t.position.z + Math.sin(swirl) * rad), f.t);
    f.m.rotation.y += dt * 12; f.m.rotation.x += dt * 8; f.m.scale.setScalar(1 - f.t);
  }
  if (state) zone.scale.x = zone.scale.z = state.zone;
  zone.visible = playing;
  const mine = playing && tornados.get(myId);
  if (mine) {
    const d = 15 + mine.scale.x * 3.6;
    camera.position.lerp(v.set(mine.position.x, d, mine.position.z + d * 1.05), Math.min(1, dt * 4));
    look.lerp(v.set(mine.position.x, mine.scale.x * 1.2, mine.position.z), Math.min(1, dt * 6));
  } else {
    camera.position.set(Math.sin(now * 0.05) * 26, 13, Math.cos(now * 0.05) * 26); look.set(0, 6, 0);
  }
  sun.target.position.copy(look); sun.position.set(look.x + 40, 70, look.z + 25);
  // tornado de vitrine atras do menu
  if (!playing) {
    if (!showcase.parent) scene.add(showcase);
    animateTornado(showcase, dt, now);
    const skin = me?.skin || 'xverde';
    if (showcase.userData.skin !== skin) {
      const [, , a, b] = SKINS[skin];
      showcase.userData.layers[0].material.color.set(b); showcase.userData.layers[1].material.color.set(b).lerp(new THREE.Color(a), 0.55); showcase.userData.layers[2].material.color.set(a);
      showcase.userData.skin = skin;
    }
  } else if (showcase.parent) scene.remove(showcase);
  camera.lookAt(look);
  renderer.render(scene, camera);
});

connect();
