import * as THREE from '/three.js';

const $ = id => document.getElementById(id);
const SKINS = {
  poeira: ['Poeira', 0, 0xc9b08a, 0x8d7453], oceano: ['Oceano', 60, 0x4fc3ff, 0x1565c0], floresta: ['Floresta', 120, 0x8bd65a, 0x2e6b30],
  lava: ['Lava', 250, 0xffb300, 0xd32f2f], neon: ['Neon', 400, 0xff3df0, 0x00f0ff], galaxia: ['Galáxia', 700, 0xb388ff, 0x1a1060],
  ouro: ['Ouro', 1200, 0xfff1a8, 0xd4a017], xverde: ['xVerde', 2000, 0x4dff91, 0x003d1f],
  menta: ['Menta', null, 0xc3fae8, 0x20c997], rosa: ['Rosa', null, 0xffc9de, 0xd6336c], carvao: ['Carvão', null, 0x868e96, 0x17191c],
  gelo: ['Gelo', null, 0xffffff, 0x66d9e8], toxico: ['Tóxico', null, 0xd8ff3d, 0x5f3dc4], brasa: ['Brasa', null, 0xffd43b, 0x7a0c0c],
  tempestade: ['Tempestade', null, 0xdbe4ff, 0x25306b], arcoiris: ['Arco-íris', null, 0xff6b6b, 0x4c6ef5], campeao: ['Campeão', null, 0xffffff, 0xffb000]
};
const EMOTES = ['👋', '😂', '😎', '😡', '🌪️', 'GG'];
let gameMode = '', watching = 0, lag = 0.05, me = null, party = [], myTeam = 0, mapName = 'campo', myId = 0, playing = false, state = null, inviteFrom = '';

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
  queue: m => { $('queueText').textContent = m.text; show('queue'); },
  box: m => {
    $('boxResult').textContent = `${m.rarity}: ${SKINS[m.skin][0]}${m.dup ? ' (repetida: +50 moedas)' : ' desbloqueada!'}`;
    $('boxResult').className = 'r' + ['Comum', 'Rara', 'Épica', 'Lendária'].indexOf(m.rarity);
    sfx.win();
  },
  left: () => { stopGame(); show('menu'); },
  joined: m => startGame(m),
  s: m => playing && onState(m),
  over: m => {
    stopGame(); show('result');
    showPodium(m.podium || []);
    m.won ? sfx.win() : sfx.lose();
    $('resultTitle').textContent = !m.winner ? 'Empate' : m.won ? 'Você venceu! 🏆' : 'Você perdeu';
    $('resultText').textContent = m.winner ? `Vencedor: ${m.winner}` + (m.mode === 'ranked' ? ` · ${m.won ? '+' : '−'}${m.delta} pontos` : '') : '';
  },
  pong: m => { lag = Math.min(0.3, (performance.now() - m.c) / 2000); },
  invite: m => { inviteFrom = m.from; $('invite').querySelector('span').textContent = m.kind === 'party' ? `${m.from} te chamou para o grupo` : `${m.from} te chamou para um duelo`; $('invite').hidden = false; }
};

