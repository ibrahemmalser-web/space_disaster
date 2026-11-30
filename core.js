// منطق اللعبة المشترك: يشتغل على الخادم أو داخل المتصفح (اللعب الفردي)
(function (root) {
function makeCore(L, env) {
// ---------------- الغرف ----------------
const rooms = new Map();
const COLORS = ['#ff7a1a', '#2fd4ff', '#b6ff3b', '#ff4fd8', '#ffe14d', '#ffffff'];
const ROLES = { PILOT: 'الطيار', NAV: 'الملاح', ENGINEER: 'المهندس', POWER: 'مسؤول الطاقة' };
function code4() { let c; do { c = String(Math.floor(1000 + Math.random() * 9000)); } while (rooms.has(c)); return c; }
function newId() { return Math.random().toString(16).slice(2, 14); }

function onConnection(c) {
  let room = null, me = null;
  c.onmsg = m => {
    if (m.t === 'create' || m.t === 'join') {
      if (m.t === 'create') { room = { code: code4(), players: new Map(), host: null, state: 'lobby', game: null }; rooms.set(room.code, room); }
      else {
        room = rooms.get(String(m.code || '').trim());
        if (!room) return c.send({ t: 'err', msg: 'ما في غرفة بهالرمز' });
      }
      // إعادة الاتصال
      if (m.pid && room.players.has(m.pid)) { me = room.players.get(m.pid); if (me.conn && me.conn !== c) me.conn.onclose = null, me.conn.close(); }
      else {
        if (room.players.size >= 4) return c.send({ t: 'err', msg: 'الغرفة ممتلئة (4 لاعبين)' });
        if (room.state !== 'lobby') return c.send({ t: 'err', msg: 'الجولة بدأت، استنى الجولة الجاية' });
        me = { pid: m.pid || newId(), name: String(m.name || 'رائد').slice(0, 14), color: m.color || COLORS[room.players.size], hat: m.hat | 0, ready: false, roles: [], x: 0, y: 0, z: 0, ry: 0, an: 0, seat: null };
        room.players.set(me.pid, me);
      }
      me.conn = c; me.connected = true; me.gone = 0;
      if (!room.host || !room.players.has(room.host)) room.host = me.pid;
      c.send({ t: 'joined', pid: me.pid, code: room.code, ips: env.ips(), port: env.port });
      if (room.state === 'play') c.send({ t: 'start', g: initPacket(room), roles: me.roles });
      broadcastLobby(room);
      return;
    }
    if (!room || !me) return;
    const g = room.game;
    switch (m.t) {
      case 'profile': me.name = String(m.name || me.name).slice(0, 14); me.color = m.color || me.color; me.hat = m.hat | 0; broadcastLobby(room); break;
      case 'ready': me.ready = !!m.v; broadcastLobby(room); break;
      case 'start':
        if (room.host !== me.pid || room.state !== 'lobby') return;
        if ([...room.players.values()].some(p => !p.ready && p.connected)) return c.send({ t: 'err', msg: 'مش كل اللاعبين جاهزين' });
        startGame(room); break;
      case 'pos': if (g) { me.x = +m.x || 0; me.y = +m.y || 0; me.z = +m.z || 0; me.ry = +m.ry || 0; me.an = m.an | 0; } break;
      case 'seat': if (g) { const s = m.s; if (s && !L.stations[s]) return; if (s && [...room.players.values()].some(p => p !== me && p.seat === s)) return c.send({ t: 'toast', msg: 'في حدا قاعد هون!' }); me.seat = s || null; } break;
      case 'ctl': if (g) control(g, me, m.k, m.v); break;
      case 'pick': if (g) pick(room, me, m.id); break;
      case 'drop': if (g) drop(g, me, m); break;
      case 'door': if (g && g.doors[m.id] !== undefined) { g.doors[m.id] = !g.doors[m.id]; } break;
      case 'use': if (g) useFixture(room, me, m.f); break;
      case 'repair': if (g) repair(room, me, m.fid, Math.min(0.5, +m.dt || 0)); break;
      case 'push': if (g) { const tg = room.players.get(m.to); if (tg && tg.conn) tg.conn.send({ t: 'pushed', from: me.name, dx: +m.dx || 0, dz: +m.dz || 0 }); broadcast(room, { t: 'sfx', k: 'honk' }); } break;
      case 'emote': if (g) broadcast(room, { t: 'emote', pid: me.pid, e: m.e | 0 }); break;
    }
  };
  c.onclose = () => {
    if (!me || !room) return;
    me.connected = false; me.conn = null; me.seat = null;
    const held = room.game && room.game.items.find(i => i.holder === me.pid);
    if (held) { held.holder = null; held.x = me.x; held.y = 0.2; held.z = me.z; }
    if (room.state === 'lobby') { room.players.delete(me.pid); if (room.host === me.pid) room.host = room.players.keys().next().value || null; }
    if (room.players.size === 0 || [...room.players.values()].every(p => !p.connected)) {
      const r = room; setTimeout(() => { if ([...r.players.values()].every(p => !p.connected)) { clearInterval(r.timer); rooms.delete(r.code); } }, 120000);
    }
    broadcastLobby(room);
  };
}

function broadcast(room, obj) { const s = JSON.stringify(obj); for (const p of room.players.values()) if (p.conn) p.conn.sendRaw(s); }
function toast(room, msg, kind) { broadcast(room, { t: 'toast', msg, kind }); }
function broadcastLobby(room) {
  broadcast(room, { t: 'lobby', state: room.state, host: room.host, code: room.code, players: [...room.players.values()].map(p => ({ pid: p.pid, name: p.name, color: p.color, hat: p.hat, ready: p.ready, on: p.connected, roles: p.roles })) });
}

// ---------------- اللعبة ----------------
const STAGES = [
  null,
  { name: 'إصلاح السفينة والإقلاع', goal: 'رجّعوا الكهربا من القاطع بغرفة الكهربا، اطفوا الحريق بالمختبر (الطفاية بالمخزن)، الملاح يقفل الهدف والطيار يطير', dist: 350, ast: 0 },
  { name: 'كوكب مهجور', goal: 'انزلوا ببطء قرب الكوكب (سرعة أقل من 8)، وبعدين انقلوا 3 خلايا وقود من منطقة الخروج لخزان الوقود', dist: 800, ast: 8, planet: true },
  { name: 'حقل الكويكبات', goal: 'اعبروا حقل الكويكبات ووصلوا للهدف. الملاح يشوف الكويكبات على الرادار والطيار يتفاداها', dist: 1100, ast: 45 },
  { name: 'العاصفة الفضائية', goal: 'انجوا من العاصفة: أعطال كهربا عشوائية وانحراف. وصلوا للهدف', dist: 1000, ast: 20, storm: true },
  { name: 'المحرك والملاحة', goal: 'صلّحوا المحرك الرئيسي ونظام الملاحة، وبعدين وصلوا للهدف', dist: 900, ast: 30 },
  { name: 'محطة الإنقاذ', goal: 'اقتربوا من محطة الإنقاذ وارسوا بسرعة أقل من 6', dist: 1100, ast: 25, station: true },
];

function rand(a, b) { return a + Math.random() * (b - a); }
function pickRand(a) { return a[Math.floor(Math.random() * a.length)]; }

function startGame(room) {
  const ps = [...room.players.values()].filter(p => p.connected);
  const n = ps.length;
  const plan = n <= 1 ? [['PILOT', 'NAV', 'ENGINEER', 'POWER']] : n === 2 ? [['PILOT', 'NAV'], ['ENGINEER', 'POWER']] : n === 3 ? [['PILOT'], ['NAV', 'POWER'], ['ENGINEER']] : [['PILOT'], ['NAV'], ['ENGINEER'], ['POWER']];
  ps.forEach((p, i) => { p.roles = plan[i] || []; p.seat = null; const s = L.spawns[i % 4]; p.x = s.x; p.y = 0; p.z = s.z; });
  room.state = 'play';
  const g = room.game = {
    stage: 1, t: 0, uid: 1,
    ship: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0, throttle: 0, yawIn: 0, pitchIn: 0, coolant: 0.4, heat: 25, fuel: 80, hull: 100, oxy: 100, cap: 8, alloc: { eng: 2, life: 2, shield: 2, radar: 2 }, breaker: true, engineOk: true, navOk: true, radarOk: true, locked: false, drift: 0 },
    doors: L.doors.map(() => true), items: [], faults: [], asteroids: [], dead: [], target: null, fuelIn: 0, landed: false, stormT: 5, msgT: 0, fails: 0,
  };
  g.items = L.itemSpawns.map(s => ({ id: g.uid++, type: s.type, x: s.x, y: 0.15, z: s.z, holder: null }));
  setupStage(room, 1, true);
  broadcastLobby(room);
  ps.forEach(p => p.conn && p.conn.send({ t: 'start', g: initPacket(room), roles: p.roles }));
  clearInterval(room.timer);
  let last = Date.now();
  room.timer = setInterval(() => { const now = Date.now(); const dt = Math.min(0.1, (now - last) / 1000); last = now; tick(room, dt); }, 50);
}

function addFault(g, type, pt) {
  if (type === 'breaker') { if (!g.ship.breaker) return; g.ship.breaker = false; }
  if (type === 'engine') g.ship.engineOk = false;
  if (type === 'nav') g.ship.navOk = false;
  if (type === 'radar') g.ship.radarOk = false;
  if (['breaker', 'engine', 'nav', 'radar'].includes(type) && g.faults.some(f => f.type === type)) return;
  let p = pt;
  if (!p) {
    if (type === 'fire') { const free = L.firePts.filter(q => !g.faults.some(f => f.type === 'fire' && f.x === q.x && f.z === q.z)); if (!free.length) return; p = pickRand(free); }
    else if (type === 'leak') { const free = L.leakPts.filter(q => !g.faults.some(f => f.type === 'leak' && f.x === q.x && f.z === q.z)); if (!free.length) return; p = pickRand(free); }
    else if (type === 'breaker') p = L.fixtures.lever;
    else if (type === 'radar') p = L.fixtures.radar;
    else if (type === 'engine') p = L.fixtures.core;
    else if (type === 'nav') p = L.stations.NAV;
  }
  g.faults.push({ id: g.uid++, type, x: p.x, z: p.z, hp: type === 'fire' ? 40 : 100, room: p.room || '' });
}

function setupStage(room, n, fresh) {
  const g = room.game, st = STAGES[n], s = g.ship;
  g.stage = n; g.landed = false; g.fuelIn = 0; s.locked = false; g.dead = [];
  if (!fresh) { g.faults = []; s.breaker = true; s.engineOk = s.navOk = s.radarOk = true; }
  s.speed = 0; s.throttle = 0; s.yawIn = s.pitchIn = 0;
  s.hull = Math.max(s.hull, 70); s.oxy = Math.max(s.oxy, 80); s.heat = 30;
  // الهدف أمام السفينة مع انحراف
  const yaw = s.yaw + rand(-0.6, 0.6), pitch = rand(-0.25, 0.25);
  const fx = -Math.sin(yaw) * Math.cos(pitch), fy = Math.sin(pitch), fz = -Math.cos(yaw) * Math.cos(pitch);
  g.target = { x: s.x + fx * st.dist, y: s.y + fy * st.dist, z: s.z + fz * st.dist, kind: st.planet ? 'planet' : st.station ? 'station' : 'beacon' };
  g.asteroids = [];
  for (let i = 0; i < st.ast; i++) {
    const t = rand(0.15, 0.92);
    g.asteroids.push({ id: i, x: s.x + fx * st.dist * t + rand(-55, 55), y: s.y + fy * st.dist * t + rand(-30, 30), z: s.z + fz * st.dist * t + rand(-55, 55), r: rand(4, 13) });
  }
  if (n === 1) { addFault(g, 'breaker'); addFault(g, 'fire', L.firePts[0]); }
  if (n === 2) { s.fuel = Math.min(s.fuel, 35); }
  if (n === 5) { addFault(g, 'engine'); addFault(g, 'nav'); s.heat = 80; addFault(g, 'fire', L.firePts[1]); }
  if (n === 2) g.items = g.items.filter(i => i.type !== 'fuel');
  broadcast(room, { t: 'stage', n, name: st.name, goal: st.goal, asteroids: g.asteroids, target: g.target });
}

function initPacket(room) {
  const g = room.game, st = STAGES[g.stage];
  return { stage: g.stage, name: st.name, goal: st.goal, asteroids: g.asteroids, target: g.target };
}

function eff(g, sys) { const s = g.ship; if (!s.breaker) return 0; return s.alloc[sys] / 2; }

function control(g, me, k, v) {
  const s = g.ship; v = +v; if (!isFinite(v)) return;
  const clamp = (a, b) => Math.max(a, Math.min(b, v));
  if (k === 'yaw') s.yawIn = clamp(-1, 1);
  else if (k === 'pitch') s.pitchIn = clamp(-1, 1);
  else if (k === 'throttle') s.throttle = clamp(0, 1);
  else if (k === 'coolant') s.coolant = clamp(0, 1);
  else if (k === 'lock') { if (s.radarOk && eff(g, 'radar') > 0) s.locked = true; }
  else if (k.startsWith('alloc_')) {
    const sys = k.slice(6); if (!(sys in s.alloc)) return;
    s.alloc[sys] = Math.round(clamp(0, 4));
  }
}

function pick(room, me, id) {
  const g = room.game;
  if (g.items.some(i => i.holder === me.pid)) return;
  const it = g.items.find(i => i.id === id && !i.holder);
  if (!it || Math.hypot(it.x - me.x, it.z - me.z) > 2.6) return;
  it.holder = me.pid;
}
function drop(g, me, m) {
  const it = g.items.find(i => i.holder === me.pid); if (!it) return;
  it.holder = null; it.x = +m.x || me.x; it.y = Math.max(0.15, +m.y || 0.15); it.z = +m.z || me.z;
}
function useFixture(room, me, f) {
  const g = room.game, s = g.ship;
  if (f === 'lever') {
    const fx = L.fixtures.lever; if (Math.hypot(fx.x - me.x, fx.z - me.z) > 2.5) return;
    if (s.breaker) { s.breaker = false; toast(room, me.name + ' طفّى الكهربا!', 'warn'); return; }
    const tot = s.alloc.eng + s.alloc.life + s.alloc.shield + s.alloc.radar;
    if (tot > s.cap) { toast(room, 'القاطع رجع فصل! الحمل ' + tot + ' أكبر من القدرة ' + s.cap + '. مسؤول الطاقة لازم يخفف', 'bad'); return; }
    s.breaker = true; g.faults = g.faults.filter(x => x.type !== 'breaker'); toast(room, 'رجعت الكهربا', 'good');
  }
  if (f === 'tank') {
    const fx = L.fixtures.tank; if (Math.hypot(fx.x - me.x, fx.z - me.z) > 2.6) return;
    const it = g.items.find(i => i.holder === me.pid && i.type === 'fuel'); if (!it) return;
    g.items = g.items.filter(i => i !== it); s.fuel = Math.min(100, s.fuel + 25); g.fuelIn++;
    toast(room, 'خلية وقود بالخزان (' + g.fuelIn + '/3)', 'good');
  }
}
function repair(room, me, fid, dt) {
  const g = room.game;
  const f = g.faults.find(x => x.id === fid); if (!f) return;
  const it = g.items.find(i => i.holder === me.pid);
  const need = L.FAULT[f.type].tool;
  if (!need || !it || it.type !== need) return;
  if (Math.hypot(f.x - me.x, f.z - me.z) > 2.8) return;
  f.hp -= dt * (f.type === 'fire' ? 60 : 30);
  if (f.hp <= 0) {
    g.faults = g.faults.filter(x => x !== f);
    const s = g.ship;
    if (f.type === 'engine') s.engineOk = true;
    if (f.type === 'nav') s.navOk = true;
    if (f.type === 'radar') s.radarOk = true;
    if (f.type === 'nav') g.items = g.items.filter(i => i !== it); // الفيوز ينستهلك
    toast(room, me.name + ' صلّح: ' + L.FAULT[f.type].name + '', 'good');
  }
}

function impact(room, power) {
  const g = room.game, s = g.ship;
  const dmg = power * 0.7 * (1.6 - 0.6 * Math.min(1.5, eff(g, 'shield')));
  s.hull -= dmg; s.speed *= 0.35;
  broadcast(room, { t: 'impact', p: Math.min(1, power / 15) });
  // سلسلة الكوارث
  const roll = Math.random();
  if (roll < 0.35) addFault(g, 'leak');
  else if (roll < 0.6) addFault(g, 'fire');
  else if (roll < 0.75) addFault(g, 'breaker');
  else if (roll < 0.87) addFault(g, 'radar');
  else addFault(g, 'nav');
  if (power > 10 && Math.random() < 0.5) addFault(g, 'fire');
  toast(room, 'اصطدام! الهيكل ' + Math.max(0, Math.round(s.hull)) + '%', 'bad');
}

function tick(room, dt) {
  const g = room.game; if (!g) return;
  const s = g.ship, st = STAGES[g.stage];
  g.t += dt;
  // سحب القدرة: الحرائق بغرفة الكهربا تقلل القدرة
  const powerFire = g.faults.some(f => f.type === 'fire' && f.room === 'power');
  s.cap = powerFire ? 6 : 8;
  const tot = s.alloc.eng + s.alloc.life + s.alloc.shield + s.alloc.radar;
  if (s.breaker && tot > s.cap) { addFault(g, 'breaker'); toast(room, 'حمل زائد! فصل القاطع (' + tot + '/' + s.cap + ')', 'bad'); }
  // المحرك
  const engE = eff(g, 'eng') * (s.engineOk ? 1 : 0.15) * (s.fuel > 0 ? 1 : 0);
  const thrust = s.throttle * engE;
  s.speed += (thrust * 9 - s.speed * 0.18) * dt;
  if (s.speed < 0.01) s.speed = 0;
  s.fuel = Math.max(0, s.fuel - thrust * 0.32 * dt);
  const cool = s.coolant * Math.min(1, eff(g, 'eng') + 0.3);
  s.heat += (s.throttle * eff(g, 'eng') * 9 - cool * 7 - 0.6) * dt;
  s.heat = Math.max(20, Math.min(130, s.heat));
  if (s.heat > 100) {
    if (s.engineOk && Math.random() < dt * 0.1) { addFault(g, 'engine'); toast(room, 'المحرك احترق من الحرارة!', 'bad'); }
    if (Math.random() < dt * 0.15) addFault(g, 'fire', L.firePts[1]);
  }
  // التوجيه
  const navF = s.navOk ? 1 : 0.35;
  let yi = s.yawIn, pi = s.pitchIn;
  if (!s.navOk) { yi += Math.sin(g.t * 1.7) * 0.5; }
  if (st.storm) { s.drift = Math.sin(g.t * 0.5) * 0.35 + Math.sin(g.t * 1.9) * 0.2; yi += s.drift; }
  s.yaw += yi * 0.55 * navF * dt;
  s.pitch = Math.max(-0.9, Math.min(0.9, s.pitch + pi * 0.4 * navF * dt));
  const fx = -Math.sin(s.yaw) * Math.cos(s.pitch), fy = Math.sin(s.pitch), fz = -Math.cos(s.yaw) * Math.cos(s.pitch);
  s.x += fx * s.speed * dt; s.y += fy * s.speed * dt; s.z += fz * s.speed * dt;
  // الأكسجين
  const leaks = g.faults.filter(f => f.type === 'leak').length, fires = g.faults.filter(f => f.type === 'fire');
  s.oxy += (Math.min(1.5, eff(g, 'life')) * 0.5 - 0.12 - leaks * 0.35 - fires.length * 0.15) * dt * (g.stage === 1 ? 0.6 : 1);
  s.oxy = Math.max(0, Math.min(100, s.oxy));
  // الحرائق تكبر وتنتشر وتضر الهيكل
  for (const f of fires) {
    f.hp = Math.min(100, f.hp + (g.stage <= 2 ? 0.8 : 1.6) * dt);
    s.hull -= 0.05 * dt * (f.hp / 50);
    if (f.hp > 90 && g.stage > 2 && Math.random() < dt * 0.02) addFault(g, 'fire');
    if (f.room === 'power' && Math.random() < dt * 0.02) addFault(g, 'breaker');
  }
  // العاصفة
  if (st.storm) {
    g.stormT -= dt;
    if (g.stormT <= 0) { g.stormT = rand(13, 20); const r = Math.random(); addFault(g, r < 0.4 ? 'breaker' : r < 0.7 ? 'radar' : r < 0.85 ? 'fire' : 'leak'); toast(room, 'صاعقة فضائية!', 'bad'); broadcast(room, { t: 'impact', p: 0.3 }); }
  }
  // الكويكبات
  for (const a of g.asteroids) {
    if (g.dead.includes(a.id)) continue;
    const d = Math.hypot(a.x - s.x, a.y - s.y, a.z - s.z);
    if (d < a.r + 9) { g.dead.push(a.id); impact(room, 4 + a.r * 0.6 + s.speed * 0.15); }
  }
  // الهدف
  const td = Math.hypot(g.target.x - s.x, g.target.y - s.y, g.target.z - s.z);
  const blocking = g.faults.length > 0 && (g.stage === 1 || g.stage === 5);
  if (g.stage === 2) {
    if (!g.landed && td < 70 && s.speed < 8) {
      g.landed = true;
      L.fuelSpawns.slice(0, 4).forEach(p => g.items.push({ id: g.uid++, type: 'fuel', x: p.x, y: 0.2, z: p.z, holder: null }));
      toast(room, 'الدرون جاب خلايا وقود لمنطقة الخروج! انقلوهم لخزان الوقود بغرفة المحركات', 'good');
    }
    if (g.landed && g.fuelIn >= 3) nextStage(room);
  } else if (td < (st.station ? 60 : 50)) {
    if (st.station && s.speed > 6) { if (g.msgT <= 0) { toast(room, 'بطّئوا! سرعة الرسو لازم تكون أقل من 6', 'warn'); g.msgT = 3; } }
    else if (blocking) { if (g.msgT <= 0) { toast(room, 'لسا في أعطال! صلّحوها لتكملوا', 'warn'); g.msgT = 3; } }
    else nextStage(room);
  }
  g.msgT -= dt;
  // الفشل
  if (s.hull <= 0 || s.oxy <= 0) return fail(room, s.hull <= 0 ? 'السفينة تفككت!' : 'خلص الأكسجين!');
  // إرسال الحالة
  g.sendAcc = (g.sendAcc || 0) + dt;
  if (g.sendAcc >= 0.066) { g.sendAcc = 0; broadcast(room, snapshot(room, td)); }
}

function nextStage(room) {
  const g = room.game;
  if (g.stage >= 6) { broadcast(room, { t: 'win' }); room.state = 'lobby'; clearInterval(room.timer); room.game = null; for (const p of room.players.values()) p.ready = false; broadcastLobby(room); return; }
  toast(room, 'نجحتو بالمرحلة ' + g.stage + '!', 'good');
  g.ship.hull = Math.min(100, g.ship.hull + 15);
  setupStage(room, g.stage + 1, true);
}
function fail(room, why) {
  const g = room.game, s = g.ship;
  g.fails++;
  const back = Math.max(1, g.stage - 1);
  broadcast(room, { t: 'fail', why, back });
  s.hull = 80; s.oxy = 90; s.fuel = Math.max(30, s.fuel * 0.5);
  for (const it of g.items) if (it.type === 'fuel') it.dead = true;
  g.items = g.items.filter(i => !i.dead);
  setupStage(room, back, false);
  if (back === 1) { addFault(g, 'breaker'); }
}

function r1(v) { return Math.round(v * 100) / 100; }
function snapshot(room, td) {
  const g = room.game, s = g.ship;
  return {
    t: 's',
    ship: { x: r1(s.x), y: r1(s.y), z: r1(s.z), yaw: r1(s.yaw * 100) / 100, pitch: s.pitch, speed: r1(s.speed), throttle: s.throttle, yawIn: s.yawIn, pitchIn: s.pitchIn, coolant: s.coolant, heat: r1(s.heat), fuel: r1(s.fuel), hull: r1(s.hull), oxy: r1(s.oxy), cap: s.cap, alloc: s.alloc, breaker: s.breaker, engineOk: s.engineOk, navOk: s.navOk, radarOk: s.radarOk && s.breaker && s.alloc.radar > 0, locked: s.locked, td: Math.round(td) },
    pl: [...room.players.values()].map(p => [p.pid, r1(p.x), r1(p.y), r1(p.z), r1(p.ry), p.an, p.seat, p.connected ? 1 : 0, p.name, p.color, p.hat]),
    it: g.items.map(i => [i.id, i.type, r1(i.x), r1(i.y), r1(i.z), i.holder]),
    f: g.faults.map(f => [f.id, f.type, f.x, f.z, Math.round(f.hp)]),
    d: g.doors, dead: g.dead, fuelIn: g.fuelIn, landed: g.landed, stage: g.stage,
  };
}


return { onConnection };
}
if (typeof module !== 'undefined') module.exports = makeCore; else root.makeCore = makeCore;
})(this);
