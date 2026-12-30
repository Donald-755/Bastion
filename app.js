(() => {
'use strict';
// Bastion – Spiellogik. Aufbau: Grundlagen, Gegner, Karten, Spielaufbau, Simulation, KI, Ansicht, Effekte, Eingabe, Mehrspieler, Oberfläche, Intro.

const VERSION = 14;                      // muss bei allen Mitspielern gleich sein
const INK = '#111111';
const COLORS = ['#ffffff', '#3d7bff', '#ff4d4d', '#ffb020', '#a259ff', '#21c26b', '#ff5fa2', '#19c9c3', '#a66a3f', '#5d6b82'];
const COLOR_NAMES = ['', 'Blau', 'Rot', 'Orange', 'Lila', 'Grün', 'Pink', 'Türkis', 'Braun', 'Schiefer'];
const SIZES = [
  { r: 40, cap: 25, def: 1.15, val: 1.0 },   // klein
  { r: 50, cap: 50, def: 1.30, val: 1.7 },   // mittel
  { r: 62, cap: 90, def: 1.55, val: 2.6 },   // Festung
];
// Gebietsstufen: Größe des Territoriums (nur Fantasiekarten) und Truppen pro Sekunde
const TIERS = [{ R: 150, prod: 0.45 }, { R: 215, prod: 0.75 }, { R: 290, prod: 1.10 }, { R: 370, prod: 1.50 }];
const SPEED = 240, EMIT_INTERVAL = 0.06, EMIT_PER = 3, UNIT_R = 5.5, COLL_D = 10;
const Z_PLAY = 0.22;                     // Länderkarten: darunter nur Übersicht ohne Basen

const $ = id => document.getElementById(id);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function shuffle(a, rng) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const calm = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

const store = {
  get(k, def) { try { const v = JSON.parse(localStorage.getItem('bastion.' + k)); return v === null || v === undefined ? def : v; } catch (e) { return def; } },
  set(k, v) { try { localStorage.setItem('bastion.' + k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem('bastion.' + k); } catch (e) {} },
};
const CFG = Object.assign({ sound: true, haptic: true }, store.get('cfg', {}));
// Fortschritt: level = Fantasiekarten, rounds = Runde je Land
const PROG = { level: Math.max(1, store.get('level', 1)), rounds: store.get('rounds', null) || {} };
if (!PROG.rounds.de) PROG.rounds.de = Math.max(1, store.get('land', 1));  // Stand aus früheren Versionen übernehmen
const roundOf = id => PROG.rounds[id] || 1;
PROG.best = store.get('best', {});         // höchste besiegte KI-Stufe je Karte

// ---------- Zustand ----------
const S = {
  cfg: null, land: false, nodes: [], units: [], orders: [], plans: [], brains: null, ais: [], foes: [], humans: [1], chars: [], coop: false, hitBy: [],
  D: null, time: 0, share: 0, supply: 0, running: false, paused: false, over: false, demo: false,
  mob: [], surge: [], mobCd: 45,          // Mobilmachung: ab wann wieder bereit, bis wann Grenzgebiete über ihr Limit dürfen, Abklingzeit
  speed: 1, goal: 1,                      // Tempo; Anteil der Gebiete, der zum Sieg reicht
  net: null,                              // null, 'host' oder 'client'
  stat: {}, hist: [], histStep: 2, histT: 0,
};
const isHuman = o => S.humans.includes(o);
const ally = (a, b) => a === b || (S.coop && a > 0 && b > 0 && isHuman(a) && isHuman(b));
const countNodes = () => { const k = new Array(COLORS.length).fill(0); for (const n of S.nodes) k[n.owner]++; return k; };
function aliveOwners() {
  const a = new Set();
  for (const n of S.nodes) if (n.owner > 0) a.add(n.owner);
  for (const u of S.units) a.add(u.o);
  return a;
}

// ---------- Gegner ----------
// Jede Farbe ist ein fester Charakter mit eigenen Stärken und eigenem Verhalten. Werte sind Faktoren (1 = normal).
// prod Nachschub · def Verteidigung · speed Marschtempo · cap Kapazität
// think Bedenkzeit (kleiner = schneller) · margin Übermacht vor einem Angriff · acts zusätzliche Angriffe · mass zusätzliche Basen je Angriff
// war/calm Vorliebe für Angriffe auf Gegner/neutrale Gebiete · rich/fort Vorliebe für ertragreiche Gebiete/Festungen
// guard Verteidigungseifer · keep Anteil der Kapazität, der als Reserve bleibt · early greift Menschen ohne Schonzeit an
const BASE_FOE = { prod: 1, def: 1, speed: 1, cap: 1, think: 1, margin: 1, acts: 0, mass: 0, war: 1.1, calm: 1, rich: 1, fort: 1, guard: 1, keep: 0, weak: 0, grudge: 0, early: false };
const FOES = [null, { ...BASE_FOE, name: 'Du' },
  { ...BASE_FOE, name: 'Brutus', trait: 'Greift sofort und pausenlos an, deckt sich kaum', think: 0.6, margin: 0.88, acts: 1, war: 2, calm: 0.8, guard: 0.35, early: true },
  { ...BASE_FOE, name: 'Greta Gold', trait: '+30 % Nachschub, will die reichsten Gebiete', prod: 1.3, rich: 1.8, war: 0.8, keep: 0.1 },
  { ...BASE_FOE, name: 'Viktor Plan', trait: 'Schlägt mit vielen Basen gleichzeitig zu', think: 1.1, mass: 3, margin: 1.15, war: 1.5, guard: 1.3 },
  { ...BASE_FOE, name: 'Mauer-Mia', trait: '+30 % Verteidigung, hält jede Basis', def: 1.3, war: 0.85, guard: 3, keep: 0.2 },
  { ...BASE_FOE, name: 'Nina Langfinger', trait: 'Schnappt sich Basen, sobald sie leer stehen', think: 0.75, weak: 2.5, war: 1.2 },
  { ...BASE_FOE, name: 'Flitz', trait: 'Truppen marschieren 50 % schneller', speed: 1.5, think: 0.7, prod: 0.95 },
  { ...BASE_FOE, name: 'Bodo Beton', trait: '+50 % Kapazität, liebt Festungen', cap: 1.5, fort: 2.6, prod: 1.05, think: 1.1 },
  { ...BASE_FOE, name: 'Rita Rache', trait: 'Jagt den, der sie zuletzt angegriffen hat', grudge: 2.6, margin: 0.92, acts: 1 },
];
// Wer in dieser Partie welche Farbe spielt: Menschen haben keine Sonderwerte
const who = o => S.chars[o] || BASE_FOE;
const setChars = names => { S.chars = FOES.map((f, o) => (S.humans.includes(o) ? { ...BASE_FOE, name: (names && names[o]) || COLOR_NAMES[o], human: true } : f)); };
const capOf = n => n.cap * (n.owner ? who(n.owner).cap : 1);
const defOf = n => (n.owner === 0 ? 1 : n.def * who(n.owner).def);
const speedOf = o => SPEED * (GEO ? GEO.v : 1) * who(o).speed;
const growOf = n => n.prod * who(n.owner).prod * (isHuman(n.owner) ? 1 : S.D.growMul * (S.land ? 1 - LT.ease[2] * landEase() : 1));
// ---------- Karten ----------
// Länder- und Fantasiekarten haben denselben Aufbau: Grenzbögen (arcs) und Gebiete (c), alles als Kurven statt Pixel.
let GEO = null;                          // Karte der laufenden Partie
const LAND_TONES = ['#fff4d9', '#e2dfd6', '#f1e6d3', '#eceff1', '#d8dcdf'];
const mixHex = (a, b, t) => 'rgb(' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t)).join(',') + ')';

// pts: Punktlisten der Bögen; regs: [{name, group, fort, tier, x, y, inr, r, rings}] mit Ringen aus Bogennummern (~n = rückwärts)
function makeGeo(w, h, pts, regs, links) {
  const box = () => [Infinity, Infinity, -Infinity, -Infinity];
  const grow = (b, x, y) => { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; };
  const arcs = pts.map(p => {
    const path = new Path2D(), b = box();
    path.moveTo(p[0], p[1]); grow(b, p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) { path.lineTo(p[i], p[i + 1]); grow(b, p[i], p[i + 1]); }
    return { path, b, a: -1, z: -1 };    // a, z: Gebiete links und rechts
  });
  const c = regs.map((g, id) => {
    const path = new Path2D(), b = box();
    const poly = g.rings.map(ring => {
      const q = [];
      for (const r of ring) {
        const rev = r < 0, k = rev ? ~r : r, p = pts[k], arc = arcs[k];
        if (arc.a < 0) arc.a = id; else if (arc.a !== id) arc.z = id;
        for (let i = 0; i < p.length; i += 2) { const j = rev ? p.length - 2 - i : i; if (i || !q.length) q.push(p[j], p[j + 1]); }
      }
      path.moveTo(q[0], q[1]); grow(b, q[0], q[1]);
      for (let i = 2; i < q.length; i += 2) { path.lineTo(q[i], q[i + 1]); grow(b, q[i], q[i + 1]); }
      path.closePath();
      return q;
    });
    return { id, name: g.name, group: g.group, fort: g.fort, tier: g.tier, x: g.x, y: g.y, inr: g.inr, r: g.r, path, b, poly, nb: [], tone: 0 };
  });
  const near = c.map(() => new Set()), grp = {};
  for (const a of arcs) {
    if (a.z < 0) continue;
    const p = c[a.a], q = c[a.z];
    if (!p.nb.includes(q.id)) { p.nb.push(q.id); q.nb.push(p.id); }
    const kp = p.group < 0 ? 'c' + p.id : p.group, kq = q.group < 0 ? 'c' + q.id : q.group;
    if (kp !== kq) { (grp[kp] = grp[kp] || new Set()).add(kq); (grp[kq] = grp[kq] || new Set()).add(kp); }
  }
  for (const [i, j] of links || []) if (!c[i].nb.includes(j)) { c[i].nb.push(j); c[j].nb.push(i); }
  // Benachbarte Gruppen (Bundesländer, Regionen) bekommen verschiedene Grundtöne
  const tone = {};
  Object.keys(grp).sort((a, b) => grp[b].size - grp[a].size).forEach(s => { let t = 0; while ([...grp[s]].some(o => tone[o] === t)) t++; tone[s] = t; });
  for (const r of c) r.tone = (tone[r.group < 0 ? 'c' + r.id : r.group] || 0) % LAND_TONES.length;
  return { w, h, arcs, c, links: links || [], f: 0.6, v: 1, fantasy: null, fills: null };
}

const geoCache = {};
function countryGeo(id) {
  if (geoCache[id]) return geoCache[id];
  const K = window.KARTEN[id];
  const pts = K.arcs.map(a => {
    const o = new Float32Array(a.length); let x = 0, y = 0;
    for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; o[i] = x; o[i + 1] = y; }
    return o;
  });
  const G = makeGeo(K.w, K.h, pts, K.k.map(([name, group, fort, tier, x, y, inr, r, rings]) => ({ name, group, fort, tier, x, y, inr, r, rings })), K.l);
  G.id = id; G.v = id === 'we' ? 1.8 : 1;
  G.fills = LAND_TONES.map(t => COLORS.map((col, o) => (o ? mixHex(t, col, 0.6) : t)));
  return (geoCache[id] = G);
}

function inRegion(c, p) {
  if (p.x < c.b[0] || p.x > c.b[2] || p.y < c.b[1] || p.y > c.b[3]) return false;
  let ins = false;
  for (const q of c.poly) for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) {
    if ((q[i + 1] > p.y) !== (q[j + 1] > p.y) && p.x < (q[j] - q[i]) * (p.y - q[i + 1]) / (q[j + 1] - q[i + 1]) + q[i]) ins = !ins;
  }
  return ins;
}

// ---------- Fantasiekarten ----------
const FW = 1500, FH = 2300, FM = 240;    // Weltgröße und Rand
const PALETTES = [
  { deep: '#62cde8', water: '#86e1f4', shore: '#aef0fb', land: '#fff3d1', up: 'rgba(70,45,0,.085)', tree: '#8ed081' },   // Sand
  { deep: '#70c8f6', water: '#96deff', shore: '#bdecff', land: '#eef6e2', up: 'rgba(70,45,0,.085)', tree: '#7cc48a' },   // Salbei
  { deep: '#68bef0', water: '#8cd6fa', shore: '#b5e8ff', land: '#fffae8', up: 'rgba(70,45,0,.085)', tree: '#94cf7c' },   // Vanille
  { deep: '#5cc6d8', water: '#80dce8', shore: '#a9eef5', land: '#f6f4ee', up: 'rgba(70,45,0,.085)', tree: '#8cc79a' },   // Beton
  { deep: '#6ccee2', water: '#92e2f0', shore: '#b9f2f9', land: '#ffebd8', up: 'rgba(70,45,0,.085)', tree: '#9bcf7e' },   // Pfirsich
];
// Ortsnamen der Fantasiekarten: Anfang und Endung richten sich nach dem Gelände des Gebiets (siehe placeNames)
const wordsOf = s => s.split(' ');
const NAME_A = {
  sea: wordsOf('Möwen Anker Muschel Salz Reiher Nebel Robben Kiesel Dünen Sand'),
  lake: wordsOf('Schilf Reiher Otter Schwanen Hecht Kranich Nebel Seerosen Biber Erlen'),
  isle: wordsOf('Möwen Robben Nebel Einsam Fern Kiesel'),
  rock: wordsOf('Falken Raben Grau Frost Eisen Silber Kupfer Gams Schnee Wetter Drachen Luchs Donner'),
  hill: wordsOf('Hohen Falken Wind Ziegen Ginster Wacholder Sonnen Schiefer Fuchs'),
  wood: wordsOf('Eichen Birken Tannen Linden Hirsch Wolfs Bären Eschen Dachs Specht Moos Ulmen'),
  low: wordsOf('Klee Rosen Korn Hafer Hasen Storchen Lerchen Distel Mohn Breiten Honig'),
  fort: wordsOf('Eisen Löwen Greifen Trutz Hohen Raben'),
  any: wordsOf('Stern Nacht Schwarz Gold Winter Alten Neuen Dorn Lauter Silber Vogel Königs Müller') };
const NAME_B = {
  sea: wordsOf('hafen strand bucht sund siel deich förde wiek huk koog warft schlick kliff'),
  lake: wordsOf('see maar woog weiher lanke wörth ufer furt brück au ach'),
  isle: wordsOf('oog holm werder eiland hallig'),
  rock: wordsOf('stein horn kogel kofel joch fels grat klamm spitz scharte tobel zinne'),
  hill: wordsOf('berg bühl kuppe leite halde egg hübel rain lehn höhe'),
  wood: wordsOf('hain loh hagen horst tann strut rode reuth schlag grün'),
  low: wordsOf('feld anger brink wang ried bruch fenn grund kamp esch marsch'),
  fort: wordsOf('burg wacht warte feste wehr zwing'),
  any: wordsOf('heim dorf weiler leben büttel stedt hausen hofen trup beuren zell wil kirchen') };
// Zusammensetzungen, die an Orte und Begriffe der NS-Zeit erinnern, werden nie gebildet
const NAME_NO = /^(Birkenau|Raben.*brück|Sonnenstein|Wolfssch|Salzberg|Rosenberg|Nordmark|Ostmark)/;
function placeNames(rng, tags) {         // tags: je Gebiet die zutreffenden Geländearten, Wichtigstes zuerst
  const used = new Set(), ends = new Map(), pick = a => a[Math.floor(rng() * a.length)];
  return tags.map(t => {
    for (let k = 0; ; k++) {
      const main = rng() < 0.15 ? 'any' : t.kinds[Math.min(t.kinds.length - 1, Math.floor(rng() * rng() * t.kinds.length))];
      const side = rng(), from = side < 0.12 && t.side ? [t.side] : NAME_A[side < 0.7 ? pick(t.kinds) : 'any'], a = pick(from), b = pick(NAME_B[main]), n = a + b;
      if (used.has(n) || NAME_NO.test(n) || /(.)\1\1/i.test(n) || a.slice(-1) === b[0] && /[aeiouäöü]/.test(b[0]) || a.toLowerCase().includes(b.slice(0, 4)) || b.includes(a.toLowerCase().slice(0, 4))) continue;
      if ((ends.get(b) || 0) > (k < 60 ? 0 : k < 200 ? 1 : 9)) continue;   // Endungen möglichst nicht wiederholen
      used.add(n); ends.set(b, (ends.get(b) || 0) + 1); return n;
    }
  });
}

function makeNoise(seed) {
  const r = mulberry32(seed), P = new Uint16Array(512), V2 = new Float32Array(256), p = [];
  for (let i = 0; i < 256; i++) p.push(i);
  shuffle(p, r);
  for (let i = 0; i < 512; i++) P[i] = p[i & 255];
  for (let i = 0; i < 256; i++) V2[i] = r();
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), X = xi & 255, Y = yi & 255;
    const a = V2[P[P[X] + Y]], b = V2[P[P[X + 1] + Y]], c = V2[P[P[X] + Y + 1]], d = V2[P[P[X + 1] + Y + 1]];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

// Linienzüge zwischen Rasterpunkten mit verschiedenen Kennungen. cut(i, j) liefert die genaue Lage der Grenze
// zwischen zwei Nachbarpunkten (0 bis 1), dadurch entstehen glatte Kurven statt Treppen.
function contours(lab, gw, gh, step, off, cut) {
  const N = gw * gh, X = [], Y = [], pair = [], idx = new Map(), adj = [];
  const vert = (i, j) => {               // Schnittpunkt auf der Kante i-j
    const key = i * 2 + (j === i + 1 ? 0 : 1); let v = idx.get(key);
    if (v !== undefined) return v;
    const t = clamp(cut(i, j), 0.04, 0.96), ax = i % gw, ay = Math.floor(i / gw), bx = j % gw, by = Math.floor(j / gw);
    v = X.length; idx.set(key, v);
    X.push(off + (ax + (bx - ax) * t) * step); Y.push(off + (ay + (by - ay) * t) * step); pair.push([lab[i], lab[j]]); adj.push([]);
    return v;
  };
  const link = (a, b) => { adj[a].push(b); adj[b].push(a); };
  const knot = [];
  for (let y = 0; y < gh - 1; y++) for (let x = 0; x < gw - 1; x++) {
    const a = y * gw + x, b = a + 1, d = a + gw, c = d + 1, la = lab[a], lb = lab[b], lc = lab[c], ld = lab[d];
    if (la === lb && lb === lc && lc === ld) continue;
    const e = [];
    if (la !== lb) e.push(vert(a, b)); if (lb !== lc) e.push(vert(b, c)); if (ld !== lc) e.push(vert(d, c)); if (la !== ld) e.push(vert(a, d));
    if (e.length === 2) link(e[0], e[1]);
    else if (e.length === 4 && la === lc && lb === ld) { link(e[0], e[1]); link(e[2], e[3]); }
    else {                               // Knoten, an dem drei oder vier Gebiete zusammenstoßen
      const k = X.length; let sx = 0, sy = 0;
      for (const v of e) { sx += X[v]; sy += Y[v]; }
      X.push(sx / e.length); Y.push(sy / e.length); pair.push(null); adj.push([]); knot.push(k);
      for (const v of e) link(k, v);
    }
  }
  const seen = new Uint8Array(X.length), out = [];
  const walk = (from, first) => {        // folgt einer Linie bis zum nächsten Knoten oder zurück zum Anfang
    const line = [from]; let prev = from, cur = first;
    while (true) {
      line.push(cur);
      if (!pair[cur] || cur === from) break;
      seen[cur] = 1;
      const nx = adj[cur][0] === prev && adj[cur].length > 1 ? adj[cur][1] : adj[cur][0];
      if (nx === undefined || nx === prev) break;
      prev = cur; cur = nx;
    }
    return line;
  };
  for (const k of knot) for (const v of adj[k]) if (!seen[v]) { const l = walk(k, v); out.push({ l, loop: false, p: pair[v], from: k, to: l[l.length - 1] }); }
  for (let v = 0; v < X.length; v++) if (pair[v] && !seen[v] && adj[v].length === 2) { seen[v] = 1; const l = walk(v, adj[v][0]); out.push({ l, loop: true, p: pair[v] }); }
  for (const o of out) {
    let p = o.l.map(v => [X[v], Y[v]]);
    for (let k = 0; k < 2; k++) {        // Ecken runden (Chaikin), Endpunkte bleiben liegen
      const q = []; if (!o.loop) q.push(p[0]);
      for (let i = 0; i < p.length - 1; i++) {
        const a = p[i], b = p[i + 1], ends = !o.loop && (i === 0 || i === p.length - 2);
        if (!(ends && i === 0)) q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
        if (!(ends && i === p.length - 2)) q.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
      }
      q.push(o.loop ? q[0] : p[p.length - 1]); p = q;
    }
    o.pts = new Float32Array(p.length * 2); p.forEach(([x, y], i) => { o.pts[i * 2] = x; o.pts[i * 2 + 1] = y; });
  }
  return out;
}