const NEXT = [[1050, 0], [1200, 1050], [1400, 1200]];
const league = elo => elo >= 1400 ? 'Furacão' : elo >= 1200 ? 'Ciclone' : elo >= 1050 ? 'Ventania' : 'Brisa';
function renderMenu({ friends, requests, top, party: group, boxInfo, pass, clan, clans, myClan, members }) {
  $('clanForm').hidden = !!clan; $('clanMine').hidden = !clan;
  $('clanTitle').textContent = clan ? `[${clan}] · ${myClan.pts} pontos na semana · ${myClan.members}/20` : '';
  $('members').replaceChildren(...members.map(x => el('li', `${x.name} · ${x.pts} pts`)));
  $('clanRank').replaceChildren(...clans.map(c => el('li', `[${c.name}] ${c.pts} pts · ${c.members} membro(s)`)));
  party = group;
  const step = NEXT.find(([to]) => me.elo < to);
  $('bar').style.width = step ? Math.max(4, (me.elo - step[1]) / (step[0] - step[1]) * 100) + '%' : '100%';
  $('next').textContent = step ? `Faltam ${step[0] - me.elo} pontos para ${league(step[0])}` : 'Liga máxima';
  $('stats').textContent = `${me.name} · 🪙 ${me.coins} · ${league(me.elo)} ${me.elo} · ${me.wins}V ${me.losses}D`;
  $('mission').replaceChildren(...me.missions.map(x => el('div', x.n >= x.goal ? `✅ ${x.text}` : `🎯 ${x.text} (${x.n}/${x.goal}) · 🪙 ${x.coins}`)));
  $('party').hidden = !party.length;
  $('party').replaceChildren(el('span', `👥 Grupo: ${party.join(', ')}`), el('button', 'Sair', () => tx({ t: 'leaveParty' }), 'alt'));
  $('requests').replaceChildren(...requests.map(r => {
    const li = el('li');
    li.append(el('span', `${r.name} quer ser seu amigo`), el('button', 'Aceitar', () => tx({ t: 'answer', name: r.name, ok: true })), el('button', 'Recusar', () => tx({ t: 'answer', name: r.name }), 'alt'));
    return li;
  }));
  $('friendList').replaceChildren(...friends.map(f => {
    const li = el('li');
    li.append(el('span', `${f.online ? '🟢' : '⚪'} ${f.name} · ${f.elo}${f.playing ? ' · jogando' : ''}`));
    if (f.online && !f.playing) li.append(el('button', 'Duelar', () => tx({ t: 'invite', name: f.name })));
    if (f.online && !f.playing && !party.includes(f.name)) li.append(el('button', '+ Grupo', () => tx({ t: 'invite', name: f.name, kind: 'party' }), 'alt'));
    if (f.playing) li.append(el('button', '👁 Assistir', () => tx({ t: 'watch', name: f.name })));
    li.append(el('button', '✕', () => confirm(`Remover ${f.name}?`) && tx({ t: 'removeFriend', name: f.name }), 'alt'));
    return li;
  }));
  if (!friends.length) $('friendList').append(el('li', 'Nenhum amigo ainda. Adicione pelo nome.'));
  $('skins').replaceChildren(...Object.entries(SKINS).map(([id, [label, price, a, b]]) => {
    const btn = el('button', null, () => tx({ t: 'skin', id }), me.skin === id ? 'on' : '');
    const sw = el('i');
    sw.style.background = `linear-gradient(90deg,#${a.toString(16).padStart(6, '0')},#${b.toString(16).padStart(6, '0')})`;
    const fx = { brasa: '🔥 ', tempestade: '⚡ ', arcoiris: '🌈 ', campeao: '👑 ' }[id] || '';
    btn.append(sw, el('div', fx + label), el('small', me.skin === id ? 'Equipada' : me.skins.includes(id) ? 'Equipar' : price == null ? (id === 'campeao' ? '🔒 Passe' : '🔒 Caixa') : `🪙 ${price}`));
    return btn;
  }));
  $('boxCount').textContent = me.boxes ? `Você tem ${me.boxes} caixa(s) grátis` : `Cada caixa custa 🪙 ${boxInfo.price}`;
  $('open').textContent = me.boxes ? 'Abrir caixa grátis' : `Abrir caixa (🪙 ${boxInfo.price})`;
  $('odds').replaceChildren(...boxInfo.odds.map(([name, pct, ids]) => el('li', `${name} ${pct}%: ${ids.map(i => SKINS[i][0]).join(', ')}`)));
  $('passInfo').textContent = `Nível ${me.level} de ${pass.length} · ${me.level >= pass.length ? 'completo' : `${me.xp - me.level * 100}/100 XP`}`;
  $('passList').replaceChildren(...pass.map((r, i) => el('li', `${i < me.level ? '✅' : '🔒'} Nível ${i + 1}: ${r.skin ? '👑 Skin Campeão' : r.box ? '📦 Caixa' : `🪙 ${r.coins}`}`)));
  $('top').replaceChildren(...top.map(p => el('li', `${p.name} · ${p.elo} · ${league(p.elo)}`)));
}

$('authForm').onsubmit = e => { e.preventDefault(); tx({ t: e.submitter?.value || 'login', name: $('name').value, pass: $('pass').value }); };
$('addForm').onsubmit = e => { e.preventDefault(); tx({ t: 'addFriend', name: $('friendName').value }); $('friendName').value = ''; };
for (const id of ['casual', 'livre', 'ranked', 'br', 't2', 't3', 'inf', 'boss']) $(id).onclick = () => tx({ t: id });
$('open').onclick = () => tx({ t: 'openBox' });
$('cancel').onclick = $('exit').onclick = () => tx({ t: 'leave' });
$('back').onclick = () => { clearPodium(); show('menu'); };
$('playBots').onclick = () => tx({ t: 'bots', mode: $('botMode').value, level: $('botLevel').value });
$('createRoom').onclick = () => tx({ t: 'createRoom', mode: $('roomMode').value });
$('codeForm').onsubmit = e => { e.preventDefault(); tx({ t: 'joinRoom', code: $('code').value }); };
$('clanForm').onsubmit = e => { e.preventDefault(); tx({ t: 'joinClan', name: $('clanName').value }); };
$('clanLeave').onclick = () => confirm('Sair do clã?') && tx({ t: 'leaveClan' });
$('startRoom').onclick = () => tx({ t: 'startRoom' });
$('nextWatch').onclick = () => watching++;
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

// mancha que continua do outro lado, para o chao nao mostrar emenda
function blot(c, w, r) {
  const x = Math.random() * w, y = Math.random() * w;
  for (const dx of [-w, 0, w]) for (const dy of [-w, 0, w]) { c.beginPath(); c.arc(x + dx, y + dy, r, 0, 7); c.fill(); }
}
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
    blot(c, w, s);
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
// cores de cada mapa: chao (base e manchas), nevoa, folhas
const THEMES = {
  campo: ['🌳 Campo', '#4c8a48', ['#437f41', '#579450', '#3d763c'], 0x8aa89f, 0x1f6f3a, 0x37a84c],
  cidade: ['🏙️ Cidade', '#6c7076', ['#5d6167', '#777b81', '#54585e'], 0x9aa4ad, 0x2b7a46, 0x3c9157],
  deserto: ['🏜️ Deserto', '#d5ab65', ['#c99c55', '#e0ba78', '#bd9050'], 0xdcc08e, 0x3f8f4f, 0xa98a4b],
  neve: ['❄️ Neve', '#dce8ee', ['#cbdbe4', '#f4f9fb', '#bfd2dd'], 0xc4d6e0, 0x2f6b62, 0xe8f4f8],
  vulcao: ['🌋 Vulcão', '#3a2e2c', ['#2b2120', '#4a3a35', '#c2461c'], 0x6e3d30, 0x3b2a22, 0x5a4038]
};
const grounds = {};
function setTheme(name) {
  mapName = name;
  const [, base, spots, fog, sky] = THEMES[name];
  grounds[name] ||= paint(512, 512, (c, w) => {
    c.fillStyle = base; c.fillRect(0, 0, w, w);
    for (let i = 0; i < 2200; i++) {
      c.fillStyle = spots[name === 'vulcao' ? (i % 40 ? i % 2 : 2) : i % 3];
      c.globalAlpha = 0.45;
      blot(c, w, 2 + Math.random() * 7);
    }
  });
  const tex = grounds[name];
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(10, 10); tex.anisotropy = 4;
  ground.material.map = tex; ground.material.needsUpdate = true;
  scene.fog.color.set(fog);
}
function makeItemMesh(it) {
  const g = new THREE.Group();
  const [, , , , leaves, shrub] = THEMES[mapName];
  if (it.type === 0) { const b = part(geo.bush, shrub, -0.4, 0.45, 0.2); b.scale.setScalar(0.7); g.add(part(geo.bush, shrub, 0.1, 0.55, 0), b); }
  if (it.type === 1 && mapName === 'deserto') g.add(part(box(0.7, 3.4, 0.7), leaves, 0, 1.7, 0), part(box(1.8, 0.4, 0.4), leaves, 0, 1.8, 0), part(box(0.4, 1.1, 0.4), leaves, 0.75, 2.4, 0), part(box(0.4, 0.9, 0.4), leaves, -0.75, 2.3, 0));
  else if (it.type === 1 && mapName === 'vulcao') { const b = part(box(0.2, 1.4, 0.2), leaves, 0.4, 2.2, 0); b.rotation.z = -0.8; g.add(part(geo.trunk, leaves, 0, 0.8, 0), part(box(0.3, 1.8, 0.3), leaves, 0, 2.2, 0), b); }
  else if (it.type === 1) g.add(part(geo.trunk, 0x6b4a2b, 0, 0.8, 0), part(geo.leaf, leaves, 0, 2.3, 0), part(geo.leaf2, mapName === 'neve' ? 0xf4f9fb : leaves, 0, 3.4, 0));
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
  const fx = [];
  if (['brasa', 'tempestade', 'arcoiris', 'campeao'].includes(skin)) for (let i = 0; i < 22; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    g.add(s); fx.push(s);
  }
  g.userData = { layers, debris, dust, shield, fx, skin, label: el('div'), r: 1.5 };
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
  u.fx.forEach((s, i) => {
    const life = (now * 0.9 + i / u.fx.length) % 1, ang = i * 2.4 + now * 4, rad = 0.5 + life * 1.5;
    s.position.set(Math.cos(ang) * rad, life * 4, Math.sin(ang) * rad); s.material.opacity = 1 - life;
    if (u.skin === 'brasa') { s.material.color.setHSL(0.09 * (1 - life), 1, 0.5); s.scale.setScalar(1.1 - life * 0.7); }
    if (u.skin === 'tempestade') { s.material.color.set(0x9ec5ff); s.scale.setScalar(Math.random() < 0.12 ? 1.4 : 0.25); }
    if (u.skin === 'arcoiris') { s.material.color.setHSL((i / u.fx.length + now * 0.3) % 1, 1, 0.55); s.scale.setScalar(0.8); }
    if (u.skin === 'campeao') { s.material.color.set(0xffd43b); s.scale.setScalar(0.3 + 0.4 * Math.abs(Math.sin(now * 6 + i))); }
  });
}