function fantasyGeo(seed, nodes) {
  const noise = makeNoise(seed), C = 10, gw = Math.ceil((FW + 2 * FM) / C) + 1, gh = Math.ceil((FH + 2 * FM) / C) + 1, N = gw * gh;
  const hgt = new Float32Array(N), lab = new Int16Array(N), QX = new Float32Array(N), QY = new Float32Array(N), nn = nodes.length;
  const ofx = (seed % 997) * 1.37, ofy = (seed % 991) * 0.73;
  for (let gy = 0, i = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++, i++) {
    const wx = -FM + gx * C, wy = -FM + gy * C;
    let f = 0, a = 1, fr = 1 / 430, as = 0;
    for (let o = 0; o < 5; o++) { f += a * noise(wx * fr + ofx + o * 31.7, wy * fr + ofy - o * 17.3); as += a; a *= 0.5; fr *= 2.03; }
    let h = (f / as - 0.5) * 2.3 + 0.4;
    const out = Math.max(-wx, wx - FW, -wy, wy - FH, 0);
    if (out > 0) h -= out / FM * 1.1;
    const qx = QX[i] = wx + (noise(wx / 150 + 300, wy / 150 + 300) - 0.5) * 190, qy = QY[i] = wy + (noise(wx / 150 + 700, wy / 150 + 700) - 0.5) * 190;
    let best = -1, bd = Infinity;
    for (let j = 0; j < nn; j++) {
      const n = nodes[j], d2 = (wx - n.x) ** 2 + (wy - n.y) ** 2, sg = n.R * 0.56;
      if (d2 < 9 * sg * sg) h += 0.7 * Math.exp(-d2 / (2 * sg * sg));
      const e2 = d2 < 3600 ? -1e9 : (qx - n.x) ** 2 + (qy - n.y) ** 2 - n.R * n.R;   // gewichtete Grenzen; rund um die Basis immer eigenes Gebiet
      if (d2 < 3600) h = Math.max(h, 0.56);
      if (e2 < bd) { bd = e2; best = j; }
    }
    if (gx < 2 || gy < 2 || gx > gw - 3 || gy > gh - 3) h = Math.min(h, 0.1);
    hgt[i] = h; lab[i] = h >= 0.5 ? best : -1;
  }
  // Winzige Seen, Inselchen und abgetrennte Gebietsreste auflösen
  const home = nodes.map(n => Math.round((n.y + FM) / C) * gw + Math.round((n.x + FM) / C));
  for (let pass = 0; pass < 2; pass++) {
    const done = new Uint8Array(N);
    for (let s = 0; s < N; s++) {
      if (done[s]) continue;
      const L = lab[s], cells = [s], rim = new Map(); done[s] = 1;
      let own = false;
      for (let q = 0; q < cells.length; q++) {
        const i = cells[q], x = i % gw; if (L >= 0 && i === home[L]) own = true;
        for (const j of [x > 0 ? i - 1 : -1, x < gw - 1 ? i + 1 : -1, i - gw, i + gw]) {
          if (j < 0 || j >= N) continue;
          if (lab[j] !== L) { rim.set(lab[j], (rim.get(lab[j]) || 0) + 1); continue; }
          if (!done[j]) { done[j] = 1; cells.push(j); }
        }
      }
      if (own) continue;
      const landRim = [...rim].filter(e => e[0] >= 0).sort((a, b) => b[1] - a[1])[0];
      let to = L;
      if (L < 0) { if (cells.length < 16 && landRim) to = landRim[0]; }
      else if (landRim) to = landRim[0];
      else if (cells.length < 9) to = -1;
      if (to !== L) for (const i of cells) { lab[i] = to; hgt[i] = to < 0 ? Math.min(hgt[i], 0.47) : Math.max(hgt[i], 0.53); }
    }
  }
  const pw = (r, i) => (QX[i] - nodes[r].x) ** 2 + (QY[i] - nodes[r].y) ** 2 - nodes[r].R ** 2;
  const lines = contours(lab, gw, gh, C, -FM, (i, j) => {
    const a = lab[i], b = lab[j];
    if (a < 0 || b < 0) { const t = (0.5 - hgt[i]) / (hgt[j] - hgt[i]); return t > 0 && t < 1 ? t : 0.5; }
    const g = pw(a, i) - pw(b, i), k = pw(a, j) - pw(b, j), t = g / (g - k); return t > 0 && t < 1 ? t : 0.5;
  });
  // Ringe je Gebiet aus den Linien zusammensetzen
  const rings = nodes.map(() => []), open = nodes.map(() => []);
  lines.forEach((o, k) => { for (const r of o.p) if (r >= 0) { if (o.loop) rings[r].push([k]); else open[r].push(k); } });
  open.forEach((list, r) => {
    const left = new Set(list);
    while (left.size) {
      const k0 = left.values().next().value; left.delete(k0);
      const ring = [k0], start = lines[k0].from; let at = lines[k0].to;
      while (at !== start) {
        let nx = -1, rev = false;
        for (const k of left) { if (lines[k].from === at) { nx = k; rev = false; break; } if (lines[k].to === at) { nx = k; rev = true; break; } }
        if (nx < 0) break;
        left.delete(nx); ring.push(rev ? ~nx : nx); at = rev ? lines[nx].from : lines[nx].to;
      }
      rings[r].push(ring);
    }
  });
  const rng = mulberry32(seed ^ 0x5bd1e995);
  const G = makeGeo(FW, FH, lines.map(o => o.pts), nodes.map((n, i) => ({ name: '', group: -1, fort: n.size === 2, tier: n.tier, x: n.x, y: n.y, inr: n.R * 0.6, r: n.r, rings: rings[i] })), []);
  const iso = level => {
    const b = new Int8Array(N); for (let i = 0; i < N; i++) b[i] = hgt[i] >= level ? 0 : -1;
    const path = new Path2D();
    for (const o of contours(b, gw, gh, C, -FM, (i, j) => (level - hgt[i]) / (hgt[j] - hgt[i]))) { path.moveTo(o.pts[0], o.pts[1]); for (let i = 2; i < o.pts.length; i += 2) path.lineTo(o.pts[i], o.pts[i + 1]); path.closePath(); }
    return path;
  };
  // Verzierung: Berge auf den Höhen, Bäume in der Ebene, Wellen im tiefen Wasser
  const deco = [], pal = PALETTES[seed % PALETTES.length], want = [[0, 26], [1, 60], [2, 26]];
  for (const [kind, max] of want) for (let t = 0, k = 0; t < 900 && k < max; t++) {
    const gx = 4 + Math.floor(rng() * (gw - 8)), gy = 4 + Math.floor(rng() * (gh - 8)), i = gy * gw + gx, h = hgt[i], x = -FM + gx * C, y = -FM + gy * C;
    if (kind === 0 ? !(h > 0.86 && lab[i] >= 0) : kind === 1 ? !(h > 0.56 && h < 0.8 && lab[i] >= 0) : !(h < 0.3)) continue;
    if (nodes.some(n => Math.hypot(n.x - x, n.y + 14 - y) < n.r + 62) || deco.some(d => Math.hypot(d.x - x, d.y - y) < (kind === 2 ? 130 : 44))) continue;
    deco.push({ kind, x, y, s: 0.85 + rng() * 0.4 }); k++;
  }
  deco.sort((a, b) => a.y - b.y);
  // Gelände je Gebiet auszählen und danach benennen
  const T = nodes.map(() => ({ cells: 0, up: 0, sea: 0, lake: 0, rock: 0, wood: 0 })), sea = new Uint8Array(N), mass = new Int32Array(N).fill(-1), size = [];
  const flood = (s, ok, put) => { const q = [s]; put(s); for (let k = 0; k < q.length; k++) { const i = q[k], x = i % gw; for (const j of [x ? i - 1 : -1, x < gw - 1 ? i + 1 : -1, i - gw, i + gw]) if (j >= 0 && j < N && ok(j)) { put(j); q.push(j); } } };
  flood(0, j => lab[j] < 0 && !sea[j], j => { sea[j] = 1; });
  home.forEach(h => { if (mass[h] < 0) { const m = size.length; size.push(new Set()); flood(h, j => lab[j] >= 0 && mass[j] < 0, j => { mass[j] = m; size[m].add(lab[j]); }); } });
  for (let i = gw; i < N - gw; i++) if (lab[i] >= 0) { const t = T[lab[i]]; t.cells++; if (hgt[i] > 0.654) t.up++; for (const j of [i - 1, i + 1, i - gw, i + gw]) if (lab[j] < 0) { if (sea[j]) t.sea++; else t.lake++; } }
  for (const d of deco) { const r = lab[Math.round((d.y + FM) / C) * gw + Math.round((d.x + FM) / C)]; if (r >= 0) { if (d.kind === 0) T[r].rock++; else if (d.kind === 1) T[r].wood++; } }
  G.names = T.map((t, r) => {
    const kinds = [], up = t.up / Math.max(1, t.cells), n = nodes[r];
    if (n.size === 2) kinds.push('fort'); if (size[mass[home[r]]].size <= 2 && size.length > 1) kinds.push('isle');
    if (t.rock >= 2) kinds.push('rock'); if (t.sea >= 12) kinds.push('sea'); if (t.lake >= 10) kinds.push('lake'); if (t.wood >= 3) kinds.push('wood');
    if (up > 0.45 && t.rock) kinds.push('hill'); else if (up < 0.45 && !t.rock) kinds.push('low'); if (!kinds.length) kinds.push(up > 0.45 ? 'hill' : 'low');
    return { kinds, side: n.y < FH * 0.2 ? 'Nord' : n.y > FH * 0.8 ? 'Süd' : n.x < FW * 0.2 ? 'West' : n.x > FW * 0.8 ? 'Ost' : '' };
  });
  placeNames(mulberry32(seed ^ 0x2f6b1a7), G.names).forEach((n, r) => { G.c[r].name = n; });
  G.f = 1; G.id = 'fantasy';
  G.fantasy = { pal, water: iso(0.356), shore: iso(0.4616), up1: iso(0.654), up2: iso(0.83), deco };
  G.fills = [COLORS.map((col, o) => (o ? mixHex(pal.land, col, 0.5) : pal.land))];
  for (const r of G.c) r.tone = 0;
  return G;
}
// ---------- Schwierigkeit ----------
function difficulty(level) {
  const d = Math.min(1, (level - 1) / 36);
  return {
    d,
    enemies: level < 2 ? 2 : level < 5 ? 3 : level < 8 ? 4 : level < 12 ? 5 : level < 17 ? 6 : 7,
    think: 1.75 - 1.15 * d,         // Sekunden zwischen KI-Entscheidungen
    maxSrc: 2 + Math.round(3 * d),
    margin: 1.3 - 0.25 * d,         // Sicherheitsaufschlag beim Angriff
    growMul: 0.9 + 0.3 * d,         // KI-Wachstum
    startBonus: Math.round(2 + 8 * d),
    playerFocus: 0.65 + 0.8 * d,    // wie gern die KI Menschen angreift
    grace: 10 - 4 * d,              // Sekunden ohne KI-Angriff auf Menschen
    neutralMul: 1 + 0.8 * d,
    defendChance: 0.35 + 0.65 * d,
    acts: 1,
  };
}
// Länderkarten: Startwert und Änderung bis zur höchsten Stufe. ease: ab welchem Anteil Gegner nachlassen, Breite, Nachschub, Tempo
const LT = { think: [8.5, 7], grow: [0.75, 0.45], focus: [0.4, 0.9], ease: [0.25, 0.35, 0.6, 1.6], ramp: [20, 26] };
const bigness = n => clamp((n - 26) / 375, 0, 1);                                  // 0 = Schweiz, 1 = Deutschland
const tempoOf = n => 0.36 + 0.64 * bigness(n);                                    // kleine Länder: schnellere Entscheidungen
const foesFor = n => (n < 30 ? 3 : n < 45 ? 4 : n < 60 ? 5 : n < 90 ? 6 : n < 130 ? 7 : 8);
function landDifficulty(round, n) {
  const g = bigness(n), D = difficulty(1 + (round - 1) * 2), e = Math.min(1, (round - 1) / (LT.ramp[0] + (LT.ramp[1] - LT.ramp[0]) * g)), k = tempoOf(n);   // kurze Partien steigern sich schneller
  D.enemies = foesFor(n); D.playerFocus = LT.focus[0] + LT.focus[1] * e; D.grace = (25 - 15 * e) * k;
  D.think = (LT.think[0] - LT.think[1] * e) * k;   // bei vielen Gebieten zählt vor allem das Tempo der KI
  D.growMul = LT.grow[0] + LT.grow[1] * e;
  D.acts = 1 + Math.round(2 * e);                  // Angriffe pro Entscheidung (große Reiche bekommen mehr)
  return D;
}
// Stärke der KI: 0 Leicht, 1 Mittel (wächst mit Level und Runde), 2 Schwer, 3 Extrem (kein Bonus, eigene Rechenlogik in 04b)
const DIFF = ['Leicht', 'Mittel', 'Schwer', 'Extrem'];
const strong = (k, diff, up) => (diff === 0 ? Math.max(1, k * 0.5) : diff === 2 ? k + up : k);
function strengthOf(cfg, n) {
  const d = cfg.diff === undefined ? 1 : cfg.diff, land = cfg.map !== 'fantasy';
  const D = land ? landDifficulty(strong(cfg.round, d, 6), n) : difficulty(strong(cfg.level, d, 9));
  D.enemies = land ? foesFor(n) : difficulty(cfg.level).enemies; D.level = cfg.level;
  if (d === 0) { D.growMul *= 0.85; D.playerFocus *= 0.7; D.think *= 1.15; }
  D.mob = d > 0;                   // auf Leicht verzichtet die KI auf die Mobilmachung
  if (d === 3) Object.assign(D, { brain: 1, growMul: 1, startBonus: 0, playerFocus: 1, grace: land ? 10 : 5 });
  return D;
}
// Mit wachsendem Reich verlieren die Gegner an Tempo und Nachschub, sonst fährt sich das Erobern der letzten Gebiete fest.
const landEase = () => (S.D.brain ? 0 : clamp((S.share - LT.ease[0]) / LT.ease[1], 0, 1));

// ---------- Startaufstellung ----------
const SPOT = { tl: [0.12, 0.07], tc: [0.5, 0.05], tr: [0.88, 0.07], ml: [0.09, 0.45], mr: [0.91, 0.45], cc: [0.5, 0.42], al: [0.09, 0.34], ar: [0.91, 0.34], bl: [0.09, 0.62], br: [0.91, 0.62], sc: [0.5, 0.94], sl: [0.13, 0.93], sr: [0.87, 0.93], ul: [0.09, 0.64], ur: [0.91, 0.64] };
const SOLO = { 1: ['tc'], 2: ['tl', 'tr'], 3: ['tc', 'ml', 'mr'], 4: ['tl', 'tr', 'ml', 'mr'], 5: ['tl', 'tc', 'tr', 'ml', 'mr'], 6: ['tl', 'tc', 'tr', 'bl', 'br', 'cc'], 7: ['tl', 'tc', 'tr', 'al', 'ar', 'bl', 'br'], 8: ['tl', 'tc', 'tr', 'al', 'ar', 'bl', 'br', 'cc'] };
const RING = { 2: ['sc', 'tc'], 3: ['sc', 'tl', 'tr'], 4: ['sl', 'sr', 'tl', 'tr'], 5: ['sl', 'sr', 'cc', 'tl', 'tr'], 6: ['sl', 'sr', 'ml', 'mr', 'tl', 'tr'], 7: ['sl', 'sr', 'ml', 'mr', 'cc', 'tl', 'tr'], 8: ['sl', 'sr', 'ul', 'ur', 'al', 'ar', 'tl', 'tr'], 9: ['sl', 'sr', 'ul', 'ur', 'cc', 'al', 'ar', 'tl', 'tr'] };

function fantasyNodes(rng, D) {
  const nodes = [];
  const mk = (x, y, size, owner, count, tier) => {
    const s = SIZES[size], T = TIERS[tier];
    nodes.push({ id: nodes.length, x: Math.round(x), y: Math.round(y), size, r: s.r, cap: s.cap, def: s.def, owner, count, tier, R: T.R, prod: T.prod });
  };
  const jit = v => v + (rng() - 0.5) * 100;
  const at = (k, o) => mk(clamp(jit(SPOT[k][0] * FW), 90, FW - 90), clamp(jit(SPOT[k][1] * FH), 90, FH - 110), 1, o, isHuman(o) ? 20 : 20 + D.startBonus, 1);
  const all = S.humans.concat(S.foes);
  if (S.humans.length === 1) { at('sc', S.humans[0]); SOLO[S.foes.length].forEach((k, i) => at(k, S.foes[i])); }
  else {
    const spots = RING[all.length].slice(), step = spots.length / S.humans.length, take = S.humans.map((_, i) => spots[Math.floor(i * step)]);
    const rest = shuffle(spots.filter(k => !take.includes(k)), rng); shuffle(take, rng);
    S.humans.forEach((o, i) => at(take[i], o)); S.foes.forEach((o, i) => at(rest[i], o));
  }
  // Gebietsstufen festlegen und die großen zuerst platzieren, damit sie genug Platz bekommen
  const want = Math.min(30, 12 + Math.floor((D.level || 1) / 2) + 2 * (all.length - 1)) - nodes.length, tiers = [];
  for (let i = 0; i < want; i++) tiers.push(i < Math.max(1, Math.round(want * 0.12)) ? 3 : i < Math.round(want * 0.35) ? 2 : i < Math.round(want * 0.68) ? 1 : 0);
  for (const tier of tiers) for (let tries = 0; tries < 500; tries++) {
    const roll = rng(), size = roll < 0.45 ? 0 : roll < 0.85 ? 1 : 2, r = SIZES[size].r, R = TIERS[tier].R;
    const x = r + 40 + rng() * (FW - 2 * (r + 40)), y = r + 60 + rng() * (FH - 2 * (r + 60));
    if (nodes.some(n => { const d = Math.hypot(n.x - x, n.y - y); return d < (n.R + R) * 0.72 || d < n.r + r + 120; })) continue;
    mk(x, y, size, 0, Math.min(75, Math.round([6, 12, 22][size] * (0.6 + rng() * 0.8) * (0.75 + 0.17 * tier) * D.neutralMul)), tier);
    break;
  }
  return nodes;
}

function landNodes(rng, D) {
  const nodes = GEO.c.map(c => {
    const size = c.fort ? 2 : c.tier < 2 ? 0 : 1, s = SIZES[size];
    const count = Math.round((c.fort ? 10 + rng() * 8 : 3 + rng() * 5 + c.tier * 1.5) * (1 + 0.5 * D.d));
    return { id: c.id, x: c.x, y: c.y, size, r: c.r, cap: s.cap, def: s.def, owner: 0, count, tier: c.tier, prod: TIERS[c.tier].prod };
  });
  // Startgebiete: alle gleich ertragreich, zufällig verteilt, mit Abstand zueinander
  const all = S.humans.concat(S.foes), starts = [];
  const pick = t => nodes.filter(n => n.tier === t && n.size !== 2 && GEO.c[n.id].nb.length >= 2);
  const cand = pick(2).length >= Math.max(all.length * 1.6, 9) ? pick(2) : pick(1).length >= all.length ? pick(1) : pick(1).concat(pick(2));
  for (let gap = Math.sqrt(GEO.w * GEO.h) * 0.3; starts.length < all.length; gap *= 0.985) {
    const n = cand[Math.floor(rng() * cand.length)];
    if (starts.every(m => dist(m, n) > gap)) starts.push(n);
  }
  shuffle(starts, rng);
  all.forEach((o, i) => { starts[i].owner = o; starts[i].count = isHuman(o) ? 30 : 30 + D.startBonus; });
  return nodes;
}

// cfg: kind solo|daily|free|local|host|client|demo, map 'fantasy' oder Landeskürzel, level (Fantasie) bzw. round (Land),
//      seed, humans [Farbe], names {Farbe: Name}, foes Anzahl oder Liste, coop; nodes vom Gastgeber (nur client)
function setupGame(cfg, sv) {
  S.cfg = cfg; S.land = cfg.map !== 'fantasy'; S.humans = cfg.humans.slice(); S.coop = !!cfg.coop && S.humans.length > 1;
  S.demo = cfg.kind === 'demo'; S.net = cfg.kind === 'host' ? 'host' : cfg.kind === 'client' ? 'client' : null;
  const rng = mulberry32(cfg.seed);
  if (S.land) GEO = countryGeo(cfg.map);
  const D = S.D = strengthOf(cfg, S.land ? GEO.c.length : 0), o = Object.assign({ speed: 1, start: 1, neutral: 1, goal: 1, mob: 45 }, cfg.set);
  S.mobCd = o.mob; S.mob = new Array(COLORS.length).fill(MOB_FIRST); S.surge = new Array(COLORS.length).fill(0);
  S.speed = o.speed; S.goal = S.humans.length > 1 || cfg.kind === 'free' ? o.goal : 1;
  const pool = shuffle(FOES.map((_, i) => i).slice(1).filter(o => !S.humans.includes(o) && o !== 1), rng);
  S.foes = Array.isArray(cfg.foes) ? cfg.foes.slice() : pool.slice(0, Math.min(pool.length, cfg.foes === undefined ? D.enemies : cfg.foes)).sort((a, b) => a - b);
  setChars(cfg.names);
  S.units = []; S.orders = []; S.plans = []; S.brains = null; S.hitBy = []; S.time = 0; S.share = 0; S.supply = 2;
  S.nodes = S.land ? landNodes(rng, D) : fantasyNodes(rng, D);
  if (cfg.nodes) S.nodes = cfg.nodes.map(([x, y, size, tier, owner, count, r], id) => ({ id, x, y, size, tier, owner, count, r, cap: SIZES[size].cap, def: SIZES[size].def, prod: TIERS[tier].prod, R: TIERS[tier].R }));
  else if (!sv) applySettings(o);
  if (!S.land) GEO = fantasyGeo(cfg.look || (cfg.look = (Math.random() * 1e9) >>> 0), S.nodes);
  for (const n of S.nodes) n.c = GEO.c[n.id];
  if (sv) {
    S.time = sv.t; if (sv.m) S.mob = sv.m.slice(); else S.mob.fill(0);
    sv.n.forEach(([o, c], i) => { S.nodes[i].owner = o; S.nodes[i].count = c; });
    for (const [o, x, y, id] of sv.u) addUnit(o, x, y, S.nodes[id]);
    for (const [a, b, owner, left] of sv.o) S.orders.push({ src: S.nodes[a], dst: S.nodes[b], owner, left, t: 0 });
  }
  S.ais = S.net === 'client' ? [] : S.foes.concat(S.demo ? S.humans : []).map(p => ({ p, t: 1 + Math.random() * (S.land ? 2 : 1) }));
  S.running = !S.demo; S.paused = false; S.over = false;
  resetFx(); beginStats(sv);
}
// Vor der Runde gewählt: Stärke der neutralen Gebiete und zusätzliche Startgebiete (für alle Parteien gleich)
function applySettings(o) {
  const N = S.nodes; if (o.neutral !== 1) for (const n of N) if (!n.owner) n.count = Math.max(1, Math.round(n.count * o.neutral));
  const all = S.humans.concat(S.foes), home = all.map(p => N.find(n => n.owner === p));
  for (let k = 1; k < o.start && N.filter(n => !n.owner).length >= all.length + 2; k++) all.forEach((p, i) => {   // nur volle Runden, damit alle gleich viele haben
    const next = S.land ? N.filter(n => n.owner === p).flatMap(n => GEO.c[n.id].nb.map(j => N[j])).filter(n => !n.owner) : [];
    const t = (next.length ? next : N.filter(n => !n.owner)).sort((a, b) => (a.size === 2) - (b.size === 2) || dist(a, home[i]) - dist(b, home[i]))[0];
    t.owner = p; t.count = 12;
  });
}
const packNodes = () => S.nodes.map(n => [Math.round(n.x * 10) / 10, Math.round(n.y * 10) / 10, n.size, n.tier, n.owner, Math.round(n.count * 10) / 10, n.r]);

// ---------- Angefangene Länderrunde sichern (nur allein) ----------
function saveGame() {
  if (!S.cfg || S.cfg.kind !== 'solo' || !S.land || !S.running || S.over) return;
  const r = Math.round;
  store.set('save.' + S.cfg.map, { v: 3, r: S.cfg.round, d: S.cfg.diff, set: S.cfg.set, t: r(S.time), f: S.foes, st: S.stat, h: S.hist, hs: S.histStep,
    m: S.mob, n: S.nodes.map(n => [n.owner, r(n.count * 10) / 10]), u: S.units.map(u => [u.o, r(u.x), r(u.y), u.tg.id]), o: S.orders.map(o => [o.src.id, o.dst.id, o.owner, o.left]) });
}
function readSave(id) {
  let v = store.get('save.' + id, null);
  if (!v && id === 'de') { v = store.get('landSave', null); if (v && v.v === 2) { v.f = [2, 3, 4, 5, 6, 7, 8, 9]; v.st = { 1: v.st }; } else v = null; }  // aus Version 9
  return v && v.r === roundOf(id) && v.n.length === window.KARTEN[id].k.length ? v : null;
}
function clearSave(id) { store.del('save.' + id); if (id === 'de') store.del('landSave'); }
// ---------- Befehle ----------
function order(src, dst, n, owner) {
  n = Math.floor(n);
  if (n < 1 || src === dst || src.owner !== owner) return;
  if (S.net === 'host') Net.log(src.id, dst.id, owner, n);
  const ex = S.orders.find(o => o.src === src && o.dst === dst && o.owner === owner);
  if (ex) { ex.left = Math.min(ex.left + n, Math.floor(src.count)); return; }
  S.orders.push({ src, dst, owner, left: Math.min(n, Math.floor(src.count)), t: 0 });
}
function addUnit(o, x, y, tg, ex, ey) {
  if (ex === undefined) { ex = tg.x; ey = tg.y; }
  const l = Math.hypot(ex - x, ey - y) || 1, v = speedOf(o);
  S.units.push({ o, x, y, vx: (ex - x) / l * v, vy: (ey - y) / l * v, tg, dead: false });
}
function emit(o, k) {
  const s = o.src, t = o.dst, L = dist(s, t) || 1, ux = (t.x - s.x) / L, uy = (t.y - s.y) / L;
  for (let i = 0; i < k; i++) {
    const off = (i - (k - 1) / 2) * 12;
    addUnit(o.owner, s.x + ux * s.r * 0.9 - uy * off, s.y + uy * s.r * 0.9 + ux * off, t, t.x - uy * off * 0.4, t.y + ux * off * 0.4);
  }
}
function arrive(u, n) {
  if (ally(n.owner, u.o)) { n.count += 1; return; }
  const def = defOf(n);
  S.hitBy[n.owner] = u.o;
  n.count -= 1 / def;
  if (n.count < 0) { const old = n.owner; n.owner = u.o; n.count = -n.count * def; n.capT = S.time; onCapture(n, old); }
}

// ---------- Simulation ----------
const grid = new Map();
function step(dt) {
  S.time += dt;
  if (S.land && S.net !== 'client') {
    const k = countNodes(); let m = 0;
    for (const o of S.humans) m = S.coop ? m + k[o] : Math.max(m, k[o]);
    S.share = m / S.nodes.length;
  }
  for (const n of S.nodes) {
    if (n.owner === 0) continue;
    const cap = capOf(n);
    if (n.count < cap) n.count = Math.min(cap, n.count + growOf(n) * dt);
    else if (n.count > cap && S.time >= S.surge[n.owner]) n.count = Math.max(cap, n.count - 1.5 * dt);
  }
  for (const o of S.orders) {
    o.t -= dt;
    while (o.t <= 0 && o.left > 0) {
      const k = Math.min(EMIT_PER, o.left, Math.floor(o.src.count));
      if (o.src.owner !== o.owner || k <= 0) { o.left = 0; break; }
      emit(o, k); o.src.count -= k; o.left -= k; o.t += EMIT_INTERVAL;
    }
  }
  S.orders = S.orders.filter(o => o.left > 0);
  for (const u of S.units) {
    u.x += u.vx * dt; u.y += u.vy * dt;
    const t = u.tg;
    if ((u.x - t.x) ** 2 + (u.y - t.y) ** 2 < (t.r * 0.85) ** 2) { arrive(u, t); u.dead = true; }
  }
  grid.clear();
  const C = 20;
  for (const u of S.units) {             // Truppen, die sich unterwegs begegnen
    if (u.dead) continue;
    const cx = Math.floor(u.x / C), cy = Math.floor(u.y / C);
    let hit = null;
    for (let gx = cx - 1; gx <= cx + 1 && !hit; gx++) for (let gy = cy - 1; gy <= cy + 1 && !hit; gy++) {
      const b = grid.get(gx * 8192 + gy); if (!b) continue;
      for (const v of b) if (!v.dead && v.o !== u.o && (v.x - u.x) ** 2 + (v.y - u.y) ** 2 < COLL_D * COLL_D && !ally(v.o, u.o)) { hit = v; break; }
    }
    if (hit) { hit.dead = true; u.dead = true; continue; }
    const key = cx * 8192 + cy; let b = grid.get(key); if (!b) grid.set(key, b = []); b.push(u);
  }
  S.units = S.units.filter(u => !u.dead);
  if (S.net === 'client') return;        // alles Weitere entscheidet der Gastgeber
  xPlans();
  for (const ai of S.ais) {
    ai.t -= dt;
    if (ai.t > 0) continue;
    if (S.D.mob) aiMob(ai.p);
    if (S.brains ? S.brains[ai.p] : S.D.brain) { aiGenius(ai.p); ai.t = (S.land ? 0.55 + 0.35 * bigness(S.nodes.length) : 0.4) * clamp(who(ai.p).think, 0.8, 1.1) * (0.8 + 0.4 * Math.random()); }
    else { (S.land ? aiThinkLand : aiThink)(ai.p); ai.t = S.D.think * who(ai.p).think * (0.7 + 0.6 * Math.random()) * (S.land ? 1 + LT.ease[3] * landEase() : 1); }
  }
  if (S.land && (S.supply -= dt) <= 0) { supplyLand(); S.supply = 2; }
  checkEnd();
}

function checkEnd() {
  if (S.over || S.cfg.kind === 'tut') return;
  const alive = aliveOwners(), hum = S.humans.filter(o => alive.has(o));
  if (S.humans.length === 1 && !S.demo) {
    const me = S.humans[0];
    if (S.goal < 1) { const k = countNodes(), w = [...alive].find(o => k[o] >= Math.ceil(S.goal * S.nodes.length)); if (w) return finish([w]); }
    if (!hum.length) finish(S.foes.filter(o => alive.has(o)));
    else if (S.land ? S.nodes.every(n => n.owner === me) : alive.size === 1) finish([me]);   // Länder: wirklich alle Gebiete, auch neutrale
    return;
  }
  if (S.goal < 1 && !S.demo) {
    const k = countNodes(), team = S.coop ? S.humans.reduce((s, o) => s + k[o], 0) : 0, need = Math.ceil(S.goal * S.nodes.length);
    if (team >= need) return finish(S.humans.slice());
    for (const o of alive) if (k[o] >= need) return finish([o]);
  }
  const list = [...alive];
  if (list.length < 2 || list.every(o => ally(o, list[0]))) finish(S.coop && hum.length ? S.humans.slice() : list);   // gemeinsam gewinnt auch, wer schon draußen ist
  else if (!hum.length && !S.demo) finish(list);
}