const items = new Map(), tornados = new Map(), flying = [], effects = [];
// onda do tsunami: parede de agua com espuma
const wave = new THREE.Group();
{
  const water = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 1, 24, 1, false), new THREE.MeshLambertMaterial({ color: 0x1c7ed6, transparent: true, opacity: 0.8 }));
  water.rotation.x = Math.PI / 2; water.scale.set(0.8, 1, 1.5);
  const foam = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 1, 10), new THREE.MeshLambertMaterial({ color: 0xe7f5ff }));
  foam.rotation.x = Math.PI / 2; foam.position.set(2, 8.5, 0);
  wave.add(water, foam); wave.visible = false; scene.add(wave);
}
function setWave(w) {
  if (!w) { wave.visible = false; wave.userData.target = null; return; }
  if (!wave.visible) wave.userData.pos = w.pos;
  wave.visible = true; wave.userData.target = w;
  wave.rotation.y = -w.a;
  const width = zone.userData.size * 2.2;
  wave.children[0].scale.y = width; wave.children[1].scale.y = width;
}
let giant = null;
function addEffect(mesh, time, update) { scene.add(mesh); effects.push({ mesh, t: 0, time, update }); }
function removeEffect(i) { const { mesh } = effects[i]; scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); effects.splice(i, 1); }
const flat = (geometry, color, opacity) => new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false }));
function meteor(x, z, time) {
  const ring = flat(new THREE.RingGeometry(5, 6, 40).rotateX(-Math.PI / 2), 0xff3b30, 0.9);
  ring.position.set(x, 0.1, z);
  addEffect(ring, time, k => ring.material.opacity = 0.3 + Math.abs(Math.sin(k * time * 8)) * 0.7);
  const rock = flat(new THREE.IcosahedronGeometry(2), 0xff7a1a, 1);
  addEffect(rock, time, k => { rock.position.set(x + (1 - k) * 20, (1 - k) * 60, z); rock.rotation.x = k * 20; });
}
function zap(x, z) {
  const bolt = flat(new THREE.CylinderGeometry(0.2, 0.6, 40, 5), 0xfff3a0, 1);
  bolt.position.set(x, 20, z);
  addEffect(bolt, 0.4, k => bolt.material.opacity = 1 - k);
}
function setGiant(at) {
  if (at && !giant) {
    giant = makeTornado('carvao'); giant.userData.label.remove(); giant.userData.shield.visible = false;
    giant.scale.setScalar(7); giant.position.set(at.x, 0, at.z); scene.add(giant);
  }
  if (giant && !at) { scene.remove(giant); giant = null; }
  if (giant) giant.userData.target = at;
}
function addItem(it) { const m = makeItemMesh(it); items.set(it.id, m); scene.add(m); }
function clearWorld() {
  clearPodium();
  for (const m of items.values()) scene.remove(m);
  for (const f of flying) scene.remove(f.m);
  for (const id of [...tornados.keys()]) removeTornado(id);
  items.clear(); flying.length = 0;
  while (effects.length) removeEffect(0);
  setGiant(null); setWave(null);
}
function removeTornado(id) {
  const t = tornados.get(id), u = t.userData;
  scene.remove(t); u.label.remove();
  for (const m of u.layers) { m.geometry.dispose(); m.material.map.dispose(); m.material.dispose(); }
  for (const s of [...u.dust, ...u.fx]) s.material.dispose();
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
  if (state.wave) {
    const { a, pos } = state.wave, x = Math.cos(a) * pos, z = Math.sin(a) * pos, tx = -Math.sin(a) * 200, tz = Math.cos(a) * 200;
    radar.save(); radar.beginPath(); radar.arc(75, 75, 74, 0, 7); radar.clip();
    radar.strokeStyle = '#4dabf7'; radar.lineWidth = 4; radar.beginPath(); radar.moveTo(at(x - tx), at(z - tz)); radar.lineTo(at(x + tx), at(z + tz)); radar.stroke(); radar.restore();
  }
  if (state.giant) { radar.fillStyle = 'rgba(218,119,242,.85)'; radar.beginPath(); radar.arc(at(state.giant.x), at(state.giant.z), 9 * k, 0, 7); radar.fill(); }
  for (const p of state.players) {
    if (!p.a) {
      if (state.boss) { radar.fillStyle = '#4dff91'; radar.fillRect(at(p.x) - 4, at(p.z) - 1, 9, 3); radar.fillRect(at(p.x) - 1, at(p.z) - 4, 3, 9); } // colega caido
      continue;
    }
    radar.fillStyle = p.id === myId ? '#fff' : (p.team === myTeam ? '#4dabf7' : '#ff5a5a');
    radar.beginPath(); radar.arc(at(p.x), at(p.z), Math.max(3, p.r * k), 0, 7); radar.fill();
  }
}