// ---------- Mobilmachung ----------
// Alle Truppen aus dem Hinterland marschieren in die Grenzgebiete, zurück bleibt je Gebiet eine kleine Wache. Danach Abklingzeit.
// Eine Zeit lang dürfen die Grenzgebiete dafür über ihr Limit hinaus voll sein.
const MOB_FIRST = 15, MOB_GUARD = 3, MOB_SURGE = 20;
const mobReady = p => S.mobCd > 0 && S.time >= S.mob[p];
function frontOf(p) {                    // Grenze zu Gegnern; ohne Feindkontakt die Grenze zu neutralen Gebieten
  const N = S.nodes, mine = N.filter(n => n.owner === p), touch = f => mine.filter(n => n.c.nb.some(i => f(N[i].owner)));
  const a = touch(o => o && !ally(o, p)); return a.length ? a : touch(o => !o);
}
function mobPlan(p) {
  const front = frontOf(p), set = new Set(front), out = new Map(); let sum = 0, all = 0;
  for (const o of S.orders) if (o.owner === p) out.set(o.src, (out.get(o.src) || 0) + o.left);
  for (const o of S.plans) if (o.p === p) out.set(o.src, (out.get(o.src) || 0) + o.k);
  const src = [];
  for (const n of S.nodes) if (n.owner === p) { all += n.count; const k = Math.floor(n.count - (out.get(n) || 0) - MOB_GUARD); if (!set.has(n) && k > 0) { src.push({ n, k }); sum += k; } }
  return { front, src: front.length ? src : [], sum: front.length ? sum : 0, all };
}
function mobilize(p) {                   // liefert die Zahl der verlegten Truppen
  if (!mobReady(p)) return 0;
  const { front, src, sum } = mobPlan(p); if (!sum) return 0;
  const N = S.nodes, load = new Map(front.map(n => [n, n.count])), room = new Map(), D = Math.sqrt(GEO.w * GEO.h) / 5;
  for (const u of S.units) if (u.o === p && load.has(u.tg)) load.set(u.tg, load.get(u.tg) + 1);
  for (const n of front) room.set(n, capOf(n) + 0.6 * n.c.nb.reduce((s, i) => s + (N[i].owner && !ally(N[i].owner, p) ? N[i].count : 0), 0));   // wo viel Feind steht, soll mehr hin
  for (const { n, k } of src.sort((a, b) => b.k - a.k)) for (let rest = k; rest > 0;) {
    const part = Math.min(rest, 25); let to = null, bs = Infinity;
    for (const t of front) { const s = dist(n, t) / D + load.get(t) / room.get(t); if (s < bs) { bs = s; to = t; } }
    order(n, to, part, p); load.set(to, load.get(to) + part); rest -= part;
  }
  S.mob[p] = S.time + S.mobCd; S.surge[p] = S.time + MOB_SURGE; X.t = -1;
  const st = S.stat[p]; if (st) { st.sent += sum; st.big = Math.max(st.big, sum); }
  if (S.net === 'host') Net.all({ t: 'mob', o: p, at: S.mob[p] });
  mobFx(p, front);
  return sum;
}
function aiMob(p) {                      // die KI macht mobil, wenn viel im Hinterland steht und ein Gegner angrenzt
  if (!mobReady(p)) return;
  const m = mobPlan(p); if (m.sum < Math.max(30, m.all * 0.35)) return;
  if (m.front.some(n => n.c.nb.some(i => S.nodes[i].owner && !ally(S.nodes[i].owner, p)))) mobilize(p);
}

// ---------- KI ----------
// Wie gern Partei p das Ziel t hätte
function wish(p, t) {
  const c = who(p);
  let v = t.prod / 0.75 * c.rich + SIZES[t.size].val * 0.5 * c.fort;
  if (t.owner === 0) return v * c.calm;
  v *= c.war * (isHuman(t.owner) !== isHuman(p) ? S.D.playerFocus : 1);
  if (c.grudge && S.hitBy[p] === t.owner) v *= c.grudge;
  if (c.weak) v *= 1 + c.weak * Math.max(0, 1 - t.count / capOf(t) * 2);
  return v;
}
const inGrace = (p, t) => isHuman(t.owner) && S.time < S.D.grace && !who(p).early;

// Truppen unterwegs aus Sicht von p: eigene, feindliche, Hilfe für den Besitzer, schon verplante
function traffic(p) {
  const L = S.nodes.length, own = new Float32Array(L), foe = new Float32Array(L), help = new Float32Array(L), out = new Float32Array(L);
  const add = (o, tg, k) => { if (ally(o, p)) own[tg.id] += k; else foe[tg.id] += k; if (ally(o, tg.owner)) help[tg.id] += k; };
  for (const u of S.units) add(u.o, u.tg, 1);
  for (const o of S.orders) { add(o.owner, o.dst, o.left); if (o.owner === p) out[o.src.id] += o.left; }
  return { own, foe, help, out };
}

function aiThink(p) {                    // Fantasiekarten: jede Basis erreicht jedes Ziel
  const D = S.D, me = who(p), mine = S.nodes.filter(n => n.owner === p);
  if (!mine.length) return;
  const { own, foe, help, out } = traffic(p);
  const threat = n => foe[n.id] / defOf(n) - own[n.id];
  const spare = n => Math.floor(n.count - out[n.id] - Math.max(0, threat(n)) - 1 - me.keep * n.cap);

  if (Math.random() < D.defendChance * me.guard) {   // 1) Verteidigen
    for (const n of mine.filter(n => threat(n) > n.count).sort((a, b) => b.cap - a.cap)) {
      let need = Math.ceil(threat(n) - n.count + 3);
      for (const h of mine.filter(h => h !== n && spare(h) >= 3).sort((a, b) => dist(a, n) - dist(b, n))) {
        if (need <= 0) break;
        const k = Math.min(spare(h), need); order(h, n, k, p); need -= k;
      }
      if (need <= 0) return;
    }
  }
  let best = null;                       // 2) Angreifen
  for (const t of S.nodes) {
    if (ally(t.owner, p) || inGrace(p, t)) continue;
    const srcs = mine.map(s => ({ s, d: dist(s, t), a: spare(s) })).filter(o => o.a >= 3).sort((a, b) => a.d - b.d).slice(0, D.maxSrc + me.mass);
    if (!srcs.length) continue;
    const eta = srcs[srcs.length - 1].d / speedOf(p) + 0.6;
    let need = t.owner === 0 ? t.count + foe[t.id] * 0.5 + 1 : (t.count + (t.count < capOf(t) ? growOf(t) * eta : 0) + help[t.id]) * defOf(t) + 2;
    need = need * Math.max(1, D.margin * me.margin) - own[t.id];
    if (need <= 0) continue;
    let sum = 0; const used = [];
    for (const o of srcs) { used.push(o); sum += o.a; if (sum >= need) break; }
    if (sum < need) continue;
    const avg = used.reduce((a, o) => a + o.d, 0) / used.length, score = wish(p, t) * 10 / (need + avg * 0.03 + 4);
    if (!best || score > best.score) best = { t, used, need, score };
  }
  if (best) {
    let rem = Math.ceil(best.need);
    for (const o of best.used) { if (rem <= 0) break; const k = Math.min(o.a, rem); order(o.s, best.t, k, p); rem -= k; }
    return;
  }
  const hostile = S.nodes.filter(n => n.owner !== 0 && !ally(n.owner, p));   // 3) Überlauf an die Front
  if (!hostile.length || mine.length < 2) return;
  const fd = n => Math.min(...hostile.map(h => dist(h, n))), front = mine.reduce((a, b) => (fd(a) <= fd(b) ? a : b));
  for (const n of mine) if (n !== front && n.count >= capOf(n) * 0.95) order(n, front, Math.floor(n.count * 0.6), p);
}

function aiThinkLand(p) {                // Länderkarten: greift nur Nachbargebiete und Ziele am anderen Ende eines Seewegs an
  const D = S.D, me = who(p), N = S.nodes, mine = N.filter(n => n.owner === p);
  if (!mine.length) return;
  const { own, foe, help, out } = traffic(p);
  const spare = n => Math.floor(n.count - out[n.id] - Math.max(0, foe[n.id] / defOf(n) - own[n.id]) - 1 - me.keep * n.cap);
  const send = (a, b, k) => { k = Math.floor(k); if (k < 1) return; order(a, b, k, p); out[a.id] += k; own[b.id] += k; };
  let acts = Math.min(D.acts, 1 + Math.floor(mine.length / 6)) + me.acts + Math.floor(mine.length / 40 * (1 - landEase()));

  if (Math.random() < D.defendChance * me.guard) for (const n of mine) {   // 1) Bedrohte Gebiete verstärken
    let need = Math.ceil(foe[n.id] / defOf(n) - own[n.id] - n.count + 3);
    if (foe[n.id] === 0 || need <= 3) continue;
    for (const i of n.c.nb) {
      const h = N[i];
      if (need <= 0) break;
      if (h.owner !== p || spare(h) < 3) continue;
      const k = Math.min(spare(h), need); send(h, n, k); need -= k;
    }
    if (--acts <= 0) return;
  }
  const tried = new Set(), plans = [];   // 2) Nachbargebiete angreifen, das beste Ziel zuerst
  for (const m of mine) for (const i of m.c.nb) {
    const t = N[i];
    if (tried.has(i) || ally(t.owner, p) || inGrace(p, t)) continue;
    tried.add(i);
    const src = t.c.nb.map(j => N[j]).filter(n => n.owner === p);
    const eta = Math.max(...src.map(n => dist(n, t))) / speedOf(p) + 0.6;
    let need = t.owner === 0 ? t.count + foe[i] * 0.5 + 1 : (t.count + growOf(t) * eta + help[i]) * defOf(t) + 2;
    need = Math.ceil(need * Math.max(1, D.margin * me.margin) - own[i]);
    if (need > 0) plans.push({ t, src, need, score: wish(p, t) / (need + 5) });
  }
  plans.sort((a, b) => b.score - a.score);
  for (const { t, src, need } of plans) {
    if (acts <= 0) break;
    const from = src.map(n => ({ n, a: spare(n) })).filter(o => o.a >= 2).sort((a, b) => b.a - a.a).slice(0, D.maxSrc + 1 + me.mass);
    if (from.reduce((s, o) => s + o.a, 0) < need) continue;
    let rem = need;
    for (const o of from) { if (rem <= 0) break; const k = Math.min(o.a, rem); send(o.n, t, k); rem -= k; }
    acts--;
  }
}

// Nachschub (für alle Parteien gleich): Volle Gebiete ohne Feindkontakt geben Truppen an ein nicht volles
// Nachbargebiet weiter, das näher an der Front liegt.
function supplyLand() {
  const N = S.nodes, depth = new Int16Array(N.length).fill(-1), busy = new Set(S.orders.map(o => o.src)), come = new Float32Array(N.length);
  for (const u of S.units) if (u.o === u.tg.owner) come[u.tg.id]++;
  let q = N.filter(n => n.owner > 0 && n.c.nb.some(i => !ally(N[i].owner, n.owner)));
  for (const n of q) depth[n.id] = 0;
  for (let d = 1; q.length; d++) {
    const nx = [];
    for (const n of q) for (const i of n.c.nb) if (N[i].owner === n.owner && depth[i] < 0) { depth[i] = d; nx.push(N[i]); }
    q = nx;
  }
  for (const n of N) {
    if (depth[n.id] < 1 || n.count < capOf(n) * 0.95 || busy.has(n)) continue;
    let to = null, tf = 0.8;
    for (const i of n.c.nb) {
      const m = N[i], f = (m.count + come[i]) / capOf(m);
      if (m.owner === n.owner && depth[i] < depth[n.id] && f < tf) { to = m; tf = f; }
    }
    if (to) { const k = Math.floor(Math.min(n.count * 0.7, capOf(to) - to.count - come[to.id])); order(n, to, k, n.owner); come[to.id] += k; }
  }
}
// ---------- KI-Stufe „Extrem“ ----------
// Kein Bonus auf Nachschub oder Truppen. Stark ist sie durch Rechnen: Sie kennt die Ankunft jeder sichtbaren Truppe, sagt für jedes
// Gebiet Besitzer und Stärke voraus, schickt genau so viel wie nötig, lässt Angriffe gleichzeitig eintreffen, verstärkt rechtzeitig,
// räumt verlorene Basen und schlägt zu, wo gerade jemand geschwächt ist.
const XT = { hor: 10, srcs: 12, hops: 3, acts: 7, foe: 1.9, eta: 2.4, res: 0.6, res1: 1, back: 0.3, push: 0.35, hold: 0.5, reach: 4, extra: 0.6 };
const capFor = (n, o) => n.cap * (o ? who(o).cap : 1), defFor = (n, o) => (o ? n.def * who(o).def : 1);
const growFor = (n, o) => (o ? n.prod * who(o).prod * (isHuman(o) ? 1 : S.D.growMul * (S.land ? 1 - LT.ease[2] * landEase() : 1)) : 0);
const X = { t: -1, ev: [], out: null };  // Vorschau: erwartete Ankünfte je Gebiet, einmal je Zeitpunkt berechnet

function xPut(tg, t, o, k, plan) { (X.ev[tg.id] || (X.ev[tg.id] = [])).push({ t, o, k, plan }); X.ev[tg.id].dirty = true; }
function xStream(src, dst, k, o, wait, plan) {   // Kolonne in Stücken von höchstens 15
  const tr = xWay(src, dst) / speedOf(o);
  for (let i = 0; i < k; i += 15) { const c = Math.min(15, k - i); xPut(dst, wait + tr + (i + c / 2) / 50, o, c, plan); }
}
const xWay = (a, b) => Math.max(0, dist(a, b) - a.r * 0.9 - b.r * 0.85);
function xLook() {
  if (X.t === S.time) return;
  X.t = S.time; X.ev = new Array(S.nodes.length); X.out = new Float32Array(S.nodes.length);
  const box = new Map();
  for (const u of S.units) {
    const t = Math.max(0, dist(u, u.tg) - u.tg.r * 0.85) / speedOf(u.o), key = u.tg.id * 4096 + Math.min(255, Math.round(t * 5)) * 16 + u.o;
    box.set(key, (box.get(key) || 0) + 1);
  }
  for (const [key, k] of box) xPut(S.nodes[Math.floor(key / 4096)], (Math.floor(key / 16) % 256) / 5, key % 16, k, 0);
  for (const o of S.orders) { X.out[o.src.id] += o.left; xStream(o.src, o.dst, o.left, o.owner, 0, 0); }
  for (const q of S.plans) { X.out[q.src.id] += q.k; xStream(q.src, q.dst, q.k, q.p, Math.max(0, q.at - S.time), q.p); }
}
// Verlauf eines Gebiets bis zum Zeitpunkt end; add = zusätzliche eigene Ankunft. low: kleinster Stand, solange es dem Startbesitzer gehört
function xRun(n, p, end, add) {
  let o = n.owner, c = n.count - X.out[n.id], t = 0, low = c, fall = 0, put = add;
  const ev = X.ev[n.id] || [], own = o; let cap = capFor(n, o), g = growFor(n, o), d = defFor(n, o);
  if (ev.dirty) { ev.sort((a, b) => a.t - b.t); ev.dirty = false; }
  const hit = (e) => {
    if (c < cap) c = Math.min(cap, c + g * (e.t - t)); t = e.t;
    if (ally(o, e.o)) c += e.k;
    else {
      c -= e.k / d;
      if (c < 0) { c = -c * d; o = e.o; cap = capFor(n, o); g = growFor(n, o); d = defFor(n, o); if (own === n.owner && !fall) fall = t || 0.01; }
    }
    if (!fall && c < low) low = c;
  };
  for (const e of ev) {
    if (e.plan && e.plan !== p) continue;   // fremde Pläne sind unbekannt
    if (put && put.t <= e.t) { hit(put); put = null; }
    if (e.t > end) break;
    hit(e);
  }
  if (put) hit(put);
  if (c < cap && end > t) c = Math.min(cap, c + g * (end - t));
  return { o, c, low, fall };
}
// Wie viele Truppen müssen zum Zeitpunkt eta ankommen, damit p das Gebiet bekommt und behält?
function xNeed(n, p, eta) {
  const a = xRun(n, p, eta);
  if (ally(a.o, p)) return 0;
  let k = Math.ceil(a.c * defFor(n, a.o) + 1.5);
  for (let i = 0; i < 3; i++) {
    const b = xRun(n, p, eta + 4, { t: eta, o: p, k });
    if (ally(b.o, p)) return k;
    k = Math.ceil(k + b.c / defFor(n, p) * 1.05 + 2);
  }
  return k;
}
function xSend(src, dst, k, p, wait, id) {
  k = Math.floor(k); if (k < 1) return;
  if (wait > 0.12) { S.plans.push({ p, src, dst, k, at: S.time + wait, id }); X.out[src.id] += k; xStream(src, dst, k, p, wait, p); }
  else { order(src, dst, k, p); X.out[src.id] += k; xStream(src, dst, k, p, 0, 0); }
}
function xPlans() {                      // wartende Kolonnen losschicken; ist das Ziel nicht mehr zu holen, bleibt alles zu Hause
  if (!S.plans.length) return;
  const now = S.plans.filter(q => q.at <= S.time); if (!now.length) return;
  const drop = new Set();
  for (const q of now) {
    if (drop.has(q.id) || q.src.owner !== q.p) continue;
    if (q.id > 0) { X.t = -1; xLook(); if (!ally(xRun(q.dst, q.p, xWay(q.src, q.dst) / speedOf(q.p) + q.k / 50 + 1).o, q.p)) { drop.add(q.id); continue; } }
    q.done = true; order(q.src, q.dst, Math.min(q.k, q.src.count), q.p);
  }
  S.plans = S.plans.filter(q => q.at > S.time && !drop.has(q.id)); X.t = -1;
}

let xId = 0;
function aiGenius(p) {
  const N = S.nodes, D = S.D, me = who(p), v = speedOf(p), mine = N.filter(n => n.owner === p), land = S.land;
  if (!mine.length) return;
  xLook();
  // Bedrohung durch Nachbarn: der stärkste Gegner in Reichweite bestimmt die Reserve
  const near = n => (land ? n.c.nb.map(i => N[i]) : N.filter(m => m !== n && dist(m, n) < 620)), look = new Map(), spare = new Float32Array(N.length);
  const care = XT.res + (XT.res1 - XT.res) / mine.length, danger = new Float32Array(N.length);
  for (const n of mine) {
    const f = {}; let q = 0, x = 0;
    for (const m of land ? near(n) : N) if (m.owner && !ally(m.owner, p)) {
      const tr = xWay(m, n) / speedOf(m.owner), w = clamp(1.6 - tr / 5, 0, 1); if (!w) continue;
      const a = f[m.owner] = (f[m.owner] || 0) + Math.max(0, m.count / defFor(n, p) - growFor(n, p) * tr) * w; q = Math.max(q, a); x += m.count;
    }
    danger[n.id] = q; n.xq = x;
  }
  const calc = n => {
    const r = xRun(n, p, XT.hor); look.set(n, r);
    spare[n.id] = r.fall ? 0 : Math.max(0, Math.floor(Math.min(r.low, n.count - X.out[n.id]) - 1 - Math.min(danger[n.id] * care, n.cap * 0.6)));
  };
  mine.forEach(calc);

  // 1) Verteidigen: nur wenn Hilfe rechtzeitig ankommt, sonst räumen
  for (const n of mine.filter(n => look.get(n).fall).sort((a, b) => b.prod * b.cap - a.prod * a.cap)) {
    const L = look.get(n), end = xRun(n, p, XT.hor), short = Math.ceil(end.c / defFor(n, end.o) + 3);
    const help = mine.filter(m => m !== n && spare[m.id] >= 2 && xWay(m, n) / v < L.fall + 0.4).sort((a, b) => dist(a, n) - dist(b, n)).slice(0, XT.srcs);
    if (help.reduce((s, m) => s + spare[m.id], 0) >= short) {
      let rem = short; for (const m of help) { if (rem <= 0) break; const k = Math.min(spare[m.id], rem); xSend(m, n, k, p, 0, 0); rem -= k; calc(m); }
      calc(n);
    } else if (L.fall < 0.9 && n.count - X.out[n.id] > 6) {
      const to = near(n).filter(m => m.owner === p && !(look.get(m) || {}).fall).sort((a, b) => a.count / capOf(a) - b.count / capOf(b))[0];
      if (to) { xSend(n, to, n.count - X.out[n.id], p, 0, 0); calc(to); }
    }
  }

  // 2) Angreifen: Ertrag gegen Kosten und Zeit abwägen, bestes Ziel zuerst, danach neu rechnen
  const goals = land ? [...new Set(mine.flatMap(n => n.c.nb))].map(i => N[i]).filter(t => !ally(t.owner, p)) : N.filter(t => !ally(t.owner, p));
  const size = countNodes(), lead = Math.max(...S.foes.concat(S.humans).map(o => size[o]));
  // Lässt sich das Ziel danach halten? Fremde und eigene Truppen in der Nähe, nach Anmarschzeit gewichtet
  const zone = t => {
    if (t.zt === S.time && t.zp === p) return t; t.zt = S.time; t.zp = p;
    const f = {}; let e = 0, w = 0;
    for (const m of land ? near(t) : N) {
      if (!m.owner || m === t) continue;
      const k = clamp(1.4 - xWay(m, t) / speedOf(m.owner) / XT.reach, 0, 1); if (!k) continue;
      if (m.owner === p) w += k * m.count; else if (!ally(m.owner, p)) e = Math.max(e, f[m.owner] = (f[m.owner] || 0) + k * Math.max(0, m.count - 2));
    }
    t.ze = e; t.zw = w; return t;
  };
  const plan = t => {
    const own = ally(t.owner, p); if (inGrace(p, t)) return null;
    zone(t);
    let src;
    if (land) {                          // eigene Gebiete bis drei Schritte hinter dem Ziel
      const seen = new Set([t.id]); let q = [t]; src = [];
      for (let h = 0; h < XT.hops && q.length; h++) { const nx = []; for (const a of q) for (const i of a.c.nb) if (!seen.has(i)) { seen.add(i); if (N[i].owner === p) { nx.push(N[i]); src.push(N[i]); } } q = nx; }
    } else src = mine;
    const l = src.filter(s => spare[s.id] >= 2).map(s => ({ s, a: spare[s.id], d: xWay(s, t) })).sort((a, b) => a.d - b.d).slice(0, XT.srcs);
    // Bewertung für die Ankunft zum Zeitpunkt T; ohne T: so früh wie möglich
    const rate = T => {
      let sum = 0, need = 0, eta = 0, full = 0; const use = [];
      for (let i = 0; i < l.length; i++) {
        const o = l[i]; if (T && o.d / v + Math.min(o.a, 12) / 50 > T) break;
        use.push(o); sum += o.a; if (o.s.count > capOf(o.s) * 0.9) full += o.a;
        eta = T || Math.max(eta, o.d / v + o.a / 50);
        if (!T && sum < t.count * 0.8 && i < l.length - 1 && !(X.ev[t.id] || []).length) continue;
        if (!T || !need) { need = xNeed(t, p, eta); if (!need) return null; if (T) need += 1; if (t.owner && !T) { const ve = speedOf(t.owner); for (const m of near(t)) if (m.owner === t.owner && xWay(m, t) / ve < eta) need += m.count * XT.back; } need = Math.ceil(need); }
        if (sum < need) continue;
        const more = Math.min(sum - need, t.ze / defFor(t, p) * XT.extra), left = 2 + more + Math.max(0, t.zw - need) * 0.8, q = t.ze / defFor(t, p) / left; need = Math.ceil(need + more);
        let gain = (t.prod * me.prod + SIZES[t.size].val * 0.12) * (0.75 + 0.25 * me.rich);
        const from = T ? xRun(t, p, T).o : t.owner;
        if (from) gain *= XT.foe * (0.8 + 0.2 * me.war) * (isHuman(from) !== isHuman(p) ? D.playerFocus : 1) * (size[from] <= 2 ? 1.35 : 1) * (size[from] === lead ? 1.1 : 1) * (me.grudge && S.hitBy[p] === from ? 1.3 : 1);
        if (land) gain *= 1 + 0.06 * t.c.nb.filter(j => N[j].owner === p).length;   // zusammenhängende Reiche sind leichter zu halten
        gain /= 1 + q * q * XT.hold;
        return { t, use, need, T, score: gain / (need * (1 - 0.35 * full / sum) + 4 + XT.eta * eta) };
      }
      return null;
    };
    let best = own ? null : rate(0);
    // Abstauben: kurz nach einem fremden Angriff ankommen, wenn der Sieger geschwächt dasteht
    { let last = -1; for (const e of (X.ev[t.id] || []).slice()) if (!e.plan && !ally(e.o, p) && e.t > last) { last = e.t + 0.3; const b = rate(last); if (b && (!best || b.score > best.score)) best = b; } }
    return best;
  };
  for (const n of mine) if (look.get(n).fall) goals.push(n);   // verlorene Basis gleich danach zurückholen
  let list = goals.map(plan).filter(Boolean), acts = XT.acts + Math.floor(mine.length / 25);
  while (acts-- > 0 && list.length) {
    let b = list[0]; for (const x of list) if (x.score > b.score) b = x;
    let rem = b.need, id = ++xId; const go = [];
    for (const o of b.use.sort((x, y) => (y.s.count / capOf(y.s) - x.s.count / capOf(x.s)) * 200 + x.d - y.d)) { if (rem <= 0) break; const k = Math.min(o.a, rem); go.push([o, k]); rem -= k; }
    const T = b.T || Math.max(...go.map(([o, k]) => o.d / v + k / 50));
    for (const [o, k] of go) { xSend(o.s, b.t, k, p, T - o.d / v - k / 50, go.length > 1 || b.T ? id : 0); calc(o.s); }
    const hit = new Set(go.map(([o]) => o.s));
    list = list.filter(x => x !== b).map(x => (x.use.some(o => hit.has(o.s)) ? plan(x.t) : x)).filter(Boolean);
  }

  // 3) Hinterland leeren: Truppen dorthin, wo der Druck am größten ist
  if (land) {
    const depth = new Int16Array(N.length).fill(-1); let q = mine.filter(n => n.c.nb.some(i => !ally(N[i].owner, p)));
    q.forEach(n => { depth[n.id] = 0; });
    for (let d = 1; q.length; d++) { const nx = []; for (const n of q) for (const i of n.c.nb) if (N[i].owner === p && depth[i] < 0) { depth[i] = d; nx.push(N[i]); } q = nx; }
    for (const n of mine) {
      if (depth[n.id] < 1 || n.count - X.out[n.id] < Math.max(6, capOf(n) * XT.push)) continue;
      let to = null, best = -1;
      for (const i of n.c.nb) { const m = N[i]; if (m.owner !== p || depth[i] >= depth[n.id]) continue; const r = look.get(m), room = capOf(m) * 1.05 - r.c; if (room < 4) continue; const s = room / capOf(m) + (depth[i] ? 0 : (m.xq || 0) / 60); if (s > best) { best = s; to = m; } }
      if (to) { xSend(n, to, Math.min(n.count - X.out[n.id], capOf(to) * 1.1 - look.get(to).c), p, 0, 0); calc(to); calc(n); }
    }
  } else if (mine.length > 1) {
    const foe = N.filter(n => n.owner && !ally(n.owner, p)); if (!foe.length) return;
    const fd = n => Math.min(...foe.map(h => dist(h, n)));
    for (const n of mine) {
      if (n.count - X.out[n.id] < capOf(n) * 0.9) continue;
      const to = mine.filter(m => m !== n && capOf(m) - look.get(m).c > 8 && (fd(m) < fd(n) || m.cap > n.cap)).sort((a, b) => fd(a) + dist(a, n) * 0.4 - fd(b) - dist(b, n) * 0.4)[0];
      if (to) { xSend(n, to, Math.min(spare[n.id], capOf(to) - look.get(to).c), p, 0, 0); calc(to); calc(n); }
    }
  }
}