function startGame(m) {
  clearPodium();
  clearWorld();
  document.body.classList.toggle('watching', !m.id);
  watching = 0;
  myId = m.id; myTeam = m.team; gameMode = m.mode; playing = true; state = null;
  setTheme(m.map);
  alertText(THEMES[m.map][0]);
  m.items.forEach(addItem);
  zone.scale.set(m.size, 1, m.size); zone.userData.size = m.size;
  $('feed').replaceChildren(); $('big').textContent = ''; $('invite').hidden = true; $('help').hidden = true;
  document.body.classList.add('ingame');
  initAudio();
  show('hud');
}
let alertTimer;
function alertText(msg) {
  $('alert').textContent = msg; $('alert').hidden = false;
  clearTimeout(alertTimer); alertTimer = setTimeout(() => $('alert').hidden = true, 2800);
}
function stopGame() {
  playing = false; mouse = null; sent = ''; clearWorld(); keys.clear(); stick.x = stick.z = 0; $('big').textContent = '';
  document.body.classList.remove('ingame', 'watching', 'dead');
  $('roomBox').hidden = $('bossBar').hidden = $('nextWatch').hidden = true;
  if (wind) wind.gain.value = 0;
}

function spectated() {
  const alive = state.players.filter(p => p.a && !p.clone && p.id !== myId);
  return alive[watching % (alive.length || 1)];
}

/* ---------- podio ---------- */
const podium = [];
function clearPodium() {
  for (const { t, base, id } of podium) { scene.remove(base); base.geometry.dispose(); base.material.dispose(); removeTornado(id); }
  podium.length = 0;
}
function showPodium(list) {
  clearPodium();
  list.forEach((p, i) => {
    const x = [0, -9, 9][i], h = [4, 2.5, 1.5][i], id = 'podio' + i;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(3, 3.4, h, 24), new THREE.MeshLambertMaterial({ color: [0xffd43b, 0xced4da, 0xc57b3f][i] }));
    base.position.set(x, h / 2, 0); scene.add(base);
    const t = makeTornado(p.skin);
    t.scale.setScalar(1.7); t.position.set(x, h, 0); t.userData.shield.visible = false;
    t.userData.label.textContent = `${['🥇', '🥈', '🥉'][i]} ${p.n}`;
    scene.add(t); tornados.set(id, t);
    podium.push({ t, base, id, x, h });
  });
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
    if (ev.e === 'alert') { alertText(ev.msg); sfx.kill(); }
    if (ev.e === 'mark') meteor(ev.x, ev.z, ev.t);
    if (ev.e === 'zap') { zap(ev.x, ev.z); sfx.power(); }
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
    Object.assign(t.userData, { x: p.x, z: p.z, vx: p.vx || 0, vz: p.vz || 0, r: p.r, pulling: p.pu, stun: p.st, alive: p.a });
    t.visible = p.a;
    t.userData.shield.visible = !!p.sh;
    const teamMode = (gameMode === 't2' || gameMode === 't3') && !m.boss;
    t.userData.air = p.air;
    t.userData.label.textContent = (p.em ? p.em + '\n' : '') + (p.dr ? `🔻 ${p.r.toFixed(1)}\n` : '') + (p.st ? '💫 ' : '') + (p.id === myId ? '▼ você' : (p.team === -1 ? '🦠 ' : teamMode ? (p.team === myTeam ? '🔵 ' : '🔴 ') : '') + p.n);
    t.userData.label.className = p.id === myId ? 'mine' : '';
  }
  for (const id of [...tornados.keys()]) if (!seen.has(id)) removeTornado(id);
  setGiant(m.giant);
  setWave(m.wave);
  $('bossBar').hidden = !m.boss;
  if (m.boss) $('bossBar').firstElementChild.style.width = m.boss.hp / m.boss.max * 100 + '%';
  $('roomBox').hidden = !m.code;
  if (m.code) {
    $('roomCode').textContent = m.code;
    $('roomInfo').textContent = `${m.players.length} na sala · dono: ${m.host}`;
    $('startRoom').hidden = m.host !== me.name;
  }
  const mine = m.players.find(p => p.id === myId);
  // espectador ou eliminado: segue outro jogador
  document.body.classList.toggle('dead', !!mine && !mine.a);
  $('nextWatch').hidden = !!mine?.a;
  if (!mine) {
    const seen = spectated();
    $('info').textContent = seen ? `👁 Assistindo ${seen.n}` : '👁 Assistindo';
    $('big').textContent = '';
    $('board').replaceChildren(el('b', 'PLACAR'), ...m.players.filter(p => !p.clone).sort((a, b) => b.r - a.r).slice(0, 5).map((p, i) => el('div', `${i + 1}. ${p.n}  ${p.r.toFixed(1)}`)));
    drawRadar();
    return;
  }
  const cd = m.cd, beforeCd = onState.cd;
  onState.cd = cd;
  if (m.wait && m.wait !== beforeWait) sfx.count();
  if (!m.wait && beforeWait) sfx.go();
  if (before && cd.dash > beforeCd.dash) sfx.dash();
  if (before && (cd.pull > beforeCd.pull || cd.jump > beforeCd.jump || cd.clone > beforeCd.clone)) sfx.pull();
  if (mine.dr && performance.now() - (onState.drainAt || 0) > 250) { onState.drainAt = performance.now(); beep(300, 110, 0.2, 'sawtooth', 0.12); }
  if (wind) wind.gain.value = mine.a ? Math.min(0.9, 0.25 + mine.r * 0.05) : 0.05;
  $('info').textContent = `🌪️ ${mine.r.toFixed(1)}${gameMode !== 'livre' && mine.r >= 18 ? ' MÁX' : ''}   ·   ${m.time == null ? `💀 ${mine.k}` : `⏱ ${Math.floor(m.time / 60)}:${String(m.time % 60).padStart(2, '0')}`}`;
  $('big').textContent = m.code ? '' : m.lobby ? 'Esperando jogadores…' : m.wait ? m.wait : !mine.a ? 'Você caiu!' : '';
  $('board').replaceChildren(el('b', 'PLACAR'), ...m.players.filter(p => !p.clone).sort((a, b) => b.r - a.r).slice(0, 5).map((p, i) => el('div', `${i + 1}. ${p.n}  ${p.r.toFixed(1)}`, null, p.id === myId ? 'mine' : '')));
  for (const [s, name] of SKILLS) {
    $(s).disabled = cd[s] > 0;
    $(s).firstChild.textContent = cd[s] > 0 ? `${cd[s]}s` : name;
  }
  drawRadar();
}