// ---------- Bildschirm und Ansichten ----------
// Normalerweise eine Ansicht. Am selben Gerät hat jede Person ihre eigene mit eigener Kamera.
const cv = $('c'), ctx = cv.getContext('2d'), probe = $('probe');
let dpr = 1, SW = 0, SH = 0, safe = { t: 0, b: 0, l: 0, r: 0 };
let VIEWS = [], V = null;
const split = () => VIEWS.length > 1;
const isLocal = o => !S.demo && VIEWS.some(v => v.me === o);
function newView(me) {
  return { me, x: 0, y: 0, w: 1, h: 1, rot: false, top: 66, bot: 34, cam: { x: 0, y: 0, z: 0.5, vx: 0, vy: 0, anim: null }, zDef: 0.5, zMin: 0.2, zMax: 1.2, zFit: 0.2,
    drag: null, tap: [], lastTap: null, pan: null, pinch: null, ptrs: new Map(), danger: [], edge: [], shake: 0, bar: null, layer: { cv: document.createElement('canvas'), ok: false } };
}

function resize() {
  dpr = Math.min(3, window.devicePixelRatio || 1);
  SW = window.innerWidth; SH = window.innerHeight;
  cv.width = Math.round(SW * dpr); cv.height = Math.round(SH * dpr);
  const cs = getComputedStyle(probe);
  safe = { t: parseFloat(cs.paddingTop) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0, r: parseFloat(cs.paddingRight) || 0 };
  layoutViews();
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 200));

function layoutViews() {
  const n = VIEWS.length, tall = SH >= SW, hw = Math.floor(SW / 2), hh = Math.floor(SH / 2);
  const put = (v, x, y, w, h, rot) => Object.assign(v, { x, y, w, h, rot });
  if (n === 1) put(VIEWS[0], 0, 0, SW, SH, false);
  else if (n === 2 && tall) { put(VIEWS[0], 0, hh, SW, SH - hh, false); put(VIEWS[1], 0, 0, SW, hh, CFG.face !== false); }
  else if (n === 2) { put(VIEWS[0], 0, 0, hw, SH, false); put(VIEWS[1], hw, 0, SW - hw, SH, false); }
  else if (n > 2) {
    put(VIEWS[0], 0, hh, hw, SH - hh, false); put(VIEWS[1], hw, hh, SW - hw, SH - hh, false);
    if (n === 3) put(VIEWS[2], 0, 0, SW, hh, CFG.face !== false);
    else { put(VIEWS[2], 0, 0, hw, hh, CFG.face !== false); put(VIEWS[3], hw, 0, SW - hw, hh, CFG.face !== false); }
  }
  for (const v of VIEWS) {
    if (n === 1) { v.top = safe.t + 66; v.bot = safe.b + 34; }
    else {
      const up = v.y === 0 ? safe.t : 0, down = v.y + v.h >= SH - 1 ? safe.b : 0;
      v.top = 52 + (v.rot ? down : up); v.bot = 30 + (v.rot ? up : down);
    }
    viewLimits(v);
  }
  document.body.classList.toggle('split', n > 1);
}

function viewLimits(v) {
  if (!GEO) return;
  const mg = S.land ? clamp(GEO.w * 0.056, 150, 360) : 120, m = Math.min(v.w, v.h * 0.6);
  v.zFit = Math.min(v.w / (GEO.w + mg), (v.h - v.top - v.bot) / (GEO.h + mg));
  v.zDef = Math.max(v.zFit, (S.land ? 0.696 : 0.476) * Math.sqrt(m / 390));
  v.zMin = Math.min(v.zFit, v.zDef * 0.9);
  v.zMax = v.zDef * 2.2;
  v.layer.ok = false;
  clampCam(v);
}
function clampCam(v) {
  const c = v.cam; c.z = clamp(c.z, v.zMin, v.zMax);
  const hw = v.w / 2 / c.z, hh = v.h / 2 / c.z, top = v.top / c.z, bot = v.bot / c.z, mx = S.land ? 180 : 60;
  if (GEO.w + 2 * mx <= 2 * hw) c.x = GEO.w / 2; else c.x = clamp(c.x, hw - mx, GEO.w + mx - hw);
  const lo = hh - top - mx, hi = GEO.h + mx + bot - hh;
  if (lo >= hi) c.y = GEO.h / 2 - (top - bot) / 2; else c.y = clamp(c.y, lo, hi);
}
// Umrechnung zwischen Welt und Ansicht (V ist die gerade bearbeitete Ansicht)
const toScreen = (p, v = V) => ({ x: (p.x - v.cam.x) * v.cam.z + v.w / 2, y: (p.y - v.cam.y) * v.cam.z + v.h / 2 });
const toWorld = (x, y, v = V) => ({ x: (x - v.w / 2) / v.cam.z + v.cam.x, y: (y - v.h / 2) / v.cam.z + v.cam.y });
function zoomAt(v, x, y, z) {
  const w = toWorld(x, y, v); v.cam.z = clamp(z, v.zMin, v.zMax);
  v.cam.x = w.x - (x - v.w / 2) / v.cam.z; v.cam.y = w.y - (y - v.h / 2) / v.cam.z; clampCam(v);
}
// Ansichten für die laufende Partie anlegen und auf die eigene Startbasis richten
function openViews(owners) {
  VIEWS = owners.map(newView); V = VIEWS[0]; layoutViews();
  for (const v of VIEWS) {
    const mine = S.nodes.filter(n => n.owner === v.me), me = mine.reduce((a, b) => (b.count > a.count ? b : a), mine[0] || S.nodes[0]);
    Object.assign(v.cam, { z: v.zDef, x: me.x, y: S.land ? me.y : me.y - 90 / v.zDef }); clampCam(v);
  }
}

// ---------- Karte zeichnen ----------
// Die Karte wird als Vektorgrafik in Bildschirmauflösung gezeichnet und zwischengespeichert. Neu gezeichnet wird nur,
// wenn sich Zoom oder Besitzer ändern oder der Ausschnitt nicht mehr reicht.
let ownSig = '';
const patterns = {};
function hatch(g, key, col, size, lw, flip) {
  const k = key + col;
  if (!patterns[k]) {
    const s = 4, c = document.createElement('canvas'); c.width = c.height = size * s;
    const q = c.getContext('2d'); q.strokeStyle = col; q.lineWidth = lw * s; q.lineCap = 'square'; q.beginPath();
    for (const d of [-1, 0, 1]) { if (flip) { q.moveTo((d - 0.5) * size * s, -0.5 * size * s); q.lineTo((d + 1.5) * size * s, 1.5 * size * s); } else { q.moveTo((d + 1.5) * size * s, -0.5 * size * s); q.lineTo((d - 0.5) * size * s, 1.5 * size * s); } }
    q.stroke(); patterns[k] = c;
  }
  const p = g.createPattern(patterns[k], 'repeat'); p.setTransform(new DOMMatrix().scale(1 / 4)); return p;
}

function drawDeco(g, d) {
  const { x, y, s, kind } = d;
  g.save(); g.translate(x, y); g.scale(s, s); g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = INK; g.lineWidth = 3;
  if (kind === 0) {
    g.beginPath(); g.moveTo(-20, 12); g.lineTo(-1, -20); g.lineTo(18, 12); g.closePath(); g.fillStyle = '#cfcac0'; g.fill(); g.stroke();
    g.beginPath(); g.moveTo(-9, -6.5); g.lineTo(-1, -20); g.lineTo(7, -6.5); g.lineTo(2, -3); g.lineTo(-2, -8); g.lineTo(-5, -3); g.closePath(); g.fillStyle = '#fff'; g.fill(); g.stroke();
  } else if (kind === 1) {
    g.beginPath(); g.moveTo(0, 4); g.lineTo(0, 12); g.stroke();
    g.beginPath(); g.moveTo(-9, 5); g.lineTo(0, -15); g.lineTo(9, 5); g.closePath(); g.fillStyle = GEO.fantasy.pal.tree; g.fill(); g.stroke();
  } else {
    g.strokeStyle = 'rgba(17,17,17,.38)'; g.lineWidth = 3.5;
    for (const k of [0, 11]) { g.beginPath(); g.moveTo(-18 + k, k); g.quadraticCurveTo(-12 + k, -7 + k, -6 + k, k); g.quadraticCurveTo(k, 7 + k, 6 + k, k); g.quadraticCurveTo(12 + k, -7 + k, 18 + k, k); g.stroke(); }
  }
  g.restore();
}