/* ---------- controles ---------- */
const SKILLS = [['dash', 'Arrancada', 'Space'], ['pull', 'Vórtice', 'KeyE'], ['zap', 'Raio', 'KeyQ'], ['clone', 'Clone', 'KeyR'], ['jump', 'Pulo', 'KeyF']];
const keys = new Set(), stick = { x: 0, z: 0, id: null };
addEventListener('keydown', e => {
  if (!playing) return;
  keys.add(e.code); sendInput();
  if (e.code === 'Space') e.preventDefault();
  const skill = SKILLS.find(k => k[2] === e.code);
  if (skill && !e.repeat) tx({ t: 'skill', s: skill[0] });
});
addEventListener('keyup', e => { keys.delete(e.code); sendInput(); });
addEventListener('blur', () => keys.clear());
for (const [s] of SKILLS) $(s).onpointerdown = () => tx({ t: 'skill', s });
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
function dropStick() { stick.id = null; stick.x = stick.z = 0; knob.style.transform = ''; }
$('stick').onpointerup = $('stick').onpointercancel = dropStick;
setInterval(() => playing && tx({ t: 'ping', c: performance.now() }), 1000);
let mouse = null, sent = '', sentAt = 0;
function direction() {
  const k = (...c) => c.some(x => keys.has(x)) ? 1 : 0;
  let x = stick.x + k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft'), z = stick.z + k('KeyS', 'ArrowDown') - k('KeyW', 'ArrowUp');
  const mine = tornados.get(myId);
  if (!x && !z && mouse && mine) { // segue o cursor
    aim.setFromCamera({ x: mouse.x / innerWidth * 2 - 1, y: 1 - mouse.y / innerHeight * 2 }, camera);
    if (aim.ray.intersectPlane(floor, hit)) {
      const dx = hit.x - mine.position.x, dz = hit.z - mine.position.z, d = Math.hypot(dx, dz);
      if (d > 0.8) { x = dx / d; z = dz / d; }
    }
  }
  const l = Math.hypot(x, z);
  return l > 1 ? { x: x / l, z: z / l } : { x, z };
}
// envia assim que muda (nao espera o proximo intervalo)
function sendInput() {
  if (!playing) return;
  const d = direction(), text = d.x.toFixed(2) + d.z.toFixed(2), now = performance.now();
  if (text === sent && now - sentAt < 100) return;
  sent = text; sentAt = now;
  tx({ t: 'input', x: d.x, z: d.z });
}
function predict(t, dt) {
  const u = t.userData;
  if (!u.alive || state?.wait) { t.position.x = u.x; t.position.z = u.z; u.pvx = u.pvz = 0; return; }
  const d = direction(), mine = state.players.find(p => p.id === myId);
  const speed = u.stun ? 0 : (30 - Math.min(u.r, 12)) * (mine?.turbo ? 1.6 : 1);
  const ease = Math.min(1, dt * 10), ahead = Math.min(0.2, lag);
  u.pvx = (u.pvx || 0) + (d.x * speed - (u.pvx || 0)) * ease;
  u.pvz = (u.pvz || 0) + (d.z * speed - (u.pvz || 0)) * ease;
  t.position.x += u.pvx * dt; t.position.z += u.pvz * dt;
  // empurroes e arrancadas vem do servidor
  if (Math.hypot(u.vx, u.vz) > speed * 1.3) { u.pvx = u.vx; u.pvz = u.vz; }
  const ex = u.x + u.vx * ahead - t.position.x, ez = u.z + u.vz * ahead - t.position.z;
  const fix = Math.hypot(ex, ez) > 14 ? 1 : Math.min(1, dt * 4);
  t.position.x += ex * fix; t.position.z += ez * fix;
}
const aim = new THREE.Raycaster(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
$('c').addEventListener('pointerdown', e => {
  if (!playing) return;
  if (e.pointerType === 'mouse') { if (e.button === 0) mouse = { x: e.clientX, y: e.clientY }; return; }
  if (stick.id != null) return;
  // o controle nasce onde o dedo tocar
  Object.assign($('stick').style, { left: e.clientX - 55 + 'px', top: e.clientY - 55 + 'px', bottom: 'auto' });
  stick.id = e.pointerId; $('c').setPointerCapture(e.pointerId); moveStick(e);
});
$('c').addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { if (mouse) mouse = { x: e.clientX, y: e.clientY }; } else moveStick(e); });
function release(e) {
  if (e.pointerType === 'mouse') mouse = null;
  else if (e.pointerId === stick.id) { dropStick(); $('stick').removeAttribute('style'); }
}
addEventListener('pointerup', release); addEventListener('pointercancel', release);
addEventListener('blur', () => mouse = null);
setInterval(sendInput, 33);