// v: Ausschnitt [x0, y0, x1, y1] in der Welt, z: Zoom
function paintMap(g, v, z) {
  const px = 1 / z, hit = b => b[2] > v[0] - 30 && b[0] < v[2] && b[3] > v[1] - 30 && b[1] < v[3], F = GEO.fantasy, w = v[2] - v[0], h = v[3] - v[1];
  g.lineJoin = 'round'; g.lineCap = 'round';
  if (F) {
    g.fillStyle = F.pal.deep; g.fillRect(v[0], v[1], w, h);
    g.fillStyle = hatch(g, 'sea', 'rgba(17,17,17,.10)', 26, 4, false); g.fillRect(v[0], v[1], w, h);
    for (const d of F.deco) if (d.kind === 2) drawDeco(g, d);
    g.fillStyle = F.pal.water; g.fill(F.water, 'evenodd'); g.fillStyle = F.pal.shore; g.fill(F.shore, 'evenodd');
  } else {
    g.fillStyle = '#c4eef6'; g.fillRect(v[0], v[1], w, h);
    let sp = 25; while (sp * z < 16) sp *= 2;
    const ds = 1.5 * px; g.fillStyle = 'rgba(17,17,17,.2)'; g.beginPath();
    for (let x = Math.floor(v[0] / sp) * sp; x < v[2]; x += sp) for (let y = Math.floor(v[1] / sp) * sp; y < v[3]; y += sp) g.rect(x, y, ds, ds);
    g.fill();
  }
  const see = S.nodes.filter(n => hit(n.c.b)), sh = F ? 9 : Math.max(14, 4 * px);
  if (GEO.links.length) {                // Seewege
    g.save(); g.setLineDash([Math.max(12, 5 * px), Math.max(12, 5 * px)]); g.lineCap = 'butt'; g.strokeStyle = 'rgba(17,17,17,.55)'; g.lineWidth = Math.max(4, 1.4 * px); g.beginPath();
    for (const [i, j] of GEO.links) { g.moveTo(GEO.c[i].x, GEO.c[i].y); g.lineTo(GEO.c[j].x, GEO.c[j].y); }
    g.stroke(); g.restore();
  }
  g.save(); g.translate(sh, sh); g.fillStyle = INK; for (const n of see) g.fill(n.c.path, 'evenodd'); g.restore();
  for (const n of see) { g.fillStyle = GEO.fills[n.c.tone][n.owner]; g.fill(n.c.path, 'evenodd'); }
  if (F) {
    g.fillStyle = F.pal.up; g.fill(F.up1, 'evenodd'); g.fill(F.up2, 'evenodd');
    g.fillStyle = hatch(g, 'up', 'rgba(17,17,17,.09)', 20, 3, true); g.fill(F.up2, 'evenodd');
    g.strokeStyle = 'rgba(17,17,17,.13)'; g.lineWidth = 2; g.stroke(F.up1); g.stroke(F.up2);
  }
  g.strokeStyle = INK;
  for (let pass = 0; pass < 2; pass++) for (const a of GEO.arcs) {
    if (a.a < 0 || !hit(a.b)) continue;
    const p = S.nodes[a.a], q = a.z < 0 ? null : S.nodes[a.z];
    const strong = !q || p.owner !== q.owner, state = q && p.c.group >= 0 && p.c.group !== q.c.group;
    if ((strong || state) !== (pass === 1)) continue;
    g.globalAlpha = pass ? 1 : 0.45;
    g.lineWidth = !q ? Math.max(5, 1.6 * px) : strong ? Math.max(5, 1.1 * px) : state ? Math.max(3.2, 0.9 * px) : Math.max(F ? 3 : 1.8, 0.4 * px);
    g.stroke(a.path);
  }
  g.globalAlpha = 1;
  if (F) for (const d of F.deco) if (d.kind !== 2 && d.x > v[0] - 30 && d.x < v[2] + 30 && d.y > v[1] - 30 && d.y < v[3] + 30) drawDeco(g, d);
  if (z >= (F ? 0.36 : 0.4)) {           // Namen unter den Basen
    const fs = (F ? 12 : 11) * px;
    g.font = `800 ${fs}px -apple-system, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 3 * px; g.strokeStyle = '#fff'; g.fillStyle = INK;
    for (const n of see) {
      const c = n.c; if (!c.tw) c.tw = g.measureText(c.name).width / fs;
      if (c.tw * fs > c.inr * 2.6 && z < V.zMax * 0.8) continue;           // passt erst bei größerem Zoom
      const y = n.y + n.r + (n.size === 2 ? 25 : 15) * GEO.f + fs * 0.75 + (F ? 4 : 0);
      g.strokeText(c.name, n.x, y); g.fillText(c.name, n.x, y);
    }
  }
}

function blitMap(v) {
  const L = v.layer, c = v.cam, now = performance.now(), mx = v.w * 0.18, my = v.h * 0.14, hw = v.w / 2 / c.z, hh = v.h / 2 / c.z;
  const same = L.ok && Math.abs(c.z / L.z - 1) < 1e-4, still = L.cx === c.x && L.cy === c.y && L.cz === c.z;
  L.cx = c.x; L.cy = c.y; L.cz = c.z;
  let need = !L.ok || L.geo !== GEO || c.x - hw < L.x - L.hw || c.x + hw > L.x + L.hw || c.y - hh < L.y - L.hh || c.y + hh > L.y + L.hh;
  if (!need && L.sig !== ownSig && now - L.t > Math.max(60, L.cost * 3)) need = true;
  if (!need && !same && (still || now - L.t > Math.max(70, L.cost * 4))) need = true;
  if (need) {
    const t0 = performance.now(), W = v.w + 2 * mx, H = v.h + 2 * my, d = Math.min(dpr, Math.sqrt(12e6 / (W * H)));
    const pw = Math.round(W * d), ph = Math.round(H * d);
    if (L.cv.width !== pw || L.cv.height !== ph) { L.cv.width = pw; L.cv.height = ph; L.g = L.cv.getContext('2d'); }
    const g = L.g; g.setTransform(d * c.z, 0, 0, d * c.z, d * (W / 2 - c.x * c.z), d * (H / 2 - c.y * c.z));
    Object.assign(L, { ok: true, geo: GEO, sig: ownSig, x: c.x, y: c.y, z: c.z, hw: W / 2 / c.z, hh: H / 2 / c.z, t: now, W, H });
    paintMap(g, [c.x - L.hw, c.y - L.hh, c.x + L.hw, c.y + L.hh], c.z);
    L.cost = performance.now() - t0;
  }
  const r = c.z / L.z, snap = q => Math.round(q * dpr) / dpr;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(L.cv, snap((L.x - c.x) * c.z + v.w / 2 - L.W * r / 2), snap((L.y - c.y) * c.z + v.h / 2 - L.H * r / 2), L.W * r, L.H * r);
}

// ---------- Basen, Truppen, Anzeigen ----------
function ring(x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); }
function highlight(n) {                  // gelber Auswahlring mit schwarzem Rand
  const f = GEO.f;
  ring(n.x, n.y, n.r + 17 * f); ctx.strokeStyle = INK; ctx.lineWidth = 12 * f; ctx.stroke(); ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 6 * f; ctx.stroke();
}
function setBase(v) {
  if (v.rot) ctx.setTransform(-dpr, 0, 0, -dpr, (v.x + v.w) * dpr, (v.y + v.h) * dpr); else ctx.setTransform(dpr, 0, 0, dpr, v.x * dpr, v.y * dpr);
}
const basesOn = v => !S.land || v.cam.z >= Z_PLAY || v.cam.z >= v.zDef * 0.6;

function drawView(v) {
  V = v; ctx.save(); setBase(v); ctx.beginPath(); ctx.rect(0, 0, v.w, v.h); ctx.clip();
  const z = v.cam.z, f = GEO.f, bases = basesOn(v), t = performance.now();
  if (v.shake > 0) ctx.translate(v.shake * 5 * Math.sin(t / 16), v.shake * 4 * Math.cos(t / 13));   // kurzes Wackeln bei Verlust
  blitMap(v);
  ctx.save(); ctx.transform(z, 0, 0, z, v.w / 2 - v.cam.x * z, v.h / 2 - v.cam.y * z);
  const a0 = toWorld(0, 0), a1 = toWorld(v.w, v.h), vis = o => o.x > a0.x - 90 && o.x < a1.x + 90 && o.y > a0.y - 90 && o.y < a1.y + 90;
  const nodes = bases ? S.nodes.filter(vis) : [], sel = v.drag ? v.drag.sel : v.tap, tgt = v.drag ? hitNode(v.drag.p) : null;
  if (v.drag) {                          // Ziehlinien
    if (tgt && !sel.includes(tgt)) {
      ctx.lineJoin = 'round'; ctx.strokeStyle = INK; ctx.lineWidth = 11; ctx.stroke(tgt.c.path); ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 5; ctx.stroke(tgt.c.path);
    }
    ctx.lineCap = 'butt'; ctx.setLineDash([18 * f, 12 * f]); ctx.lineDashOffset = calm ? 0 : -t / 14 * f % (30 * f);
    for (const s of sel) {
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(tgt ? tgt.x : v.drag.p.x, tgt ? tgt.y : v.drag.p.y);
      ctx.strokeStyle = INK; ctx.lineWidth = 11 * f; ctx.stroke(); ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 5 * f; ctx.stroke();
    }
    ctx.setLineDash([]); ctx.lineDashOffset = 0;
  }
  ctx.fillStyle = INK; ctx.beginPath();  // harte Schatten
  for (const n of nodes) { ctx.moveTo(n.x + 7 * f + n.r + 2 * f, n.y + 8 * f); ctx.arc(n.x + 7 * f, n.y + 8 * f, n.r + 2 * f, 0, Math.PI * 2); }
  ctx.fill();
  if (bases) { if (tgt && !(sel.length === 1 && sel[0] === tgt)) highlight(tgt); for (const n of sel) highlight(n); }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  for (const n of nodes) drawBase(n, z, f);
  const ur = UNIT_R * (S.land ? 0.8 : 1);
  for (let o = 1; o < COLORS.length; o++) {   // Truppen
    ctx.beginPath(); let any = false;
    for (const u of S.units) {
      if (u.o !== o || !vis(u)) continue;
      any = true;
      if (bases) { ctx.moveTo(u.x + ur, u.y); ctx.arc(u.x, u.y, ur, 0, Math.PI * 2); } else ctx.rect(u.x - 1 / z, u.y - 1 / z, 2 / z, 2 / z);
    }
    if (!any) continue;
    if (bases) { ctx.strokeStyle = INK; ctx.lineWidth = 3.5 * f; ctx.stroke(); ctx.fillStyle = COLORS[o]; } else ctx.fillStyle = INK;
    ctx.fill();
  }
  if (bases) drawCaptures(f);
  if (!S.demo) drawDanger(f, bases);
  drawTut(f);
  ctx.restore();
  if (!S.demo) { if (S.running) drawEdge(); drawBar(v); if (split()) drawMiniHud(v); }
  ctx.restore();
}

function drawBase(n, z, f) {
  const ps = popScale(n);
  if (ps !== 1) { ctx.save(); ctx.translate(n.x, n.y); ctx.scale(ps, ps); ctx.translate(-n.x, -n.y); }
  if (n.size === 2) { ctx.setLineDash([10 * f, 8 * f]); ring(n.x, n.y, n.r + 19 * f); ctx.strokeStyle = INK; ctx.lineWidth = 5 * f; ctx.stroke(); ctx.setLineDash([]); }
  if (n.owner > 0) {                     // Füllstand
    ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 9 * f, -Math.PI / 2, -Math.PI / 2 + Math.min(1, n.count / capOf(n)) * Math.PI * 2);
    ctx.strokeStyle = INK; ctx.lineWidth = 6 * f; ctx.lineCap = 'butt'; ctx.stroke();
  }
  ring(n.x, n.y, n.r); ctx.fillStyle = COLORS[n.owner]; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 5 * f; ctx.stroke();
  if (n.r * z >= 6.5) {
    const fs = Math.round(n.r * (S.land ? 0.86 : 0.74)), ty = n.y - n.r * 0.12, txt = String(Math.max(0, Math.floor(n.count)));
    ctx.font = `900 ${fs}px -apple-system, system-ui, sans-serif`;
    if (n.owner === 0) { ctx.fillStyle = INK; ctx.fillText(txt, n.x, ty); }
    else { ctx.strokeStyle = INK; ctx.lineWidth = fs * 0.2; ctx.strokeText(txt, n.x, ty); ctx.fillStyle = '#fff'; ctx.fillText(txt, n.x, ty); }
    const k = n.tier + 1, q = n.r * 0.15, gap = n.r * 0.08, py = n.y + n.r * (S.land ? 0.56 : 0.5), x0 = n.x - (k * q + (k - 1) * gap) / 2;
    ctx.fillStyle = INK; for (let i = 0; i < k; i++) ctx.fillRect(x0 + i * (q + gap), py - q / 2, q, q);   // Produktion
  }
  if (ps !== 1) ctx.restore();
}

function drawBar(v) {                    // Kräfteleiste: Länder zeigen den Anteil der Gebiete, Fantasiekarten die Truppen
  let str;
  if (S.land) str = countNodes(); else { str = new Array(COLORS.length).fill(0); for (const n of S.nodes) if (n.owner > 0) str[n.owner] += n.count; for (const u of S.units) str[u.o]++; }
  if (!v.bar) v.bar = str.slice();
  for (let i = 0; i < str.length; i++) { v.bar[i] += (str[i] - v.bar[i]) * 0.12; str[i] = v.bar[i] < 0.05 ? 0 : v.bar[i]; }
  const tot = str.reduce((a, b) => a + b, 0); if (tot <= 0) return;
  const bx = 16 + (split() ? 0 : safe.l), bw = v.w - 2 * bx - 3, bh = split() ? 11 : 14, by = v.h - v.bot + 34 - bh - 12 - (split() ? 8 : 0);
  ctx.fillStyle = INK; ctx.fillRect(bx + 3, by + 3, bw, bh); ctx.fillStyle = '#fff'; ctx.fillRect(bx, by, bw, bh);
  let x = bx;
  for (let o = 1; o < COLORS.length; o++) {
    if (!str[o]) continue;
    const w = bw * str[o] / tot; ctx.fillStyle = COLORS[o]; ctx.fillRect(x, by, w, bh); x += w;
    if (x < bx + bw - 1) { ctx.fillStyle = INK; ctx.fillRect(x - 1, by, 2, bh); }
  }
  ctx.strokeStyle = INK; ctx.lineWidth = 2.5; ctx.strokeRect(bx, by, bw, bh);
}

function pill(x, y, w, h, r, col) {
  const p = new Path2D(), box = (a, b) => { const q = new Path2D(); q.moveTo(a + r, b); q.arcTo(a + w, b, a + w, b + h, r); q.arcTo(a + w, b + h, a, b + h, r); q.arcTo(a, b + h, a, b, r); q.arcTo(a, b, a + w, b, r); q.closePath(); return q; };
  ctx.fillStyle = INK; ctx.fill(box(x + 3, y + 3)); p.addPath(box(x, y)); ctx.fillStyle = col; ctx.fill(p); ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.stroke(p);
}
function miniHud(v) {                     // Lage von Namensschild und Übersichtsknopf; Platz für den Pausenknopf in der Mitte lassen
  const k = countNodes()[v.me], out = !k && !S.units.some(u => u.o === v.me);
  const txt = out ? who(v.me).name + ' · ausgeschieden' : `${who(v.me).name} · ${k}/${S.nodes.length}`;
  const x = 12 + (VIEWS.length > 2 && v.w < SW && (v.rot ? v.x === 0 : v.x > 0) ? 34 : 0);
  ctx.font = '900 14px -apple-system, system-ui, sans-serif';
  const w = ctx.measureText(txt).width + 24;
  return { txt, x, w, y: v.top - 42, bx: x + w + 10, mx: v.w - 52, my: v.h - v.bot - 44 };
}
function drawMiniHud(v) {                // nur am geteilten Bildschirm
  const m = miniHud(v), y = m.y;
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; pill(m.x, y, m.w, 34, 10, COLORS[v.me]);
  ctx.lineJoin = 'round'; ctx.strokeStyle = INK; ctx.lineWidth = 3.5; ctx.strokeText(m.txt, m.x + 12, y + 18); ctx.fillStyle = '#fff'; ctx.fillText(m.txt, m.x + 12, y + 18);
  pill(m.bx, y, 34, 34, 10, '#fff');
  const x = m.bx + 8.5, q = y + 8.5; ctx.strokeStyle = INK; ctx.lineWidth = 2.8; ctx.lineCap = 'square'; ctx.beginPath();
  for (const [a, b, c, d, e, g] of [[0, 5, 0, 0, 5, 0], [12, 0, 17, 0, 17, 5], [17, 12, 17, 17, 12, 17], [5, 17, 0, 17, 0, 12]]) { ctx.moveTo(x + a, q + b); ctx.lineTo(x + c, q + d); ctx.lineTo(x + e, q + g); }
  ctx.stroke();
  if (!S.mobCd || !countNodes()[v.me]) return;
  const left = S.mob[v.me] - S.time;     // Fahne: Mobilmachung, mit Restzeit
  pill(m.mx, m.my, 38, 38, 11, left > 0 ? '#e4e1da' : '#ffd23f'); ctx.fillStyle = INK;
  if (left > 0) { ctx.font = '900 16px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(Math.ceil(left), m.mx + 19, m.my + 20); }
  else { ctx.fillRect(m.mx + 11, m.my + 8, 3, 23); ctx.fillStyle = COLORS[v.me]; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(m.mx + 14, m.my + 9); ctx.lineTo(m.mx + 29, m.my + 14); ctx.lineTo(m.mx + 14, m.my + 20); ctx.closePath(); ctx.fill(); ctx.stroke(); }
}

function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (!GEO || !VIEWS.length || !S.nodes.length) { ctx.fillStyle = '#86e1f4'; ctx.fillRect(0, 0, cv.width, cv.height); return; }
  ownSig = S.nodes.map(n => n.owner).join(',');
  for (const v of VIEWS) drawView(v);
  if (split()) {                         // Trennlinien
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = INK;
    for (const v of VIEWS) { if (v.x > 0) ctx.fillRect(v.x - 3, v.y, 6, v.h); if (v.y > 0) ctx.fillRect(v.x, v.y - 3, v.w, 6); }
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); drawBits();
}

// ---------- Kamera ----------
function updateCamera(v, dt) {
  const c = v.cam, d = v.drag;
  if (d) {                               // Rand-Scrollen, während ein Angriff gezogen wird
    const e = 36, sp = 900 / c.z * dt; let mx = 0, my = 0; V = v;
    if (d.sx < e) mx = -1; else if (d.sx > v.w - e) mx = 1;
    if (d.sy < v.top) my = -1; else if (d.sy > v.h - e - (split() ? 0 : safe.b)) my = 1;
    // erst nach kurzem Verweilen am Rand, und nicht, solange der Finger auf einer Basis liegt
    d.edgeT = (mx || my) && !hitNode(d.p, 6) ? (d.edgeT || 0) + dt : 0;
    if (d.edgeT > 0.3) { c.x += mx * sp; c.y += my * sp; clampCam(v); d.p = toWorld(d.sx, d.sy); sweep(v); }
  }
  if (!v.pan && !v.pinch && (c.vx || c.vy)) {   // Schwung nach dem Wischen
    const ox = c.x, oy = c.y; c.x += c.vx * dt; c.y += c.vy * dt; clampCam(v);
    const k = Math.exp(-5 * dt); c.vx *= k; c.vy *= k;
    if (c.x === ox) c.vx = 0; if (c.y === oy) c.vy = 0;
    if (Math.hypot(c.vx, c.vy) * c.z < 8) c.vx = c.vy = 0;
  }
  const a = c.anim;
  if (a) {                               // Kameraflug
    const k = 1 - Math.exp(-9 * dt); c.z += (a.z - c.z) * k; c.x += (a.x - c.x) * k; c.y += (a.y - c.y) * k; clampCam(v);
    if (Math.abs(a.z - c.z) < 0.002 && Math.abs(a.x - c.x) < 2 && Math.abs(a.y - c.y) < 2) c.anim = null;
    else if ((a.n = (a.n || 0) + dt) > 1.2) c.anim = null;
  }
}
function toggleOverview(v) {
  const c = v.cam; c.vx = c.vy = 0;
  if (c.z > (v.zFit + v.zDef) / 2 || v.zFit > v.zDef * 0.9 && c.z > v.zFit * 1.05) { c.anim = { z: v.zMin, x: GEO.w / 2, y: GEO.h / 2 }; return; }
  const mine = S.nodes.filter(n => n.owner === v.me);
  const n = mine.length ? mine.reduce((a, b) => (dist(a, c) <= dist(b, c) ? a : b)) : { x: GEO.w / 2, y: GEO.h / 2 };
  c.anim = { z: Math.max(v.zDef, v.zFit * 1.6), x: n.x, y: n.y };
}
// ---------- Haptik ----------
// iPhone: Safari kennt keine Vibrations-Schnittstelle. Einen Impuls gibt nur der System-Schalter (<input switch>).
//  - Echte Tipps: Spielfeld und Knöpfe liegen unter einem <label> dieses Schalters (alle iOS-Versionen ab 18).
//  - Beim Ziehen und bei Ereignissen: Schalter per Skript, das lässt iOS nur bis 26.4 zu.
// Android: navigator.vibrate mit Mustern.
const HAP = { select: 8, send: 14, mob: [20, 40, 20, 40, 60], capture: [12, 30, 18], lost: [40, 40, 40], win: [20, 60, 20, 60, 60], lose: [120, 60, 120] };
const noVibrate = !navigator.vibrate, hapLabel = $('hapLabel');
let tapTick = false;                     // soll der gerade laufende Tipp einen Impuls auslösen?
function haptic(kind, fromTap) {
  if (!CFG.haptic || S.demo && kind !== 'select') return;
  if (!noVibrate) { try { navigator.vibrate(HAP[kind]); } catch (e) {} return; }
  if (fromTap) { tapTick = true; return; }
  if (navigator.userActivation && !navigator.userActivation.isActive) return;
  hapLabel.click();
}

// ---------- Ton ----------
let AC = null, master = null;
const lastSnd = {};
function unlockAudio() {
  if (!CFG.sound) return;
  if (!AC) {
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    AC = new C(); master = AC.createGain(); master.gain.value = 0.32;
    const comp = AC.createDynamicsCompressor(); master.connect(comp); comp.connect(AC.destination);
  }
  if (AC.state !== 'running') AC.resume().catch(() => {});
}
function tone(f0, f1, dur, type, vol, at) {
  const t = AC.currentTime + (at || 0), o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
}
const SOUNDS = {
  ui: () => tone(520, 700, 0.07, 'triangle', 0.35),
  select: () => tone(660, 880, 0.08, 'triangle', 0.4),
  send: () => { tone(260, 520, 0.14, 'triangle', 0.5); tone(130, 200, 0.12, 'sine', 0.4); },
  mob: () => { [392, 392, 523, 659].forEach((f, i) => tone(f, f, 0.16, 'square', 0.13, i * 0.1)); tone(110, 90, 0.5, 'sine', 0.5); },
  capture: () => { tone(523, 540, 0.11, 'triangle', 0.5); tone(784, 800, 0.16, 'triangle', 0.5, 0.07); },
  lost: () => { tone(300, 150, 0.22, 'square', 0.16); tone(150, 80, 0.25, 'sine', 0.5); },
  out: () => [392, 523, 659].forEach((f, i) => tone(f, f, 0.18, 'triangle', 0.45, i * 0.08)),
  tick: () => tone(440, 440, 0.12, 'triangle', 0.5),
  go: () => tone(880, 880, 0.35, 'triangle', 0.5),
  medal: () => [659, 784, 988, 1319].forEach((f, i) => tone(f, f, 0.2, 'triangle', 0.4, i * 0.07)),
  win: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, f, 0.24, 'triangle', 0.5, i * 0.12)),
  lose: () => [392, 330, 262, 196].forEach((f, i) => tone(f, f * 0.97, 0.32, 'triangle', 0.45, i * 0.17)),
};
function sound(k) {
  if (!CFG.sound || !AC || AC.state !== 'running') return;
  const now = performance.now(); if (now - (lastSnd[k] || 0) < 90) return;
  lastSnd[k] = now; SOUNDS[k]();
}
document.addEventListener('pointerdown', unlockAudio, true);
document.addEventListener('pointerup', unlockAudio, true);

// ---------- Porträts ----------
const FACE = [null,
  '<circle cx="14" cy="19" r="3"/><circle cx="26" cy="19" r="3"/><path d="M13 27q7 6 14 0" class="l"/>',
  '<path d="M8 12l9 5M32 12l-9 5" class="l"/><circle cx="14" cy="20" r="2.6"/><circle cx="26" cy="20" r="2.6"/><rect x="11" y="25" width="18" height="7" rx="1.5" fill="#fff" class="s"/><path d="M17 25v7M23 25v7" class="s"/>',
  '<circle cx="13.5" cy="18" r="5" fill="#fff" class="s"/><circle cx="26.5" cy="18" r="5" fill="#fff" class="s"/><path d="M18.5 18h3" class="s"/><circle cx="14" cy="18.5" r="1.8"/><circle cx="27" cy="18.5" r="1.8"/><path d="M13 27q8 6 15 -1" class="l"/>',
  '<path d="M9 12h9M22 14h9" class="l"/><circle cx="13" cy="19" r="2.4"/><circle cx="26" cy="19" r="5.5" fill="#fff" class="s"/><circle cx="26" cy="19" r="2.2"/><path d="M29 24l1 10" class="s"/><path d="M13 29h11" class="l"/>',
  '<path d="M4 13h32M13 4v9M27 4v9" class="s"/><rect x="10" y="17" width="6" height="6"/><rect x="24" y="17" width="6" height="6"/><path d="M12 30h16" class="l"/>',
  '<rect x="3" y="13" width="34" height="11"/><circle cx="14" cy="18.5" r="3" fill="#fff"/><circle cx="26" cy="18.5" r="3" fill="#fff"/><circle cx="15" cy="18.5" r="1.3"/><circle cx="27" cy="18.5" r="1.3"/><path d="M15 30q8 1 11 -3" class="l"/>',
  '<path d="M22 2l-7 9h6l-4 8" class="l w"/><path d="M8 20h8M24 20h8" class="l"/><circle cx="13" cy="22.5" r="2"/><circle cx="27" cy="22.5" r="2"/><path d="M12 30h12l4 -2" class="l"/>',
  '<path d="M7 14q0-9 13-9t13 9z" fill="#ffd23f" class="s"/><path d="M4 14h32" class="l"/><circle cx="14" cy="20.5" r="2.5"/><circle cx="26" cy="20.5" r="2.5"/><path d="M12 28q8 5 16 0" class="l"/>',
  '<path d="M9 14l8 3M31 14l-8 3" class="l"/><circle cx="14" cy="21" r="2.6"/><path d="M23 18l6 6M29 18l-6 6" class="l"/><path d="M12 32q8 -7 16 0" class="l"/>',
];
// Menschen bekommen das Lächeln, Gegner ihr eigenes Gesicht. Farben und Strichstärken stehen im Stylesheet der Seite.
const face = (o, human) => `<svg class="face" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" aria-hidden="true"><rect x="1.5" y="1.5" width="37" height="37" rx="9" fill="${COLORS[o]}" class="s"/>${FACE[human ? 1 : o]}</svg>`;

// ---------- Effekte ----------
const FX = { list: [], bits: [], pop: new Map() };
const bitColors = ['#ffd23f', '#ff5fa2', '#3d7bff', '#2ed47a', '#ff4d4d', '#ffffff'];
function resetFx() { FX.list = []; FX.bits = []; FX.pop.clear(); }

function onCapture(n, old) {
  const a = S.stat[n.owner], b = S.stat[old];
  if (a) { a.won++; if (n.size === 2) a.fort++; } if (b) b.lost++;
  const seen = VIEWS.some(v => { const s = toScreen(n, v); return s.x > -40 && s.x < v.w + 40 && s.y > -40 && s.y < v.h + 40 && basesOn(v); });
  if (seen && FX.list.length < 40) { FX.pop.set(n, 0); FX.list.push({ n, t: 0, col: COLORS[n.owner], a: Math.random() * 6 }); }
  if (isLocal(n.owner)) { sound('capture'); haptic('capture'); }
  else if (isLocal(old)) { sound('lost'); haptic('lost'); if (!calm) for (const v of VIEWS) if (v.me === old && seen) v.shake = 1; }
}
let mobSaid = -99;
function mobFx(p, front) {               // eigene Grenze leuchtet auf; vor angrenzenden Gegnern wird gewarnt
  if (S.demo) return;
  if (isLocal(p)) {
    for (const n of front) if (FX.list.length < 60) { FX.pop.set(n, 0); FX.list.push({ n, t: 0, col: COLORS[p], a: Math.random() * 6 }); }
    sound('mob'); haptic('mob');
  } else if (!split() && (S.time - mobSaid > 12 || S.time < mobSaid) && VIEWS.some(v => front.some(n => n.c.nb.some(i => S.nodes[i].owner === v.me)))) {
    mobSaid = S.time; toast(face(p, isHuman(p)) + `<span><b>${esc(who(p).name)}</b> macht an deiner Grenze mobil!</span>`, 2600, true);
  }
}
function confetti() {
  if (calm) return;
  for (let i = 0; i < 130; i++) FX.bits.push({ x: SW / 2 + (Math.random() - 0.5) * SW * 0.5, y: SH * 0.42, vx: (Math.random() - 0.5) * 1.6 * Math.max(390, SW * 0.8), vy: -260 - Math.random() * 520,
    r: Math.random() * 6, vr: (Math.random() - 0.5) * 14, s: 7 + Math.random() * 7, c: bitColors[i % bitColors.length] });
}
function updateFx(dt) {
  for (const e of FX.list) e.t += dt * 1.9;
  FX.list = FX.list.filter(e => e.t < 1);
  for (const [n, t] of FX.pop) if (t > 1) FX.pop.delete(n); else FX.pop.set(n, t + dt * 2.6);
  for (const b of FX.bits) { b.vy += 900 * dt; b.vx *= 1 - 0.8 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.r += b.vr * dt; }
  FX.bits = FX.bits.filter(b => b.y < SH + 30);
  for (const v of VIEWS) v.shake = Math.max(0, v.shake - dt * 4);
}
// Federnder Größensprung nach einer Eroberung
const popScale = n => { const t = FX.pop.get(n); return t === undefined || calm ? 1 : 1 + 0.38 * Math.exp(-4.5 * t) * Math.cos(t * 13); };

function drawCaptures(f) {
  for (const { n, t, col, a } of FX.list) {
    const q = 1 - (1 - t) ** 3;
    ring(n.x, n.y, n.r + 100 * f * q); ctx.globalAlpha = 1 - t;
    ctx.strokeStyle = INK; ctx.lineWidth = 13 * f * (1 - t) + 1; ctx.stroke(); ctx.strokeStyle = col; ctx.lineWidth = 7 * f * (1 - t) + 0.5; ctx.stroke();
    ctx.globalAlpha = 1;
    if (calm) continue;
    for (let i = 0; i < 8; i++) {
      const w = a + i * Math.PI / 4, d = n.r + 85 * f * q, s = 13 * f * (1 - t);
      ctx.save(); ctx.translate(n.x + Math.cos(w) * d, n.y + Math.sin(w) * d); ctx.rotate(w + t * 4);
      ctx.fillStyle = i % 2 ? '#ffd23f' : col; ctx.strokeStyle = INK; ctx.lineWidth = 2.5 * f;
      ctx.fillRect(-s / 2, -s / 2, s, s); ctx.strokeRect(-s / 2, -s / 2, s, s); ctx.restore();
    }
  }
}
function drawBits() {
  for (const b of FX.bits) {
    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.r); ctx.fillStyle = b.c; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.fillRect(-b.s / 2, -b.s / 2, b.s, b.s); ctx.strokeRect(-b.s / 2, -b.s / 2, b.s, b.s); ctx.restore();
  }
}

// ---------- Warnungen, Verlauf, ausgeschiedene Parteien ----------
const WATCH = { t: 0, alive: new Set() };
function beginStats(sv) {
  S.stat = {}; for (const o of S.humans) S.stat[o] = Object.assign({ won: 0, lost: 0, sent: 0, fort: 0, big: 0 }, sv && sv.st && sv.st[o]);
  S.hist = (sv && sv.h) || [countNodes()]; S.histStep = (sv && sv.hs) || 2; S.histT = S.time + S.histStep;
  WATCH.t = 0; WATCH.alive = aliveOwners();
}
function watch(dt) {
  if ((WATCH.t -= dt) > 0) return;
  WATCH.t = 0.3;
  const foe = new Map(), add = (o, n, k) => { if (n.owner && !ally(o, n.owner)) foe.set(n, (foe.get(n) || 0) + k); };
  for (const u of S.units) add(u.o, u.tg, 1);
  for (const o of S.orders) add(o.owner, o.dst, o.left);
  for (const v of VIEWS) v.danger = [...foe].filter(([n, k]) => n.owner === v.me && k / defOf(n) > n.count * 0.75).map(e => e[0]);
  const alive = aliveOwners();
  for (const o of WATCH.alive) if (!alive.has(o) && !isLocal(o)) { toast(face(o, isHuman(o)) + `<span><b>${esc(who(o).name)}</b> ist besiegt!</span>`, 3200, true); sound('out'); }
  WATCH.alive = alive;
  if (S.time >= S.histT) {
    S.hist.push(countNodes()); S.histT = S.time + S.histStep;
    if (S.hist.length > 160) { S.hist = S.hist.filter((_, i) => i % 2 === 0); S.histStep *= 2; }
  }
}
function drawDanger(f, bases) {          // Ausrufezeichen an bedrohten Basen im Bild
  const v = V, pulse = 1 + (calm ? 0 : 0.12 * Math.sin(performance.now() / 110)); v.edge = [];
  for (const n of v.danger) {
    if (n.owner !== v.me) continue;
    const s = toScreen(n), top = v.top + 8, bot = v.h - v.bot - 14;
    if (s.x > 0 && s.x < v.w && s.y > top - 20 && s.y < bot + 20) {
      if (!bases) continue;
      const r = 21 * f * pulse, x = n.x + n.r * 0.85, y = n.y - n.r * 0.95;
      ring(x, y, r); ctx.fillStyle = '#ff4d4d'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 4 * f; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = `900 ${r * 1.5}px -apple-system, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('!', x, y + r * 0.06);
    } else if (v.edge.length < 5) {
      const e = { x: clamp(s.x, 26, v.w - 26), y: clamp(s.y, top, bot), n };
      if (!v.edge.some(o => Math.hypot(o.x - e.x, o.y - e.y) < 40)) v.edge.push(e);
    }
  }
}
function drawEdge() {                    // Pfeile zu bedrohten Basen außerhalb des Bildes, antippbar
  for (const e of V.edge) {
    const s = toScreen(e.n), w = Math.atan2(s.y - e.y, s.x - e.x);
    for (const [d, c] of [[3, INK], [0, '#ff4d4d']]) {
      ctx.save(); ctx.translate(e.x + d, e.y + d); ctx.rotate(w); ctx.beginPath(); ctx.moveTo(18, 0); ctx.lineTo(-10, -14); ctx.lineTo(-4, 0); ctx.lineTo(-10, 14); ctx.closePath();
      ctx.fillStyle = c; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore();
    }
  }
}
// ---------- Eingabe ----------
// 1 Finger auf eigener Basis: Angriff ziehen. 1 Finger sonst: Karte verschieben. 2 Finger: zoomen.
// Antippen wählt eine Basis aus; ein weiteres Tippen auf ein Ziel schickt die Truppen.
const BASE_PAD = 18;
const canPlay = () => S.running && !S.paused && !S.over;
const sendPart = () => (split() || !CFG.half ? 1 : 0.5);
// Ohne "extra" zählt das ganze Gebiet als Treffer, sonst nur die Basis selbst (plus Rand in Bildpunkten).
function hitNode(p, extra) {
  const pad = (extra === undefined ? BASE_PAD : extra) / V.cam.z;
  let best = null, bd = Infinity;
  for (const n of S.nodes) { const d = Math.hypot(n.x - p.x, n.y - p.y); if (d < n.r + pad && d < bd) { best = n; bd = d; } }
  if (extra === undefined && !(best && bd < best.r + 6 / V.cam.z)) return S.nodes.find(n => inRegion(n.c, p)) || best;
  return best;
}
const hitBase = p => (basesOn(V) ? hitNode(p, S.land ? 12 : BASE_PAD) : null);
function sweep(v) {                      // beim Ziehen über weitere eigene Basen wischen
  const n = hitNode(v.drag.p, S.land ? 4 : 0);
  if (n && n.owner === v.me && !v.drag.sel.includes(n)) { v.drag.sel.push(n); sound('select'); haptic('select'); }
}
function playerSend(v, srcs, t, fromTap) {
  const part = sendPart(), ids = srcs.filter(s => s !== t && s.owner === v.me && s.count * part >= 1);
  if (!ids.length) return;
  let k = 0; for (const s of ids) k += Math.floor(s.count * part);
  const st = S.stat[v.me]; if (st) { st.sent += k; st.big = Math.max(st.big, k); }
  sound('send'); haptic('send', fromTap);
  if (S.net === 'client') Net.toHost({ t: 'ord', s: ids.map(s => s.id), d: t.id, f: part });
  else for (const s of ids) order(s, t, Math.floor(s.count * part), v.me);
}

function playerMob(v, fromTap) {
  if (!canPlay() || !S.mobCd) return;
  if (!mobReady(v.me)) { if (!split()) toast(`Mobilmachung wieder bereit in ${Math.ceil(S.mob[v.me] - S.time)} s`, 1500); return; }
  if (!mobPlan(v.me).sum) { if (!split()) toast('Im Hinterland stehen keine Truppen zum Verlegen.', 2200); return; }
  v.tap = []; haptic('mob', fromTap);
  if (S.net === 'client') Net.toHost({ t: 'mob' }); else mobilize(v.me);
}

const owner = new Map();                 // Finger -> Ansicht
const viewAt = (x, y) => VIEWS.find(v => x >= v.x && x < v.x + v.w && y >= v.y && y < v.y + v.h) || VIEWS[0];
const local = (v, e) => (v.rot ? { x: v.x + v.w - e.clientX, y: v.y + v.h - e.clientY } : { x: e.clientX - v.x, y: e.clientY - v.y });
function pinchInfo(v) { const [a, b] = [...v.ptrs.values()]; return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)) }; }

cv.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (!VIEWS.length || S.demo) return;
  try { cv.setPointerCapture(e.pointerId); } catch (_) {}
  const v = V = viewAt(e.clientX, e.clientY), q = local(v, e), c = v.cam;
  owner.set(e.pointerId, v); v.ptrs.set(e.pointerId, q); tapTick = false; c.anim = null; c.vx = c.vy = 0;
  if (v.ptrs.size === 2) { v.drag = null; v.pan = null; const pi = pinchInfo(v); v.pinch = { z0: c.z, d0: pi.d, w: toWorld(pi.mx, pi.my) }; return; }
  if (v.ptrs.size > 2) return;
  const p = toWorld(q.x, q.y), n = canPlay() ? hitBase(p) : null;
  if (n && n.owner === v.me) v.drag = { n, sel: v.tap.includes(n) ? v.tap.slice() : [n], p, sx: q.x, sy: q.y, x0: q.x, y0: q.y, moved: false, id: e.pointerId };
  else v.pan = { id: e.pointerId, moved: false, sx: q.x, sy: q.y, cx: c.x, cy: c.y, lx: q.x, ly: q.y, lt: performance.now(), vx: 0, vy: 0 };
}, { passive: false });

cv.addEventListener('pointermove', e => {
  const v = owner.get(e.pointerId); if (!v) return;
  e.preventDefault(); V = v;
  const q = local(v, e), c = v.cam; v.ptrs.set(e.pointerId, q);
  if (v.pinch && v.ptrs.size >= 2) {
    const pi = pinchInfo(v), P = v.pinch; c.z = clamp(P.z0 * pi.d / P.d0, v.zMin, v.zMax);
    c.x = P.w.x - (pi.mx - v.w / 2) / c.z; c.y = P.w.y - (pi.my - v.h / 2) / c.z; clampCam(v); return;
  }
  const d = v.drag;
  if (d && e.pointerId === d.id) {
    d.sx = q.x; d.sy = q.y; d.p = toWorld(q.x, q.y);
    if (!d.moved && Math.hypot(q.x - d.x0, q.y - d.y0) > 8) d.moved = true;
    sweep(v); return;
  }
  const pn = v.pan;
  if (pn && e.pointerId === pn.id) {
    if (!pn.moved && Math.hypot(q.x - pn.sx, q.y - pn.sy) > 8) pn.moved = true;
    c.x = pn.cx - (q.x - pn.sx) / c.z; c.y = pn.cy - (q.y - pn.sy) / c.z; clampCam(v);
    const now = performance.now(), dt = Math.max(1, now - pn.lt) / 1000;
    pn.vx = 0.7 * pn.vx - 0.3 * (q.x - pn.lx) / c.z / dt; pn.vy = 0.7 * pn.vy - 0.3 * (q.y - pn.ly) / c.z / dt;
    pn.lx = q.x; pn.ly = q.y; pn.lt = now;
  }
}, { passive: false });

function tapBase(v, n) {
  const now = performance.now(), lt = v.lastTap; v.lastTap = null;
  if (lt && lt.n === n && now - lt.t < 350) {   // Doppeltipp: alle eigenen Basen im Bild
    v.tap = S.nodes.filter(m => { if (m.owner !== v.me) return false; const q = toScreen(m); return q.x > 0 && q.x < v.w && q.y > 0 && q.y < v.h; });
    sound('select'); haptic('select', true); return;
  }
  if (v.tap.includes(n)) { v.tap = []; haptic('select', true); }
  else if (v.tap.length) { playerSend(v, v.tap, n, true); v.tap = []; }
  else { v.tap = [n]; v.lastTap = { n, t: now }; sound('select'); haptic('select', true); }
}
function tapMap(v, q) {
  const m = split() ? miniHud(v) : null;
  if (m && Math.abs(q.y - m.y - 17) < 25 && Math.abs(q.x - m.bx - 17) < 25) { toggleOverview(v); sound('ui'); haptic('select', true); return; }
  if (m && S.mobCd && Math.abs(q.x - m.mx - 19) < 27 && Math.abs(q.y - m.my - 19) < 27) { playerMob(v, true); return; }
  if (!canPlay()) return;
  const p = toWorld(q.x, q.y), ed = v.edge.find(e => Math.hypot(e.x - q.x, e.y - q.y) < 26);
  if (ed) { v.cam.anim = { z: Math.max(v.cam.z, v.zDef), x: ed.n.x, y: ed.n.y }; haptic('select', true); return; }
  if (!basesOn(v)) { v.cam.anim = { z: v.zDef, x: p.x, y: p.y }; haptic('select', true); return; }   // Übersicht: hinzoomen
  const t = hitNode(p);
  if (!v.tap.length) {                   // ohne Auswahl: Gegner vorstellen
    if (t && t.owner && t.owner !== v.me && !split()) { const w = who(t.owner); toast(face(t.owner, w.human) + `<span><b>${esc(w.name)}</b>${w.trait ? '<br>' + w.trait : ''}</span>`, 2600, true); haptic('select', true); }
    return;
  }
  if (t) playerSend(v, v.tap, t, true);
  v.tap = [];
}
function pointerEnd(e, cancelled) {
  const v = owner.get(e.pointerId); if (!v) return;
  owner.delete(e.pointerId); v.ptrs.delete(e.pointerId); V = v;
  if (v.pinch) { if (v.ptrs.size < 2) v.pinch = null; return; }
  const q = local(v, e), d = v.drag, pn = v.pan;
  if (d && e.pointerId === d.id) {
    v.drag = null;
    if (cancelled || !canPlay()) return;
    if (!d.moved) { tapBase(v, d.n); return; }
    v.tap = [];
    const t = hitNode(toWorld(q.x, q.y));
    if (t && !(d.sel.length === 1 && d.sel[0] === t)) playerSend(v, d.sel, t);
    return;
  }
  if (pn && e.pointerId === pn.id) {
    v.pan = null;
    if (!pn.moved && !cancelled) { tapMap(v, q); return; }
    if (performance.now() - pn.lt < 80) { v.cam.vx = pn.vx; v.cam.vy = pn.vy; }
  }
}
cv.addEventListener('pointerup', e => pointerEnd(e, false));
cv.addEventListener('pointercancel', e => pointerEnd(e, true));
cv.addEventListener('wheel', e => { e.preventDefault(); if (!VIEWS.length || S.demo) return; const v = viewAt(e.clientX, e.clientY), q = local(v, e); v.cam.anim = null; zoomAt(v, q.x, q.y, v.cam.z * Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
// Spielfeld: nur Tipps, die etwas auslösen, schalten den Haptik-Schalter
cv.addEventListener('click', e => { if (!tapTick) e.preventDefault(); tapTick = false; });
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('touchmove', e => { if (!e.target.closest || !e.target.closest('.overlay')) e.preventDefault(); }, { passive: false });
// ---------- Mehrspieler über das Netz ----------
// Der Gastgeber rechnet die Partie. Mitspieler schicken nur Befehle und bekommen alle Marschbefehle, zweimal pro Sekunde
// den Stand der Gebiete und alle paar Sekunden alle Truppen. Dazwischen rechnet jedes Gerät selbst weiter, dadurch läuft es flüssig.
// Die Geräte verbinden sich direkt (WebRTC); ein öffentlicher PeerJS-Server vermittelt nur den Raumcode.
const NET_PREFIX = 'bastion-' + VERSION + '-', CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ', MAX_HUMANS = 4;
const Net = {
  peer: null, code: '', guests: [], conn: null, queue: [], tQ: 0, tN: 0, tU: 0, tP: 0, last: 0, token: '', retry: 0, onState: null,
  opts() { return Object.assign({ debug: 0, config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }] } }, window.BASTION_PEER || {}); },
  put(conn, m) { try { if (conn && conn.open) conn.send(JSON.stringify(m)); } catch (e) {} },
  all(m) { for (const g of this.guests) if (g.on) this.put(g.conn, m); },
  toHost(m) { this.put(this.conn, m); },
  log(a, b, o, n) { this.queue.push(a, b, o, n); },

  // --- Gastgeber ---
  host(done, tries) {
    this.close(); this.role = 'host'; this.guests = [];
    if (!window.Peer) return done('Datei lib.js fehlt');
    const code = Array.from({ length: 4 }, () => CODE_ABC[Math.floor(Math.random() * CODE_ABC.length)]).join('');
    const peer = this.peer = new window.Peer(NET_PREFIX + code, this.opts());
    let open = false;
    peer.on('open', () => { if (!open) { open = true; this.code = code; done(null, code); } });
    peer.on('error', e => {
      if (e.type === 'unavailable-id' && (tries || 0) < 5) return this.host(done, (tries || 0) + 1);
      if (!open && this.peer === peer) { this.close(); done(netError(e)); }
    });
    peer.on('disconnected', () => { if (this.peer === peer && !peer.destroyed) setTimeout(() => { try { if (this.peer === peer && peer.disconnected) peer.reconnect(); } catch (e) {} }, 1500); });
    peer.on('connection', conn => {
      conn.on('data', d => { let m; try { m = JSON.parse(d); } catch (e) { return; } this.fromGuest(conn, m); });
      conn.on('close', () => { const g = this.guests.find(g => g.conn === conn); if (g) this.lost(g); });
    });
  },
  fromGuest(conn, m) {
    const g = this.guests.find(g => g.conn === conn);
    if (g) g.seen = performance.now();
    if (m.t === 'hi') {
      if (m.v !== VERSION) return this.put(conn, { t: 'no', why: 'Ihr habt verschiedene Versionen. Bitte beide die App neu öffnen.' });
      const old = this.guests.find(g => g.token === m.token);
      if (old) {
        old.conn = conn; old.on = true; old.seen = performance.now();
        if (S.net === 'host' && S.running) { S.ais = S.ais.filter(a => a.p !== old.o); this.sendStart(old, true); toast(face(old.o, true) + `<span><b>${esc(old.name)}</b> ist wieder da</span>`, 2500, true); }
        return lobbyChanged();
      }
      if (S.net === 'host' && S.running) return this.put(conn, { t: 'no', why: 'Die Partie läuft schon. Warte auf die nächste Runde.' });
      if (this.guests.length + 1 >= MAX_HUMANS) return this.put(conn, { t: 'no', why: 'Der Raum ist voll.' });
      const used = LOB.players.map(p => p.o), o = COLORS.map((_, i) => i).slice(1).find(i => !used.includes(i));
      const n = { conn, token: String(m.token).slice(0, 40), name: cleanName(m.name) || COLOR_NAMES[o], o, on: true, seen: performance.now() };
      this.guests.push(n); sound('out'); return lobbyChanged();
    }
    if (!g) return;
    if (m.t === 'ord' && S.net === 'host' && canPlay() && Array.isArray(m.s)) {
      const d = S.nodes[m.d], f = m.f === 0.5 ? 0.5 : 1; let k = 0;
      if (d) for (const i of m.s.slice(0, 500)) { const s = S.nodes[i]; if (s && s.owner === g.o && s !== d) { k += Math.floor(s.count * f); order(s, d, Math.floor(s.count * f), g.o); } }
      const st = S.stat[g.o]; if (st) { st.sent += k; st.big = Math.max(st.big, k); }
    } else if (m.t === 're' && S.net === 'host' && S.running) this.sendStart(g, true);
    else if (m.t === 'mob' && S.net === 'host' && canPlay()) mobilize(g.o);
    else if (m.t === 'col' && !S.running && COLORS[m.o] && m.o > 0 && !LOB.players.some(p => p.o === m.o)) { if (g.name === COLOR_NAMES[g.o]) g.name = COLOR_NAMES[m.o]; g.o = m.o; lobbyChanged(); }
    else if (m.t === 'emo') this.emote(g.o, m.e);
    else if (m.t === 'bye') this.lost(g, true);
  },
  lost(g, bye) {
    if (!g.on) return;
    g.on = false;
    if (S.net === 'host' && S.running) {   // die KI hält die Stellung, bis die Person zurück ist
      if (!S.ais.some(a => a.p === g.o)) S.ais.push({ p: g.o, t: 1 });
      toast(face(g.o, true) + `<span><b>${esc(g.name)}</b> ist weg, die KI übernimmt</span>`, 3500, true);
    } else { this.guests = this.guests.filter(x => x !== g); lobbyChanged(); }
  },
  sendStart(g, again) {
    const c = S.cfg;
    this.put(g.conn, { t: 'start', you: g.o, again: !!again, nodes: packNodes(), mob: S.mob, surge: S.surge, cfg: { map: c.map, level: c.level, round: c.round, seed: c.seed, look: c.look, humans: S.humans, names: c.names, foes: S.foes, coop: S.coop, diff: c.diff, set: c.set } });
    if (again) { this.put(g.conn, this.unitMsg()); this.put(g.conn, { t: 'pause', on: S.paused }); }
  },
  nodeMsg() { const n = []; for (const x of S.nodes) n.push(x.owner, Math.round(x.count * 10)); return { t: 'n', T: S.time, sh: S.share, n }; },
  unitMsg() { const r = Math.round, u = [], o = []; for (const x of S.units) u.push(x.o, r(x.x), r(x.y), x.tg.id); for (const x of S.orders) o.push(x.src.id, x.dst.id, x.owner, x.left); return { t: 'u', u, o }; },
  tick(dt) {                             // läuft beim Gastgeber in jedem Bild
    const now = performance.now();
    if ((this.tP += dt) > 1.5) { this.tP = 0; this.all({ t: 'ping' }); for (const g of this.guests) if (g.on && now - g.seen > 6000) this.lost(g); }
    if (S.net !== 'host' || !S.running) { this.queue.length = 0; return; }
    if ((this.tQ += dt) > 0.08 && this.queue.length) { this.tQ = 0; this.all({ t: 'o', l: this.queue }); this.queue = []; }
    if ((this.tN += dt) > 0.5) { this.tN = 0; this.all(this.nodeMsg()); }
    if ((this.tU += dt) > 3) { this.tU = 0; this.all(this.unitMsg()); }
  },
  emote(o, e) { if (!EMOTES.includes(e)) return; if (this.role === 'host') this.all({ t: 'emo', o, e }); showEmote(o, e); },

  // --- Mitspieler ---
  join(code, name, done) {
    this.close(); this.role = 'client'; this.code = code; this.name = name;
    this.token = this.token || Math.random().toString(36).slice(2) + Date.now().toString(36);
    if (!window.Peer) return done('Datei lib.js fehlt');
    const peer = this.peer = new window.Peer(this.opts());
    let ended = false;
    const end = err => { if (ended || this.peer !== peer) return; ended = true; clearTimeout(timer); if (err) this.close(); else { this.joined = true; this.retry = 0; } done(err); };
    const timer = setTimeout(() => end('Keine Verbindung. Stimmt der Code? Am besten klappt es, wenn alle im selben WLAN sind.'), 12000);
    peer.on('error', e => end(netError(e)));
    peer.on('open', () => {
      const conn = this.conn = peer.connect(NET_PREFIX + code, { reliable: true });
      conn.on('open', () => { this.last = performance.now(); this.put(conn, { t: 'hi', v: VERSION, token: this.token, name }); });
      conn.on('data', d => {
        let m; try { m = JSON.parse(d); } catch (e) { return; }
        if (this.conn !== conn) return;
        this.last = performance.now();
        if (m.t === 'no') return end(m.why);
        if (m.t === 'lobby' || m.t === 'start') end(null);
        this.fromHost(m);
      });
      conn.on('close', () => { if (this.conn === conn && ended) this.last = -1e9; });
    });
  },
  fromHost(m) {
    const cl = S.net === 'client';
    if (m.t === 'lobby') { if (cl) { S.net = null; S.running = false; } Object.assign(LOB, m.lob, { kind: 'client', me: m.you }); openLobby(); }
    else if (m.t === 'start') startClient(m);
    else if (m.t === 'emo') showEmote(m.o, m.e);
    else if (m.t === 'over') { this.leave('Der Gastgeber hat den Raum geschlossen.'); }
    else if (!cl) {                      // die Partie läuft, aber der Startbefehl fehlt: nachfordern
      if (m.t === 'n' && this.joined && performance.now() - (this.asked || -9e9) > 2000) { this.asked = performance.now(); this.toHost({ t: 're' }); }
      return;
    }
    else if (m.t === 'o') { for (let i = 0; i < m.l.length; i += 4) { const a = S.nodes[m.l[i]], b = S.nodes[m.l[i + 1]]; if (a.owner !== m.l[i + 2]) setOwner(a, m.l[i + 2]); order(a, b, m.l[i + 3], m.l[i + 2]); } }
    else if (m.t === 'n') {
      S.time = m.T; S.share = m.sh;
      S.nodes.forEach((n, i) => {
        const o = m.n[i * 2], c = m.n[i * 2 + 1] / 10;
        // kurz nach einer eigenen Berechnung nicht zurückspringen, der nächste Stand entscheidet
        if (o !== n.owner) { if (n.capT !== undefined && S.time - n.capT < 0.7) return; setOwner(n, o); n.count = c; } else n.count = Math.abs(c - n.count) > 1.5 ? c : n.count + (c - n.count) * 0.5;
      });
    } else if (m.t === 'u') {
      S.units = []; for (let i = 0; i < m.u.length; i += 4) addUnit(m.u[i], m.u[i + 1], m.u[i + 2], S.nodes[m.u[i + 3]]);
      S.orders = []; for (let i = 0; i < m.o.length; i += 4) S.orders.push({ src: S.nodes[m.o[i]], dst: S.nodes[m.o[i + 1]], owner: m.o[i + 2], left: m.o[i + 3], t: 0 });
    } else if (m.t === 'mob') { S.mob[m.o] = m.at; S.surge[m.o] = m.at - S.mobCd + MOB_SURGE; mobFx(m.o, frontOf(m.o)); }
    else if (m.t === 'pause') { S.paused = m.on; show('waitOv', m.on && !!m.by); $('waitTxt').textContent = 'Der Gastgeber hat pausiert.'; if (!m.on) stopCountdown(); }
    else if (m.t === 'end') { S.stat = m.st; S.hist = m.h; finish(m.w); }
  },
  clientTick(dt) {
    if (!this.joined) return; // erst wenn man wirklich im Raum ist
    if ((this.tP += dt) > 1.5) { this.tP = 0; this.toHost({ t: 'ping' }); }
    const gone = performance.now() - this.last;
    if (gone > 6000 && !this.retry) this.reconnect(0);
  },
  reconnect(k) {
    if (this.role !== 'client') return;
    if (k > 12) { this.retry = 0; return this.leave('Die Verbindung ist abgebrochen.'); }
    this.retry = 1; const code = this.code, name = this.name; S.paused = true;
    show('waitOv', true); $('waitTxt').textContent = 'Verbindung weg. Ich verbinde neu …';
    this.join(code, name, err => {
      if (!err) { this.retry = 0; show('waitOv', false); return; }
      this.role = 'client'; this.code = code; this.name = name; this.retryT = setTimeout(() => this.reconnect(k + 1), 3000);
    });
  },
  leave(msg) { this.close(); S.net = null; toMenu(); if (msg) toast(msg, 4500); },
  close() {
    clearTimeout(this.retryT);
    if (this.role === 'client') this.toHost({ t: 'bye' });
    const p = this.peer; this.peer = null; this.conn = null; this.role = null; this.joined = false; this.guests = []; this.queue = [];
    if (p) setTimeout(() => { try { p.destroy(); } catch (e) {} }, 150);
  },
};
function netError(e) {
  if (e.type === 'peer-unavailable') return 'Diesen Raum gibt es nicht. Stimmt der Code?';
  if (e.type === 'browser-incompatible') return 'Dieser Browser kann keine direkten Verbindungen.';
  return 'Keine Verbindung zum Vermittlungsserver. Bist du online?';
}
const cleanName = s => String(s || '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 12);
function setOwner(n, o) { const old = n.owner; n.owner = o; onCapture(n, old); }
const EMOTES = ['👍', '😂', '😱', '😡', '🤝'];
// ---------- Oberfläche ----------
const show = (id, on) => $(id).classList.toggle('show', on);
const OVERLAYS = ['startOv', 'landsOv', 'multiOv', 'lobbyOv', 'medalsOv', 'rulesOv', 'creditsOv', 'foeOv', 'pauseOv', 'endOv', 'waitOv', 'tutOv', 'newOv'];
const only = id => OVERLAYS.forEach(o => show(o, o === id));
const MAPS = window.KARTEN || {}, MAP_IDS = Object.keys(MAPS);
const mapName = id => (id === 'fantasy' ? 'Fantasie' : MAPS[id].n);

let toastT = 0;
function toast(txt, ms, html) {
  if (html) $('toast').innerHTML = txt; else $('toast').textContent = txt;
  $('toast').classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('show'), ms);
}

// Jeder Knopf bekommt eine durchsichtige Schalter-Fläche, damit ein echter Tipp auf dem iPhone spürbar ist
function wrapButton(b) {
  const w = document.createElement('span'), l = document.createElement('label');
  w.className = 'hw' + (b.classList.contains('btn') || b.classList.contains('fill') ? ' wide' : ''); l.htmlFor = 'hapSw'; l.setAttribute('aria-hidden', 'true');
  if (b.parentNode) b.replaceWith(w); w.append(b, l);
  l.addEventListener('click', e => {
    if (b.disabled) { e.preventDefault(); return; }
    if (!CFG.haptic) e.preventDefault(); else if (!noVibrate) haptic('select');
    b.click(); sound('ui');
  });
  return w;
}
function button(cls, html, fn) { const b = document.createElement('button'); b.className = cls; b.innerHTML = html; b.onclick = fn; return wrapButton(b); }

// ---------- Partie starten ----------
function launch(btn, cfg, opt = {}) {
  const label = btn && btn.innerHTML;
  if (btn) { btn.textContent = 'Karte wird erstellt …'; btn.disabled = true; }
  setTimeout(() => {
    begin(cfg, opt.save);
    if (btn) { btn.innerHTML = label; btn.disabled = false; }
    only(null);
    if (cfg.kind === 'host') { for (const g of Net.guests) Net.sendStart(g); countdown(); }
    else if (cfg.kind === 'local' && S.humans.length > 1) countdown();
    else if (cfg.kind === 'daily') { if (!opt.quiet) showFoes(); } else intro();
  }, 40);
}
function begin(cfg, sv) {
  setupGame(cfg, sv);
  openViews(cfg.kind === 'local' ? S.humans : [cfg.me || S.humans[0]]);
  document.body.classList.remove('menu'); document.body.classList.toggle('online', !!S.net);
  hudTxt = ''; resetHud(); keepAwake(true);
}
const newSeed = () => (Math.random() * 1e9) >>> 0;
const soloCfg = (map, opt) => ({ kind: 'solo', map, level: PROG.level, round: roundOf(map), seed: map === 'fantasy' ? PROG.level * 7919 + 13 : newSeed(), humans: [1], ...opt });
const again = c => ({ ...c, seed: S.land || c.kind === 'free' ? newSeed() : c.seed, look: 0 });   // dieselben Einstellungen, bei Ländern neue Startgebiete
function resumeSolo(id) { const v = readSave(id); launch(null, soloCfg(id, { diff: v.d, set: v.set, foes: v.f }), { save: v, quiet: true }); }

function startClient(m) {
  begin({ ...m.cfg, kind: 'client', me: m.you, nodes: m.nodes }); S.mob = m.mob; S.surge = m.surge;
  only(null);
  if (m.again) S.paused = false; else countdown();
}

// Hinter dem Menü läuft ein echtes Gefecht, das die KI allein spielt
function startDemo() {
  const small = ['ch', 'es', 'us', 'fr', 'eu', 'jp', 'gb'].filter(id => MAPS[id]), land = small.length && Math.random() < 0.55;
  setupGame({ kind: 'demo', map: land ? small[Math.floor(Math.random() * small.length)] : 'fantasy', level: 6 + Math.floor(Math.random() * 10), round: 6, seed: newSeed(), humans: [1] });
  openViews([1]);
  const v = VIEWS[0], c = v.cam; c.z = Math.max(v.zMin, v.zDef * (S.land ? 0.62 : 0.72)); c.x = GEO.w * (0.35 + Math.random() * 0.3); c.y = GEO.h * (0.35 + Math.random() * 0.3); clampCam(v);
  document.body.classList.add('menu'); document.body.classList.remove('online');
}
function toMenu() {
  stopTut();
  saveGame(); if (S.net === 'host' || Net.role) { if (Net.role === 'host') Net.all({ t: 'over' }); Net.close(); }
  S.net = null; S.running = false; stopCountdown(); keepAwake(false);
  $('toast').classList.remove('show'); menuLabels(); only('startOv'); startDemo();
  if (updateReady) location.reload();
}

// ---------- Menü ----------
const crowns = () => MAP_IDS.filter(id => roundOf(id) > 1).length;
const dayKey = d => { const t = d || new Date(); return t.getFullYear() * 10000 + (t.getMonth() + 1) * 100 + t.getDate(); };
function dailyState() {
  const s = store.get('daily', { last: 0, streak: 0, best: 0 }), y = new Date(); y.setDate(y.getDate() - 1);
  return { done: s.last === dayKey(), best: s.best, streak: s.last === dayKey() || s.last === dayKey(y) ? s.streak : 0 };
}
function menuLabels() {
  $('rndSub').textContent = `Level ${PROG.level}`;
  $('landSub').textContent = MAP_IDS.length ? `${MAP_IDS.length} Karten · ${crowns()} erobert` : 'Datei karten.js fehlt';
  $('landBtn').disabled = !MAP_IDS.length;
  const d = dailyState(); $('daySub').textContent = d.done ? `geschafft in ${clock(d.best)}` : d.streak ? `Serie: ${d.streak}` : 'jeden Tag neu';
  $('tutSub').textContent = store.get('tut', 0) === 1 ? 'erledigt' : '3 Minuten';
  $('medalSub').textContent = `${MEDALS.filter(m => PROG_M[m.id]).length} von ${MEDALS.length}`;
}

// ---------- Länderauswahl ----------
const thumbs = {};
function drawThumb(c, id) {
  const g = c.getContext('2d'), w = c.width, h = c.height;
  if (!thumbs[id]) {
    const t = thumbs[id] = document.createElement('canvas'); t.width = w; t.height = h;
    const q = t.getContext('2d'); q.lineJoin = 'round';
    if (id === 'fantasy') {
      const saved = [S.humans, S.foes, GEO, S.land]; S.humans = [1]; S.foes = [2, 5, 6];
      const nodes = fantasyNodes(mulberry32(4242), Object.assign(difficulty(6), { level: 6 })), G = fantasyGeo(77, nodes); [S.humans, S.foes, GEO, S.land] = saved;
      const s = w / FW; q.scale(s, s); q.translate(0, (h / s - FH) / 2); q.fillStyle = G.fantasy.pal.water; q.fillRect(0, -2000, FW, 6000);
      for (const r of G.c) { q.fillStyle = G.fills[0][nodes[r.id].owner]; q.fill(r.path, 'evenodd'); q.strokeStyle = INK; q.lineWidth = 2 / s; q.stroke(r.path); }
    } else {
      const K = MAPS[id], s = Math.min((w - 24) / K.w, (h - 24) / K.h), hues = ['#ffd23f', '#ff8fb8', '#8fd8a0', '#9db8ff', '#ffb27a'];
      q.translate((w - K.w * s) / 2, (h - K.h * s) / 2); q.scale(s, s);
      const A = K.arcs.map(a => { const o = []; let x = 0, y = 0; for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; o.push(x, y); } return o; });
      const paths = K.k.map(k => { const p = new Path2D(); for (const ring of k[8]) { let f = true; for (const r of ring) { const P = A[r < 0 ? ~r : r], n = P.length / 2; for (let i = 0; i < n; i++) { const j = r < 0 ? n - 1 - i : i; if (f) p.moveTo(P[j * 2], P[j * 2 + 1]); else p.lineTo(P[j * 2], P[j * 2 + 1]); f = false; } } p.closePath(); } return p; });
      q.fillStyle = INK; q.strokeStyle = INK; q.lineWidth = 5 / s; q.save(); q.translate(5 / s, 5 / s); for (const p of paths) q.fill(p, 'evenodd'); q.restore(); for (const p of paths) q.stroke(p);
      paths.forEach((p, i) => { q.fillStyle = hues[(K.k[i][1] < 0 ? i * 7 : K.k[i][1]) % 5]; q.fill(p, 'evenodd'); q.lineWidth = 0.8 / s; q.stroke(p); });
    }
  }
  g.drawImage(thumbs[id], 0, 0);
}
let pickMap = null;                      // Rückgabe an die Lobby, sonst startet die Auswahl direkt
function openLands(cb) {
  pickMap = cb || null; $('landsTitle').textContent = cb ? 'Karte wählen' : 'Länder';
  const box = $('landGrid'), lazy = window.IntersectionObserver && new IntersectionObserver(l => { for (const e of l) if (e.isIntersecting) { lazy.unobserve(e.target); drawThumb(e.target, e.target.dataset.map); } }, { root: $('landsOv'), rootMargin: '300px' });
  box.innerHTML = ''; let part = '';
  for (const id of (cb ? ['fantasy'] : []).concat(MAP_IDS)) {
    const f = id === 'fantasy', n = f ? 0 : roundOf(id), sv = !f && !cb && readSave(id), z = f ? '' : MAPS[id].z || '';
    if (z !== part) { const h = document.createElement('h2'); h.textContent = part = z; box.append(h); }
    const el = button('tile fill', `<canvas width="300" height="220" data-map="${id}"></canvas><b>${f ? 'Fantasie' : MAPS[id].n}</b><small>${f ? 'jedes Mal neu' : MAPS[id].k.length + ' ' + MAPS[id].t}</small>${!cb && n > 1 ? `<i class="crown s${PROG.best[id] === undefined ? 1 : PROG.best[id]}">${n - 1}×</i>` : ''}${sv ? '<i class="cont">läuft</i>' : ''}`, () => {
      if (pickMap) { const p = pickMap; pickMap = null; p(id); return; }
      if (sv) { el.querySelector('small').textContent = 'wird geladen …'; resumeSolo(id); } else soloLobby(id);
    });
    box.append(el); const c = el.querySelector('canvas'); if (lazy) lazy.observe(c); else drawThumb(c, id);
  }
  only('landsOv');
}

// ---------- Einstellungen vor der Runde: allein, freies Spiel, selbes Gerät, online ----------
const OPT = { diff: 1, speed: 1, start: 1, neutral: 1, goal: 1, mob: 45 };
const LOB = Object.assign({ kind: 'free', map: 'fantasy', foes: 3, list: [2, 3, 4], coop: false, players: [{ o: 1, name: '' }], me: 1, code: '', more: false }, OPT);
const HINT = ['Langsam und zurückhaltend.', 'Ausgewogen.', 'Schneller, aggressiver und mit mehr Nachschub.', 'Ohne jeden Bonus, aber sie rechnet voraus: Angriffe treffen gleichzeitig ein, Hilfe kommt rechtzeitig, jede Schwäche wird bestraft.'];
const maxFoes = () => Math.min(8, COLORS.length - 1 - LOB.players.length - (LOB.players.some(p => p.o === 1) ? 0 : 1));
const minFoes = () => (LOB.players.length > 1 && !LOB.coop ? 0 : 1);
const freeFoes = () => FOES.map((_, i) => i).slice(2).filter(o => !LOB.list.includes(o) && !LOB.players.some(p => p.o === o));
function fitFoes() {                     // Liste der Gegner an Anzahl und Farben der Mitspieler anpassen
  LOB.foes = clamp(LOB.foes, minFoes(), maxFoes());
  LOB.list = LOB.list.filter(o => o > 1 && FOES[o] && !LOB.players.some(p => p.o === o)).slice(0, LOB.foes);
  while (LOB.list.length < LOB.foes) { const f = freeFoes(); if (!f.length) break; LOB.list.push(f[Math.floor(Math.random() * f.length)]); }
  LOB.foes = LOB.list.length;
}
const LOB_KEYS = ['map', 'foes', 'list', 'diff', 'speed', 'start', 'neutral', 'goal', 'mob', 'coop', 'code', 'players'];
function lobbyChanged() {                // Gastgeber: Liste neu aufbauen und an alle schicken
  if (LOB.kind !== 'host') return;
  if (!S.running) Net.guests = Net.guests.filter(g => g.on);
  LOB.players = [LOB.players[0], ...Net.guests.map(g => ({ o: g.o, name: g.name }))];
  if (LOB.players.length < 2) LOB.coop = false;
  fitFoes();
  const lob = {}; for (const k of LOB_KEYS) lob[k] = LOB[k];
  for (const g of Net.guests) if (g.on && !S.running) Net.put(g.conn, { t: 'lobby', you: g.o, lob });
  if (!S.running) renderLobby();
}
function openLobby() { renderLobby(); only('lobbyOv'); }
function lobbyTouched() { fitFoes(); if (LOB.kind === 'host') lobbyChanged(); else renderLobby(); }
function freeColor(from) { const used = LOB.players.map(p => p.o); for (let k = 1; k < COLORS.length; k++) { const o = (from + k - 1) % (COLORS.length - 1) + 1; if (!used.includes(o)) return o; } return from; }

function renderLobby() {
  const k = LOB.kind, guest = k === 'client', online = k === 'host' || guest, n = LOB.players.length;
  const solo = k === 'solo', land = LOB.map !== 'fantasy';
  $('lobTitle').textContent = solo ? (land ? mapName(LOB.map) : 'Level ' + PROG.level) : k === 'free' ? 'Freies Spiel' : k === 'local' ? 'Ein Gerät' : 'Raum ' + LOB.code;
  $('lobTitle').classList.toggle('tiny', $('lobTitle').textContent.length > 14);
  $('lobGoal').textContent = !solo ? '' : land ? `Runde ${roundOf(LOB.map)} · Erobere alle ${MAPS[LOB.map].k.length} Gebiete.` : 'Besiege alle Gegner.';
  $('lobShare').style.display = k === 'host' ? '' : 'none';
  if (k === 'host' && $('lobQr').dataset.code !== LOB.code) {
    $('lobQr').dataset.code = LOB.code; const q = window.qrcode(0, 'M'); q.addData(roomLink()); q.make();
    const m = q.getModuleCount(), c = $('lobQr'), s = 6; c.width = c.height = (m + 4) * s; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = INK;
    for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) if (q.isDark(y, x)) g.fillRect((x + 2) * s, (y + 2) * s, s, s);
  }
  const list = $('lobPlayers'); list.innerHTML = ''; list.style.display = k === 'free' || solo ? 'none' : '';
  LOB.players.forEach((p, i) => {
    const mine = guest ? p.o === LOB.me : i === 0 || k === 'local', li = document.createElement('li');
    const nm = p.name || (online && i === 0 ? 'Gastgeber' : COLOR_NAMES[p.o]);
    li.innerHTML = `${face(p.o, true)}<div><b>${esc(nm)}</b><span>${mine ? 'Tippe für eine andere Farbe' : online && i === 0 ? 'Gastgeber' : nm === COLOR_NAMES[p.o] ? 'Mitspieler' : COLOR_NAMES[p.o]}</span></div>`;
    if (mine) { const b = button('fill plain', li.innerHTML, () => { const o = freeColor(p.o); if (guest) Net.toHost({ t: 'col', o }); else { p.o = o; lobbyTouched(); } }); li.innerHTML = ''; li.append(b); }
    list.append(li);
  });
  $('lobCount').style.display = k === 'local' ? '' : 'none'; $('numPlayers').textContent = n;
  $('lobMapRow').style.display = solo ? 'none' : ''; const map = $('lobMap'); map.querySelector('b').textContent = mapName(LOB.map); map.querySelector('small').textContent = LOB.map === 'fantasy' ? 'jedes Mal neu' : `${MAPS[LOB.map].k.length} ${MAPS[LOB.map].t}`;
  const c = map.querySelector('canvas'); c.getContext('2d').clearRect(0, 0, c.width, c.height); drawThumb(c, LOB.map);
  $('numFoes').textContent = LOB.foes; $('lobHint').textContent = solo && LOB.diff === 1 ? `Wird mit ${land ? 'jeder Runde' : 'jedem Level'} stärker.` : HINT[LOB.diff];
  document.querySelectorAll('#lobbyOv .seg').forEach(g => g.querySelectorAll('button').forEach(b => { const on = +b.dataset.v === LOB[g.dataset.k]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }));
  const row = $('foeRow'); row.innerHTML = ''; LOB.list.forEach((o, i) => row.append(button('foe', face(o), () => swapFoe(i)))); row.style.display = LOB.list.length ? '' : 'none';
  const f = FOES[LOB.list[LOB.look]]; $('foeInfo').innerHTML = f ? `<b>${f.name}:</b> ${f.trait}.` : LOB.list.length && !guest ? 'Tippe auf ein Gesicht, um den Gegner zu tauschen.' : '';
  $('lobMore').textContent = LOB.more ? 'Weniger Einstellungen' : 'Mehr Einstellungen'; $('lobExtra').style.display = LOB.more || guest ? '' : 'none'; $('lobMoreRow').style.display = guest ? 'none' : ''; $('goalRow').style.display = solo ? 'none' : '';
  $('lobCoopRow').style.display = n > 1 ? '' : 'none'; $('lobCoop').textContent = LOB.coop ? 'Alle gegen die KI' : 'Jeder gegen jeden';
  $('lobbyOv').classList.toggle('guest', guest);
  $('lobStart').style.display = guest ? 'none' : ''; $('lobWait').style.display = guest || (k === 'host' && n < 2) ? '' : 'none';
  $('lobWait').textContent = guest ? 'Warte auf den Gastgeber …' : 'Warte auf Mitspieler …';
  $('lobStart').disabled = k === 'host' && n < 2;
}
function swapFoe(i) {                    // reihum durch alle, die noch nicht dabei sind
  const f = freeFoes(), o = LOB.list[i]; if (LOB.kind === 'client') return;
  if (f.length) LOB.list[i] = f.find(x => x > o) || f[0];
  LOB.look = i; if (LOB.kind === 'host') lobbyChanged(); else renderLobby();
}
function startLobby(btn) {
  const opt = { diff: LOB.diff, foes: LOB.list.slice(), set: { speed: LOB.speed, start: LOB.start, neutral: LOB.neutral, goal: LOB.goal, mob: LOB.mob } };
  store.set('opt', { diff: LOB.diff, speed: LOB.speed, start: LOB.start, neutral: LOB.neutral, goal: LOB.goal, mob: LOB.mob, more: LOB.more });
  if (LOB.kind === 'solo') return launch(btn, soloCfg(LOB.map, opt));
  const names = {}; LOB.players.forEach((p, i) => { names[p.o] = p.name || (LOB.kind === 'host' && i === 0 ? 'Gastgeber' : LOB.kind === 'free' ? 'Du' : COLOR_NAMES[p.o]); });
  store.set('lobby', { map: LOB.map, foes: LOB.foes });
  launch(btn, { kind: LOB.kind, map: LOB.map, level: 8, round: 5, seed: newSeed(), humans: LOB.players.map(p => p.o), names, coop: LOB.coop, ...opt });
}
function newLobby(kind, players, map) {
  const o = store.get('opt', {}), l = store.get('lobby', {});
  Object.assign(LOB, OPT, { kind, coop: false, players, me: players[0].o, look: -1, list: [], more: !!o.more });
  for (const k in OPT) if (typeof o[k] === 'number') LOB[k] = o[k];
  if (!DIFF[LOB.diff]) LOB.diff = 1;
  if (map) {                             // allein: Karte steht fest, Anzahl der Gegner nach Level oder Größe des Landes
    LOB.map = map; const rng = mulberry32(map === 'fantasy' ? PROG.level * 7919 + 13 : newSeed());
    LOB.foes = map === 'fantasy' ? difficulty(PROG.level).enemies : foesFor(MAPS[map].k.length); LOB.list = shuffle([2, 3, 4, 5, 6, 7, 8, 9], rng).slice(0, LOB.foes).sort((a, b) => a - b);
  } else { LOB.map = MAPS[l.map] ? l.map : 'fantasy'; LOB.foes = l.foes === undefined ? 3 : l.foes; }
  fitFoes(); openLobby();
}
const soloLobby = map => newLobby('solo', [{ o: 1, name: '' }], map);
const roomLink = () => location.origin + location.pathname.replace(/index\.html$/, '') + '?raum=' + LOB.code;

// ---------- Vor der Partie ----------
function showFoes() {
  const c = S.cfg;
  $('foeList').innerHTML = S.foes.map(o => `<li>${face(o)}<div><b>${FOES[o].name}</b><span>${FOES[o].trait}</span></div></li>`).join('');
  $('foeTag').textContent = c.kind === 'daily' ? 'Tageskarte' : c.kind === 'free' ? mapName(c.map) : `Level ${c.level}`;
  $('foeGoal').textContent = 'Besiege alle Gegner.';
  S.paused = true; only('foeOv');
}
// Kurzer Hinweis zum Start, die Partie läuft sofort
function intro() {
  const me = S.nodes.filter(n => n.owner === VIEWS[0].me), goal = S.goal < 1 ? `Ziel: ${Math.ceil(S.goal * S.nodes.length)} von ${S.nodes.length} Gebieten. ` : '';
  if (S.land && me.length) toast(`${goal}Du startest in: ${me[0].c.name}. Doppeltipp auf eine Basis wählt alle eigenen im Bild.`, 5000); else if (goal) toast(goal, 3500);
}
let countT = 0;
function countdown() {
  S.paused = true; let k = 3; const el = $('count');
  const tick = () => {
    el.textContent = k > 0 ? k : 'Los!'; el.className = 'show'; void el.offsetWidth; el.classList.add('hit'); sound(k > 0 ? 'tick' : 'go');
    if (k-- > 0) { countT = setTimeout(tick, 850); return; }
    if (S.net !== 'client') { S.paused = false; if (S.net === 'host') Net.all({ t: 'pause', on: false }); }
    countT = setTimeout(stopCountdown, 700);
  };
  clearTimeout(countT); tick();
}
function stopCountdown() { clearTimeout(countT); $('count').className = ''; }

// ---------- Anzeige während der Partie ----------
let hudTxt = '';
function hud() {
  if (split()) return;
  const c = S.cfg, k = countNodes()[VIEWS[0].me], head = c.kind === 'tut' ? 'Tutorial' : c.kind === 'daily' ? 'Tageskarte' : c.kind === 'solo' ? (S.land ? `${MAPS[c.map].n} ${c.round}` : 'Level ' + c.level) : mapName(c.map);
  const t = !k && !S.units.some(u => u.o === VIEWS[0].me) ? 'Zuschauen' : `${head} · ${k}/${S.nodes.length}`;
  if (t !== hudTxt) $('lvl').textContent = hudTxt = t;
  mobHud();
}
let mobTxt = '';
function mobHud() {                      // Fahne unten rechts: gelb = bereit, sonst Restzeit und Ring
  const me = VIEWS[0].me, left = Math.max(0, S.mob[me] - S.time), t = S.mobCd ? Math.ceil(left) + '|' + (left ? Math.round(left / S.mobCd * 60) : 0) : 'aus';
  if (t === mobTxt) return; mobTxt = t; const b = $('mobBtn');
  b.style.display = S.mobCd ? '' : 'none'; b.classList.toggle('wait', left > 0); b.style.setProperty('--p', Math.min(100, left / S.mobCd * 100) + '%'); b.querySelector('path + path').setAttribute('fill', COLORS[me]); $('mobSec').textContent = left ? Math.ceil(left) : '';
}
function resetHud() { mobTxt = ''; $('halfBtn').textContent = CFG.half ? '50 %' : '100 %'; $('halfBtn').classList.toggle('on', !!CFG.half); $('emoBar').classList.remove('open'); }
function showEmote(o, e) { toast(face(o, true) + `<span class="emo">${e}</span>`, 2400, true); sound('ui'); }

let wake = null;
function keepAwake(on) {                 // Bildschirm soll während der Partie nicht ausgehen
  if (!on) { if (wake) wake.release().catch(() => {}); wake = null; return; }
  if (navigator.wakeLock) navigator.wakeLock.request('screen').then(w => { wake = w; }).catch(() => {});
}
function pauseGame() {
  if (!S.running) return;
  const multi = S.humans.length > 1, solo = S.cfg.kind === 'solo';
  if (S.net !== 'client') { S.paused = true; stopCountdown(); if (S.net === 'host') Net.all({ t: 'pause', on: true, by: 1 }); }
  for (const v of VIEWS) v.drag = null;
  saveGame();
  $('pauseHint').textContent = S.net === 'client' ? 'Die Partie läuft weiter.' : S.net === 'host' ? 'Für alle angehalten.' : solo && S.land ? 'Dein Stand ist gesichert.' : '';
  $('restartRow').style.display = multi ? 'none' : ''; $('resetRow').style.display = solo && S.cfg[S.land ? 'round' : 'level'] > 1 ? '' : 'none'; $('faceRow').style.display = split() && SH >= SW || VIEWS.length > 2 ? '' : 'none';
  $('faceBtn').textContent = CFG.face !== false ? 'Obere Hälfte: gedreht' : 'Obere Hälfte: normal';
  only('pauseOv');
}
function resumeGame() { only(null); if (S.net === 'client') return; S.paused = false; if (S.net === 'host') Net.all({ t: 'pause', on: false }); }

// ---------- Ende ----------
function drawHistory() {                 // Gebiete im Verlauf der Runde als gestapelte Flächen
  const c = $('hist'), g = c.getContext('2d'), w = c.width = 660, h = c.height = 200, H2 = S.hist, m = Math.max(1, H2.length - 1);
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  const base = new Array(H2.length).fill(0);
  for (let o = 1; o < COLORS.length; o++) {
    if (!H2.some(k => k[o])) continue;
    g.beginPath(); g.moveTo(0, h - base[0] * h);
    for (let i = 0; i < H2.length; i++) g.lineTo(i / m * w, h - base[i] * h);
    for (let i = H2.length - 1; i >= 0; i--) { base[i] += H2[i][o] / S.nodes.length; g.lineTo(i / m * w, h - base[i] * h); }
    g.closePath(); g.fillStyle = COLORS[o]; g.fill(); g.strokeStyle = INK; g.lineWidth = 3; g.stroke();
  }
}
function finish(winners) {
  if (S.over) return;
  if (S.demo) { S.over = true; setTimeout(() => { if (S.demo) startDemo(); }, 900); return; }
  S.over = true; S.running = false; for (const v of VIEWS) { v.drag = null; v.tap = []; v.danger = []; }
  S.hist.push(countNodes());
  if (S.net === 'host') { Net.all(Net.nodeMsg()); Net.all({ t: 'end', w: winners, st: S.stat, h: S.hist }); }
  const c = S.cfg, me = VIEWS[0].me, won = split() ? winners.some(isHuman) : winners.includes(me), human = winners.filter(isHuman), st = S.stat[me];
  let sub = '', next = 'Nochmal', medals = [];
  if (c.kind === 'solo') {
    const lv = c.diff === undefined ? 1 : c.diff; if (won && lv > (PROG.best[c.map] === undefined ? -1 : PROG.best[c.map])) { PROG.best[c.map] = lv; store.set('best', PROG.best); }
    if (S.land) { clearSave(c.map); if (won) { PROG.rounds[c.map] = c.round + 1; store.set('rounds', PROG.rounds); } sub = `${MAPS[c.map].n} · Runde ${c.round}${won ? ' geschafft' : ''}`; if (won) next = 'Nächste Runde'; }
    else { if (won) { PROG.level = c.level + 1; store.set('level', PROG.level); } sub = `Level ${c.level}${won ? ' geschafft' : ''}`; if (won) next = 'Nächstes Level'; }
  } else if (c.kind === 'daily') {
    const d = dailyState(); if (won) store.set('daily', { last: c.day, streak: d.done ? d.streak : d.streak + 1, best: d.done ? Math.min(d.best, S.time) : S.time });
    sub = won ? `Tageskarte in ${clock(S.time)}` : 'Tageskarte';
  } else sub = mapName(c.map);
  if (c.diff !== undefined && c.diff !== 1) sub = sub.replace(' geschafft', '') + ` · ${DIFF[c.diff]}`;
  if (S.humans.length === 1 || S.net) medals = award(won, st);
  const title = split() && !S.coop && human.length === 1 ? `${who(human[0]).name} gewinnt` : won ? 'Gewonnen' : 'Verloren';
  $('endTitle').textContent = title; $('endTitle').className = 'hl ' + (won ? 'win' : 'lose') + (title.length > 10 ? ' small' : ''); $('endSub').textContent = sub;
  const top = S.foes.concat(S.humans).filter(o => o !== me).map(o => [o, countNodes()[o]]).sort((a, b) => b[1] - a[1])[0];
  $('endWho').innerHTML = !won && top ? face(top[0], isHuman(top[0])) + `<span><b>${esc(who(top[0]).name)}</b> war am stärksten</span>` : '';
  drawHistory();
  const multi = S.humans.length > 1; $('stats').style.display = multi ? 'none' : ''; $('table').style.display = multi ? '' : 'none';
  $('stTime').textContent = clock(S.time); $('stWon').textContent = st.won; $('stLost').textContent = st.lost; $('stSent').textContent = st.sent.toLocaleString('de');
  $('table').innerHTML = '<tr><th></th><th>erobert</th><th>verloren</th><th>Truppen</th></tr>' + S.humans.map(o => `<tr><td>${face(o, true)}<b>${esc(who(o).name)}</b></td><td>${S.stat[o].won}</td><td>${S.stat[o].lost}</td><td>${S.stat[o].sent.toLocaleString('de')}</td></tr>`).join('');
  $('endMedals').innerHTML = medals.map(m => `<div>${medalIcon(m, true)}<span><b>${m.name}</b>${m.text}</span></div>`).join('');
  $('endBtn').textContent = S.net === 'client' ? 'Warte auf den Gastgeber …' : multi ? 'Zurück zur Lobby' : next; $('endBtn').disabled = S.net === 'client';
  $('endBtn').dataset.lost = won ? '' : '1'; $('endSetRow').style.display = !multi && c.kind !== 'daily' && !(c.kind === 'solo' && won) ? '' : 'none';
  $('toast').classList.remove('show'); keepAwake(false);
  sound(won ? 'win' : 'lose'); haptic(won ? 'win' : 'lose'); if (won) confetti();
  setTimeout(() => { if (S.over && !S.demo) { only('endOv'); if (medals.length) setTimeout(() => sound('medal'), 500); } }, won ? 1300 : 800);
}
function endNext() {
  const c = S.cfg, b = $('endBtn'), lost = !!b.dataset.lost;
  if (S.humans.length > 1) { if (S.net === 'host') { S.net = null; LOB.kind = 'host'; lobbyChanged(); } openLobby(); startDemoBehind(); return; }
  if (c.kind === 'daily') launch(b, dailyCfg(), { quiet: true });
  else if (c.kind === 'solo' && !lost) { startDemo(); soloLobby(c.map); }      // nächste Runde: erst die Einstellungen
  else launch(b, again(c), { quiet: true });
}
function startDemoBehind() { const n = S.net; startDemo(); S.net = n; }
function dailyCfg() {                    // für alle am selben Tag dieselbe Karte, zum Wochenende hin schwerer
  const day = dayKey(), wd = new Date().getDay();
  return { kind: 'daily', map: 'fantasy', level: [15, 3, 5, 7, 9, 11, 13][wd], seed: day * 31 + 7, look: day * 17 + 3, humans: [1], day };
}

// ---------- Erfolge ----------
const PROG_M = store.get('medals', {}), TOTAL = Object.assign({ games: 0, wins: 0, won: 0, sent: 0, time: 0, fort: 0, multi: 0 }, store.get('total', {}));
const MEDALS = [
  { id: 'tut', icon: '✓', col: '#2ed47a', name: 'Ausgebildet', text: 'Schließe das Tutorial ab', ok: () => false },
  { id: 'first', icon: '★', col: '#ffd23f', name: 'Erster Sieg', text: 'Gewinne eine Partie', ok: x => x.won },
  { id: 'fast', icon: '⚡\uFE0E', col: '#ffd23f', name: 'Blitzsieg', text: 'Gewinne eine Fantasiekarte in unter einer Minute', ok: x => x.won && !S.land && S.time < 60 },
  { id: 'clean', icon: '◆', col: '#86e1f4', name: 'Unantastbar', text: 'Gewinne, ohne ein Gebiet zu verlieren', ok: x => x.won && x.st.lost === 0 },
  { id: 'come', icon: '↺', col: '#ff5fa2', name: 'Comeback', text: 'Gewinne, nachdem du nur noch ein Gebiet hattest', ok: x => x.won && S.hist.slice(4).some(k => k[x.me] === 1) },
  { id: 'big', icon: '»', col: '#ff4d4d', name: 'Großoffensive', text: 'Schicke 400 Truppen mit einem Befehl', ok: x => x.st.big >= 400 },
  { id: 'fort', icon: '▣', col: '#a66a3f', name: 'Burgenknacker', text: 'Erobere insgesamt 100 Festungen', ok: () => TOTAL.fort >= 100 },
  { id: 'army', icon: '∞', col: '#a259ff', name: 'Feldherr', text: 'Schicke insgesamt 50.000 Truppen los', ok: () => TOTAL.sent >= 50000 },
  { id: 'l10', icon: '10', col: '#2ed47a', name: 'Fortgeschritten', text: 'Schaffe Level 10', ok: () => PROG.level > 10 },
  { id: 'l20', icon: '20', col: '#2ed47a', name: 'Meisterhaft', text: 'Schaffe Level 20', ok: () => PROG.level > 20 },
  { id: 'land1', icon: '♜', col: '#3d7bff', name: 'Landesherr', text: 'Erobere ein ganzes Land', ok: () => crowns() >= 1 },
  { id: 'land5', icon: '♛', col: '#3d7bff', name: 'Eroberer', text: 'Erobere fünf verschiedene Karten', ok: () => crowns() >= 5 },
  { id: 'de', icon: 'DE', col: '#ffb020', name: 'Alle 401', text: 'Erobere jeden Kreis Deutschlands', ok: () => roundOf('de') > 1 },
  { id: 'world', icon: '●', col: '#19c9c3', name: 'Weltreich', text: 'Erobere die ganze Welt', ok: () => roundOf('we') > 1 },
  { id: 'ac', icon: 'AC', col: '#ffd23f', name: 'Kaiserstadt', text: 'Erobere jeden Bezirk von Aachen', ok: () => roundOf('ac') > 1 },
  { id: 'land15', icon: '♞', col: '#3d7bff', name: 'Weltenbummler', text: 'Erobere 15 verschiedene Karten', ok: () => crowns() >= 15 },
  { id: 'kont', icon: '◎', col: '#19c9c3', name: 'Alle Kontinente', text: 'Erobere Europa, Nordamerika, Afrika und Asien', ok: () => ['eu', 'na', 'af', 'as'].every(id => roundOf(id) > 1) },
  { id: 'x1', icon: '♟\uFE0E', col: '#ff4d4d', name: 'Schachmatt', text: 'Besiege mindestens zwei extreme Gegner', ok: x => x.won && S.cfg.diff === 3 && S.foes.length > 1 && S.goal === 1 },
  { id: 'x2', icon: '♚', col: '#ff4d4d', name: 'Großmeister', text: 'Erobere ein ganzes Land gegen die extreme KI', ok: x => x.won && S.cfg.diff === 3 && S.land && S.cfg.kind === 'solo' },
  { id: 'day3', icon: '3', col: '#ff5fa2', name: 'Dranbleiben', text: 'Schaffe drei Tageskarten in Folge', ok: () => dailyState().streak >= 3 },
  { id: 'multi', icon: '2', col: '#ff5fa2', name: 'In Gesellschaft', text: 'Spiele online mit anderen', ok: () => S.net !== null },
];
const medalIcon = (m, on) => `<i class="medal${on ? '' : ' off'}" style="${on ? 'background:' + m.col : ''}">${m.icon}</i>`;
function award(won, st) {
  TOTAL.games++; if (won) TOTAL.wins++; TOTAL.won += st.won; TOTAL.sent += st.sent; TOTAL.fort += st.fort; TOTAL.time += S.time; if (S.net) TOTAL.multi++;
  store.set('total', TOTAL);
  const x = { won, st, me: VIEWS[0].me }, got = MEDALS.filter(m => !PROG_M[m.id] && m.ok(x));
  for (const m of got) PROG_M[m.id] = dayKey(); if (got.length) store.set('medals', PROG_M);
  return got;
}
function openMedals() {
  const h = Math.floor(TOTAL.time / 3600), m = Math.round(TOTAL.time % 3600 / 60);
  $('totals').innerHTML = [[TOTAL.games, 'Partien'], [TOTAL.wins, 'Siege'], [TOTAL.won, 'erobert'], [h ? `${h} h ${m}` : `${m} min`, 'Spielzeit']].map(([a, b]) => `<div><b>${typeof a === 'number' ? a.toLocaleString('de') : a}</b>${b}</div>`).join('');
  $('medalList').innerHTML = MEDALS.map(d => `<li>${medalIcon(d, PROG_M[d.id])}<div><b>${d.name}</b><span>${d.text}</span></div></li>`).join('');
  only('medalsOv');
}

// ---------- Knöpfe ----------
const nameNow = () => { const n = cleanName($('nameIn').value); store.set('name', n); return n; };
function netWait(on, txt) { $('multiMsg').textContent = txt || ''; for (const id of ['hostBtn', 'joinBtn', 'sameBtn']) $(id).disabled = on; }
function hostRoom() {
  netWait(true, 'Raum wird erstellt …');
  Net.host((err, code) => {
    netWait(false, err || ''); if (err) return;
    LOB.code = code; newLobby('host', [{ o: 1, name: nameNow() }]); LOB.code = code; renderLobby();
  });
}
function joinRoom() {
  const code = $('codeIn').value.toUpperCase().replace(/[^A-Z]/g, '');
  if (code.length !== 4) return netWait(false, 'Der Code hat vier Buchstaben.');
  netWait(true, 'Verbinde …'); Net.join(code, nameNow(), err => netWait(false, err || ''));
}
const CLICK = {
  startBtn: () => soloLobby('fantasy'), landBtn: () => openLands(), multiBtn: () => { $('nameIn').value = store.get('name', ''); netWait(false); only('multiOv'); },
  dayBtn: () => launch($('dayBtn'), dailyCfg()), freeBtn: () => newLobby('free', [{ o: 1, name: '' }]), medalBtn: openMedals, rulesBtn: () => only('rulesOv'), creditsBtn: () => only('creditsOv'),
  hostBtn: hostRoom, joinBtn: joinRoom, sameBtn: () => newLobby('local', [{ o: 1, name: '' }, { o: 2, name: '' }]),
  landsBack: () => { if (pickMap) { pickMap = null; openLobby(); } else only('startOv'); },
  multiBack: () => { Net.close(); only('startOv'); }, medalsBack: () => only('startOv'), rulesBack: () => only('startOv'), creditsBack: () => only('startOv'),
  lobBack: () => { if (Net.role === 'host') Net.all({ t: 'over' }); Net.close(); S.net = null; const k = LOB.kind; if (k === 'solo' && LOB.map !== 'fantasy') openLands(); else { menuLabels(); only(k === 'free' || k === 'solo' ? 'startOv' : 'multiOv'); } netWait(false); },
  lobMap: () => { if (LOB.kind !== 'client' && LOB.kind !== 'solo') openLands(id => { LOB.map = id; lobbyTouched(); openLobby(); }); },
  foeLess: () => { LOB.foes--; LOB.look = -1; lobbyTouched(); }, foeMore: () => { LOB.foes++; LOB.look = -1; lobbyTouched(); },
  playLess: () => { if (LOB.players.length > 2) { LOB.players.pop(); lobbyTouched(); } }, playMore: () => { if (LOB.players.length < MAX_HUMANS) { LOB.players.push({ o: freeColor(1), name: '' }); lobbyTouched(); } },
  lobMore: () => { LOB.more = !LOB.more; renderLobby(); }, endSetBtn: () => { const c = S.cfg; startDemo(); if (c.kind === 'free') newLobby('free', [{ o: 1, name: '' }]); else soloLobby(c.map); },
  lobCoop: () => { LOB.coop = !LOB.coop; lobbyTouched(); },
  lobStart: () => startLobby($('lobStart')),
  lobLink: () => { const url = roomLink(); if (navigator.share) navigator.share({ title: 'Bastion', text: `Spiel mit mir Bastion. Raum ${LOB.code}`, url }).catch(() => {}); else if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => toast('Link kopiert', 1800)); },
  foeBtn: () => { only(null); S.paused = false; },
  pauseBtn: pauseGame, viewBtn: () => { TUT.saw.viewBtn = true; toggleOverview(VIEWS[0]); }, tutBtn: startTut, newTutBtn: startTut, newSkipBtn: () => { store.set('tut', 2); only('startOv'); }, tutNext: () => tutGo(TUT.i + 1), tutSkip: () => { store.set('tut', store.get('tut', 0) || 2); toMenu(); }, tutPlayBtn: () => { toMenu(); soloLobby('fantasy'); }, tutMenuBtn: () => toMenu(), resumeBtn: resumeGame, menuBtn: toMenu, endMenuBtn: toMenu, waitMenuBtn: toMenu, endBtn: endNext,
  restartBtn: () => { const c = S.cfg; if (c.kind === 'tut') { stopTut(); return startTut(); } if (S.land) clearSave(c.map); launch($('restartBtn'), c.kind === 'daily' ? dailyCfg() : again(c), { quiet: true }); },
  faceBtn: () => { CFG.face = CFG.face === false; store.set('cfg', CFG); layoutViews(); $('faceBtn').textContent = CFG.face !== false ? 'Obere Hälfte: gedreht' : 'Obere Hälfte: normal'; },
  halfBtn: () => { CFG.half = !CFG.half; store.set('cfg', CFG); resetHud(); },
  mobBtn: () => playerMob(VIEWS[0], true),
  emoBtn: () => $('emoBar').classList.toggle('open'),
};
let resetArm = 0;
CLICK.resetBtn = () => {                 // setzt nur den gerade gespielten Fortschritt zurück, erst nach zweitem Tipp
  const b = $('resetBtn');
  if (performance.now() > resetArm) { resetArm = performance.now() + 3000; b.textContent = 'Wirklich? Nochmal tippen'; setTimeout(() => { b.textContent = 'Fortschritt zurücksetzen'; }, 3000); return; }
  S.running = false; resetArm = 0;
  if (S.land) { PROG.rounds[S.cfg.map] = 1; store.set('rounds', PROG.rounds); clearSave(S.cfg.map); } else { PROG.level = 1; store.set('level', 1); }
  toMenu();
};
for (const id in CLICK) $(id).onclick = CLICK[id];
document.querySelectorAll('.seg button').forEach(b => { b.onclick = () => { const k = b.parentNode.dataset.k || b.closest('.seg').dataset.k; LOB[k] = +b.dataset.v; lobbyTouched(); }; });
$('codeIn').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); });
EMOTES.forEach(e => { const b = document.createElement('button'); b.className = 'emo'; b.textContent = e; b.onclick = () => { $('emoBar').classList.remove('open'); if (S.net === 'client') { Net.toHost({ t: 'emo', e }); } else Net.emote(VIEWS[0].me, e); }; $('emoBar').append(b); });
function toggles() { document.querySelectorAll('[data-cfg]').forEach(b => { const on = CFG[b.dataset.cfg]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); }
document.querySelectorAll('[data-cfg]').forEach(b => { b.onclick = () => { CFG[b.dataset.cfg] = !CFG[b.dataset.cfg]; store.set('cfg', CFG); toggles(); unlockAudio(); }; });
toggles();
$('heads').innerHTML = FOES.map((_, o) => (o > 1 ? face(o) : '')).join('');
document.querySelectorAll('button').forEach(wrapButton);
// ---------- Tutorial ----------
// Kleine Übungskarte ohne echte KI. Jeder Schritt zeigt, was zu tun ist, und geht weiter, sobald es geklappt hat.
const TUT = { on: false, i: 0, t: 0, half: false, saw: {} };
const TUT_NODES = [                      // x, y, Größe, Stufe, Besitzer, Truppen, Radius
  [750, 1500, 1, 1, 1, 22, 50], [470, 1330, 0, 0, 0, 6, 40], [1030, 1340, 0, 1, 0, 7, 40], [750, 1120, 1, 2, 0, 24, 50],
  [480, 1660, 0, 1, 0, 5, 40], [690, 770, 1, 1, 2, 30, 50], [1030, 900, 2, 1, 2, 30, 62]];
const T = i => S.nodes[i], mineT = () => S.nodes.filter(n => n.owner === 1), nameT = i => T(i).c.name;
const lift = k => { for (const n of mineT()) n.count = Math.max(n.count, k); };
const TUT_STEPS = [
  { txt: () => `Willkommen! Die blaue Basis <b>${nameT(0)}</b> gehört dir. Die Zahl zeigt, wie viele Truppen dort stehen.`, next: 1, ring: () => [T(0)] },
  { txt: () => `Ziehe mit dem Finger von <b>${nameT(0)}</b> auf das graue Gebiet <b>${nameT(1)}</b>. So schickst du Truppen los.`, way: () => [T(0), T(1)], ok: () => T(1).owner === 1 },
  { txt: 'Erobert! Deine Basen bilden von selbst neue Truppen. Mehr <b>Kästchen</b> bedeuten schnelleren Nachschub, der schwarze <b>Ring</b> zeigt, wie voll die Basis ist.', next: 1, ring: () => [T(0), T(1)] },
  { txt: () => `Es geht auch mit Tippen: erst auf <b>${nameT(0)}</b>, dann auf <b>${nameT(2)}</b>.`, init: () => lift(18), tap: () => [T(0), T(2)], ok: () => T(2).owner === 1 },
  { txt: () => `<b>${nameT(3)}</b> ist stark besetzt. Wische ohne abzusetzen über mehrere eigene Basen und lass erst auf <b>${nameT(3)}</b> los. Alle greifen gemeinsam an.`, init: () => lift(18), hold: 16, way: () => [T(1), T(0), T(2), T(3)], ok: () => T(3).owner === 1 },
  { txt: 'Doppeltippe auf eine eigene Basis. Damit wählst du <b>alle</b> eigenen Basen im Bild aus.', twice: () => T(0), ok: () => VIEWS[0].tap.length > 1 },
  { txt: () => `Alle sind ausgewählt. Tippe jetzt auf <b>${nameT(4)}</b>, dann ziehen alle los.`, hold: 8, tap: () => [T(4)], ok: () => T(4).owner === 1 },
  { txt: 'Verschiebe die Karte mit einem Finger auf freier Fläche oder zoome mit zwei Fingern.', init: () => { const c = VIEWS[0].cam; TUT.cam = { x: c.x, y: c.y, z: c.z }; }, ok: () => { const c = VIEWS[0].cam, o = TUT.cam; return !VIEWS[0].ptrs.size && (Math.hypot(c.x - o.x, c.y - o.y) > 60 || Math.abs(c.z / o.z - 1) > 0.12); } },
  { txt: 'Der Knopf oben rechts zeigt die <b>ganze Karte</b>. Tippe ihn an.', btn: 'viewBtn', ok: () => TUT.saw.viewBtn, end: () => setTimeout(tutCam, 900) },
  { txt: 'Unten links stellst du ein, ob <b>alle</b> oder nur die <b>Hälfte</b> der Truppen losgehen. Probier es aus.', btn: 'halfBtn', ok: () => CFG.half, end: () => setTimeout(() => { CFG.half = false; resetHud(); }, 700) },
  { txt: () => `Oben sitzt Rot. Verteidiger sind im Vorteil: Rechne mit etwas mehr Truppen, als dort stehen. <b>Festungen</b> wie ${nameT(6)} mit gestricheltem Ring halten besonders viel aus.`, next: 1, ring: () => [T(5), T(6)] },
  { txt: () => `Achtung, Rot greift <b>${nameT(3)}</b> an! Das rote <b>!</b> warnt dich. Schick schnell Hilfe dorthin.`, init: () => { lift(16); T(3).count = 9; T(5).count = 40; order(T(5), T(3), 17, 2); }, way: () => [T(0), T(3)], ok: () => TUT.t > 1.5 && !S.units.some(u => u.o === 2) && !S.orders.some(o => o.owner === 2),
    end: () => { TUT.held = T(3).owner === 1; if (!TUT.held) { T(3).owner = 1; } T(3).count = 14; } },
  { txt: () => `${TUT.held ? 'Gut verteidigt!' : 'Knapp verloren, du bekommst das Gebiet zurück.'} Jetzt die <b>Mobilmachung</b>: Die Fahne unten rechts verlegt alle Truppen aus dem Hinterland an die Grenze. Tippe sie an.`, init: () => { lift(20); S.mob[1] = 0; TUT.mob = true; }, btn: 'mobBtn', ok: () => S.mob[1] > S.time },
  { txt: 'Deine Truppen marschieren an die Front. Zurück bleibt je Gebiet nur eine kleine Wache. Die Fahne zeigt, wann du wieder <b>mobilmachen</b> kannst.', next: 1, btn: 'mobBtn' },
  { txt: () => `Letzte Aufgabe: Besiege Rot! Greif zuerst <b>${nameT(5)}</b> an, dann die Festung <b>${nameT(6)}</b>.`, init: () => { TUT.fight = true; T(5).count = 14; T(6).count = 14; T(3).count = Math.max(T(3).count, 40); }, hold: 14, way: () => [T(3), T(5).owner === 1 ? T(6) : T(5)], ok: () => !S.nodes.some(n => n.owner === 2) },
];
function startTut() {
  TUT.half = CFG.half; CFG.half = false;
  begin({ kind: 'tut', map: 'fantasy', level: 1, diff: 0, seed: 7, look: 4711, humans: [1], foes: [2], nodes: TUT_NODES.map(n => n.slice()), set: { mob: 30 } });
  S.ais = []; S.mob[1] = 1e9; Object.assign(TUT, { on: true, i: -1, t: 0, saw: {}, fight: false, mob: false, held: true });
  only(null); document.body.classList.add('tut'); $('toast').classList.remove('show'); tutGo(0); tutCam(true);
}
function stopTut() {
  if (!TUT.on) return;
  TUT.on = false; CFG.half = TUT.half; store.set('cfg', CFG); document.body.classList.remove('tut', 'tutmob'); $('tutBox').classList.remove('show'); tutMark(null);
}
function tutMark(id) { document.querySelectorAll('.pulse').forEach(e => e.classList.remove('pulse')); if (id) $(id).classList.add('pulse'); }
function tutGo(i) {
  const old = TUT_STEPS[TUT.i]; if (old && old.end) old.end();
  if (i >= TUT_STEPS.length) return tutDone();
  TUT.i = i; TUT.t = 0; const s = TUT_STEPS[i]; if (s.init) s.init();
  $('tutTxt').innerHTML = typeof s.txt === 'function' ? s.txt() : s.txt; $('tutNum').textContent = `${i + 1} / ${TUT_STEPS.length}`; $('tutNextRow').style.display = s.next ? '' : 'none';
  document.body.classList.toggle('tutmob', TUT.mob);
  const b = $('tutBox'); b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); tutMark(s.btn); if (i) sound('select');
}
function tutTick(dt) {
  const s = TUT_STEPS[TUT.i]; TUT.t += dt;
  for (const n of S.nodes) {             // niemand kann sich festfahren: eigene Basen füllen sich schnell, Rot bleibt bis zum Schluss uneinnehmbar
    if (n.owner === 1 && n.count < (s.hold || 14)) n.count += dt * 5;
    if (n.owner === 2 && !TUT.fight) n.count = Math.max(n.count, 40);
  }
  if (S.nodes[3].owner !== 1 && TUT.i > 11) { S.nodes[3].owner = 1; S.nodes[3].count = 14; }
  if (s.ok && TUT.t > 0.6 && s.ok()) tutGo(TUT.i + 1);
}
function tutCam(jump) {                  // die Übungskarte passt unter die Sprechblase
  if (!TUT.on) return;
  const v = VIEWS[0], h = $('tutBox').offsetHeight || 150, top = v.top + h + 16, free = v.h - top - v.bot - 24, z = clamp(Math.min(v.w / 800, free / 1130), v.zMin, v.zMax);
  const c = { z, x: 750, y: 1205 - (top + free / 2 - v.h / 2) / z }; if (jump) Object.assign(v.cam, c, { anim: null }); else v.cam.anim = c;
}
function tutDone() {
  const first = !PROG_M.tut; if (first) { PROG_M.tut = dayKey(); store.set('medals', PROG_M); }
  store.set('tut', 1); stopTut(); S.running = false; S.over = true; keepAwake(false); sound('win'); haptic('win'); confetti(); setTimeout(() => { if (!S.demo) only('tutOv'); }, 900);
}
// Zeigefinger, der die Bewegung vormacht; Ringe um Basen, von denen die Rede ist
function drawTut(f) {
  if (!TUT.on) return;
  const s = TUT_STEPS[TUT.i], now = calm ? 0.8 : performance.now() / 1000, busy = V.drag && V.drag.moved;
  const glow = n => { ring(n.x, n.y, n.r + (24 + 7 * Math.sin(now * 5)) * f); ctx.setLineDash([]); ctx.strokeStyle = INK; ctx.lineWidth = 11 * f; ctx.stroke(); ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 6 * f; ctx.stroke(); };
  const hand = (x, y, press) => {
    const k = 1.35 * f * (press ? 0.9 : 1); ctx.save(); ctx.translate(x, y);
    if (press) { ring(0, 0, 26 * f); ctx.fillStyle = 'rgba(17,17,17,.25)'; ctx.fill(); }
    ctx.scale(k, k); ctx.rotate(-0.25); ctx.beginPath(); ctx.moveTo(-7, 4); ctx.arc(0, 0, 8, Math.PI, 0); ctx.lineTo(8, 24); ctx.lineTo(24, 28); ctx.quadraticCurveTo(31, 31, 29, 41); ctx.lineTo(25, 62); ctx.lineTo(-6, 62); ctx.lineTo(-20, 38); ctx.quadraticCurveTo(-20, 28, -8, 34); ctx.closePath();
    ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore();
  };
  if (s.ring) s.ring().forEach(glow);
  if (busy) return;
  if (s.way) {
    const p = s.way(), n = p.length - 1, q = Math.min(1, (now % (1 + n * 0.7)) / (n * 0.7)), a = Math.min(n - 1, Math.floor(q * n)), k = q * n - a;
    ctx.beginPath(); p.forEach((m, i) => (i ? ctx.lineTo(m.x, m.y) : ctx.moveTo(m.x, m.y))); ctx.setLineDash([16 * f, 12 * f]); ctx.lineCap = 'butt'; ctx.strokeStyle = INK; ctx.lineWidth = 10 * f; ctx.stroke(); ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 5 * f; ctx.stroke(); ctx.setLineDash([]);
    glow(p[n]); hand(p[a].x + (p[a + 1].x - p[a].x) * k, p[a].y + (p[a + 1].y - p[a].y) * k, true);
  } else if (s.tap) {
    const p = s.tap(), sel = p.length > 1 && VIEWS[0].tap.length ? p[1] : p[0]; glow(sel); hand(sel.x, sel.y, now % 1 < 0.35);
  } else if (s.twice) { const m = s.twice(), q = now % 1.5; glow(m); hand(m.x, m.y, q < 0.15 || q > 0.3 && q < 0.45); }
}
// ---------- Introanimation ----------
// Eine Basis fällt ins Bild, ihre Truppen erobern sieben Felder und decken dabei den Namen auf. Antippen überspringt.
function playIntro(done) {
  const el = $('intro'), g = el.getContext('2d'), word = 'BASTION', heads = [];
  let t0 = 0, open = 0, menu = false;
  const W = SW, H = SH; el.width = W * dpr; el.height = H * dpr; el.style.display = 'block';
  for (let o = 2; o < COLORS.length; o++) { const im = new Image(); im.src = 'data:image/svg+xml,' + encodeURIComponent(face(o).replace('<svg ', '<svg width="160" height="160" ').replace('<rect', '<style>.s{stroke:#111;stroke-width:2.5}.l{stroke:#111;stroke-width:3;stroke-linecap:round;fill:none}.w{stroke:#fff}</style><rect')); heads.push(im); }
  const s = Math.min((W - 34) / 7 - 5, 104), gap = s * 0.09, x0 = (W - 7 * s - 6 * gap) / 2, y0 = H * 0.4 - s / 2, bx = W / 2, by = Math.min(H * 0.72, y0 + s * 5), R = s * 0.72;
  const back = q => 1 + 2.7 * (q - 1) ** 3 + 1.7 * (q - 1) ** 2, pos = (t, a, d) => clamp((t - a) / d, 0, 1), out = q => 1 - (1 - q) ** 3;
  const hitAt = i => 1.02 + i * 0.115, HEAD = 2.0, SLAM = 2.35, IRIS = 3.0, bits = [], hit = new Set();
  const block = (x, y, w, h, r, col, sh) => { const p = new Path2D(); p.moveTo(x + r, y); p.arcTo(x + w, y, x + w, y + h, r); p.arcTo(x + w, y + h, x, y + h, r); p.arcTo(x, y + h, x, y, r); p.arcTo(x, y, x + w, y, r); p.closePath(); if (sh) { g.save(); g.translate(sh, sh); g.fillStyle = INK; g.fill(p); g.restore(); } g.fillStyle = col; g.fill(p); g.strokeStyle = INK; g.lineWidth = Math.max(3, s * 0.06); g.stroke(p); };
  const skip = () => { if (!open) open = performance.now(); };
  el.onpointerdown = skip;
  function frame(now) {
    if (!t0) t0 = now;
    const t = (now - t0) / 1000;
    if (t > IRIS && !open) open = now;
    const iris = open ? out(clamp((now - open) / 620, 0, 1)) : 0;
    if (open && !menu) { menu = true; done(); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, W, H);
    g.fillStyle = '#ffd23f'; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(17,17,17,.13)'; g.beginPath(); for (let y = 12; y < H; y += 24) for (let x = 12; x < W; x += 24) { g.moveTo(x + 2, y); g.arc(x, y, 2, 0, 7); } g.fill();
    const slam = pos(t, SLAM, 0.4), kick = slam > 0 && slam < 1 ? Math.sin(slam * 24) * (1 - slam) * 9 : 0;
    g.save(); g.translate(kick, kick * 0.6); g.lineJoin = 'round';
    for (let i = 0; i < 8; i++) {        // die Gegner schauen hinter den Feldern hervor
      const q = pos(t, HEAD + (i * 5 % 8) * 0.035, 0.32); if (!q || !heads[i].complete) continue;
      const w = s * 0.82, x = W / 2 + (i - 3.5) * Math.min(s * 1.02, W / 8.4) - w / 2; g.drawImage(heads[i], x, y0 + 4 - back(q) * w * 0.86, w, w);
    }
    for (let i = 0; i < 7; i++) {        // Felder und Buchstaben
      const q = pos(t, 0.3 + i * 0.045, 0.3); if (!q) continue;
      const h = pos(t, hitAt(i), 0.42), on = t >= hitAt(i), x = x0 + i * (s + gap), pop = back(q) * (on && h < 1 ? 1 + 0.42 * Math.exp(-5 * h) * Math.cos(h * 12) : 1) * (1 + (slam > 0 && slam < 1 ? 0.13 * (1 - slam) : 0));
      g.save(); g.translate(x + s / 2, y0 + s / 2); g.scale(pop, pop);
      block(-s / 2, -s / 2, s, s, s * 0.17, on ? COLORS[i + 1] : '#fff', s * 0.09);
      if (on) { g.font = `900 ${s * 0.72}px -apple-system, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.strokeStyle = INK; g.lineWidth = s * 0.15; g.strokeText(word[i], 0, s * 0.05); g.fillStyle = '#fff'; g.fillText(word[i], 0, s * 0.05); }
      else { g.fillStyle = INK; for (let k = -1; k <= 1; k++) g.fillRect(k * s * 0.2 - s * 0.05, -s * 0.05, s * 0.1, s * 0.1); }
      g.restore();
      if (on && !hit.has(i)) { hit.add(i); sound('capture'); for (let k = 0; k < 9; k++) { const a = Math.random() * 6.3, v = 120 + Math.random() * 260; bits.push({ x: x + s / 2, y: y0 + s / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, r: a, s: 6 + Math.random() * 8, c: k % 2 ? '#fff' : COLORS[i + 1], t }); } }
    }
    for (let i = 0; i < 7; i++) for (let k = 0; k < 9; k++) {   // Truppen
      const q = pos(t, hitAt(i) - 0.42 + k * 0.022, 0.42); if (!q || q >= 1) continue;
      const tx = x0 + i * (s + gap) + s / 2, ty = y0 + s / 2, a = Math.atan2(ty - by, tx - bx), side = (k % 3 - 1) * 11;
      g.beginPath(); g.arc(bx + (tx - bx) * q - Math.sin(a) * side, by + (ty - by) * q + Math.cos(a) * side, 5.5, 0, 7); g.fillStyle = COLORS[1]; g.fill(); g.strokeStyle = INK; g.lineWidth = 3; g.stroke();
    }
    const d = pos(t, 0, 0.42);           // die eigene Basis
    if (d > 0) {
      const y = by - (1 - (d < 0.6 ? (d / 0.6) ** 2 : 1 - 0.16 * Math.sin((d - 0.6) / 0.4 * Math.PI))) * (by + R * 2), left = Math.round(63 - 63 * pos(t, 0.6, 1.1) + 21 * pos(t, 1.9, 0.9));
      g.beginPath(); g.arc(bx + R * 0.16, y + R * 0.18, R, 0, 7); g.fillStyle = INK; g.fill();
      g.beginPath(); g.arc(bx, y, R, 0, 7); g.fillStyle = COLORS[1]; g.fill(); g.strokeStyle = INK; g.lineWidth = R * 0.11; g.stroke();
      g.beginPath(); g.arc(bx, y, R * 1.22, -Math.PI / 2, -Math.PI / 2 + left / 63 * Math.PI * 2); g.lineWidth = R * 0.12; g.stroke();
      g.font = `900 ${R * 0.8}px -apple-system, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = R * 0.17; g.strokeText(left, bx, y); g.fillStyle = '#fff'; g.fillText(left, bx, y);
    }
    const tag = pos(t, SLAM + 0.08, 0.3);
    if (tag) { g.save(); g.translate(W / 2, y0 + s * 1.62); g.scale(back(tag), back(tag)); g.rotate(-0.035); g.font = `900 ${Math.max(15, s * 0.3)}px -apple-system, system-ui, sans-serif`; const tw = g.measureText('Gebiet für Gebiet').width + s * 0.5, th = Math.max(34, s * 0.62); block(-tw / 2, -th / 2, tw, th, th * 0.3, '#fff', 4); g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Gebiet für Gebiet', 0, 1); g.restore(); }
    for (const b of bits) { const q = t - b.t; if (q > 0.9) continue; g.save(); g.translate(b.x + b.vx * q, b.y + b.vy * q + 420 * q * q); g.rotate(b.r + q * 9); g.globalAlpha = clamp(3 - q * 3.4, 0, 1); g.fillStyle = b.c; g.strokeStyle = INK; g.lineWidth = 2; g.fillRect(-b.s / 2, -b.s / 2, b.s, b.s); g.strokeRect(-b.s / 2, -b.s / 2, b.s, b.s); g.restore(); }
    g.restore();
    if (open) {                          // Blende öffnet sich auf das Spiel
      const r = iris * Math.hypot(W, H) * 0.56; g.globalAlpha = 1; g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; g.beginPath(); g.arc(W / 2, H * 0.45, r, 0, 7); g.fill();
      g.globalCompositeOperation = 'source-over'; g.strokeStyle = INK; g.lineWidth = 12 * (1 - iris) + 4; g.beginPath(); g.arc(W / 2, H * 0.45, r, 0, 7); g.stroke();
      if (iris >= 1) { el.remove(); return; }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
// ---------- Hauptschleife und Start ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
  if (S.net === 'client') Net.clientTick(dt); else if (Net.role === 'host') Net.tick(dt); else if (Net.role === 'client') Net.clientTick(dt);
  if (S.running && !S.paused) { step(dt * S.speed); if (S.running) watch(dt); if (TUT.on) tutTick(dt); }
  else if (S.demo && !S.over && !document.hidden) step(dt);
  updateFx(dt); for (const v of VIEWS) updateCamera(v, dt);
  if (S.running) hud();
  draw();
  requestAnimationFrame(frame);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (S.running && !S.paused && S.net !== 'client') pauseGame(); saveGame(); }
  else if (S.running) keepAwake(true);
});
window.addEventListener('pagehide', () => { saveGame(); if (Net.role === 'client') Net.toHost({ t: 'bye' }); });

// Neue Version: im Menü sofort übernehmen, sonst beim nächsten Weg ins Menü
let updateReady = false;
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had) return; updateReady = true; if (S.demo && !Net.role) location.reload(); });
  // Beim Start und bei jeder Rückkehr in die App nach einer neuen Version sehen
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').then(reg => {
    const look = () => { if (!document.hidden) reg.update().catch(() => {}); };
    look(); document.addEventListener('visibilitychange', look);
  }).catch(() => {}));
}

const roomArg = (new URLSearchParams(location.search).get('raum') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
VIEWS = [newView(1)]; V = VIEWS[0]; resize(); startDemo(); menuLabels(); only(null);
requestAnimationFrame(frame);
const opening = () => {
  if (roomArg.length === 4) { history.replaceState(null, '', location.pathname); CLICK.multiBtn(); $('codeIn').value = roomArg; $('multiMsg').textContent = 'Du wurdest eingeladen. Tippe auf Beitreten.'; } else only(!store.get('tut', 0) && !TOTAL.games && PROG.level === 1 && !crowns() && (!window.BASTION_NOINTRO || window.BASTION_NEW) ? 'newOv' : 'startOv');
};
if (calm || roomArg || window.BASTION_NOINTRO) { $('intro').remove(); opening(); } else playIntro(opening);

// Für Tests
window.__bastion = { placeNames, NAME_A, NAME_B, NAME_NO, S, CFG, PROG, LT, FOES, Net, LOB, FX, MEDALS, TOTAL, step, order, aiThink, aiThinkLand, aiGenius, mobilize, mobPlan, mobReady, startTut, TUT, TUT_STEPS, XT, X, begin, soloLobby, newLobby, startLobby, setupGame, startDemo, soloCfg, finish, toMenu, only, miniHud, fantasyGeo, toScreen: (p, i = 0) => toScreen(p, VIEWS[i]), get GEO() { return GEO; }, get VIEWS() { return VIEWS; }, get AC() { return AC; } };
})();