/* ---------- animação ---------- */
const clock = new THREE.Clock(), v = new THREE.Vector3(), look = new THREE.Vector3();
const showcase = makeTornado('xverde');
showcase.scale.setScalar(4.2); showcase.userData.shield.visible = false; showcase.userData.label.remove();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05), now = clock.elapsedTime, ease = Math.min(1, dt * 12);
  podium.forEach((d, i) => { // dancinha
    d.t.userData.x = d.x + Math.sin(now * 3 + i * 2) * 1.2; d.t.userData.z = Math.cos(now * 3 + i * 2) * 0.6;
    d.t.userData.r = 1.7 + Math.sin(now * 6 + i) * 0.15;
    d.t.userData.air = Math.max(0, Math.sin(now * 2.2 + i * 1.7)) * 0.05;
    d.t.position.y = d.h;
  });
  for (const t of tornados.values()) {
    const u = t.userData;
    if (playing && t === tornados.get(myId)) predict(t, dt);
    else { t.position.x += (u.x - t.position.x) * ease; t.position.z += (u.z - t.position.z) * ease; }
    const s = t.scale.x + (u.r - t.scale.x) * ease; t.scale.setScalar(s);
    animateTornado(t, dt, now);
    t.position.y = (u.air > 0 ? Math.sin(Math.min(1, u.air / 1.2) * Math.PI) * 9 : 0) + (podium.find(d => d.t === t)?.h || 0);
    v.set(t.position.x, s * 4.1 + t.position.y, t.position.z).project(camera);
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
  for (let i = effects.length - 1; i >= 0; i--) {
    const f = effects[i]; f.t += dt;
    if (f.t >= f.time) removeEffect(i); else f.update(f.t / f.time);
  }
  if (wave.visible) {
    const w = wave.userData.target;
    wave.userData.pos += (w.pos - wave.userData.pos) * ease;
    wave.position.set(Math.cos(w.a) * wave.userData.pos, Math.sin(now * 5) * 0.5, Math.sin(w.a) * wave.userData.pos);
  }
  if (giant) {
    animateTornado(giant, dt, now);
    giant.position.x += (giant.userData.target.x - giant.position.x) * ease; giant.position.z += (giant.userData.target.z - giant.position.z) * ease;
  }
  if (state) zone.scale.x = zone.scale.z = state.zone;
  zone.visible = playing;
  const mine = playing && state && tornados.get(tornados.get(myId)?.visible ? myId : spectated()?.id);
  if (podium.length) {
    camera.position.set(0, 17, 34); look.set(0, 1, 0);
  } else if (mine) {
    const d = 15 + mine.scale.x * 3.6;
    camera.far = Math.max(600, d * 6); camera.updateProjectionMatrix();
    scene.fog.near = 90 + d; scene.fog.far = 250 + d * 2.5;
    camera.position.lerp(v.set(mine.position.x, d, mine.position.z + d * 1.05), Math.min(1, dt * 8));
    look.lerp(v.set(mine.position.x, mine.scale.x * 1.2, mine.position.z), Math.min(1, dt * 10));
  } else {
    camera.position.set(Math.sin(now * 0.05) * 26, 13, Math.cos(now * 0.05) * 26); look.set(0, 6, 0);
  }
  sun.target.position.copy(look); sun.position.set(look.x + 40, 70, look.z + 25);
  // tornado de vitrine atras do menu
  if (!playing && !podium.length) {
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



