// Coin Rush 2D: the same race as the 3D game (same rails, rider, bot brain, coins, bumps),
// drawn top-down on a canvas so gameplay ideas are quick to try. `?3d` opens the 3D game.
import * as THREE from 'three';
import { Track, TurnClass, Exit, Poly } from './track';
import { Rider } from './rider';
import { BotBrain } from './bot';
import { Input } from './input';
import { Audio } from './audio';
import { Tuning, buildPanel, loadTuning } from './tuning';
import { buildLabel, watchForUpdates } from './version';

type State = 'menu' | 'playing' | 'paused' | 'over';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const COL = { bg: '#1b2030', grid: 'rgba(255,255,255,0.035)', rail: '#8f98ab', railEdge: '#0e1119', raised: '#b9c1d1', node: '#3a4256', next: '#5fd0ff' };

const t: Tuning = loadTuning();
const track = new Track();
const audio = new Audio();
const params = new URLSearchParams(location.search);
const timeScale = Number(params.get('timescale') ?? 1) || 1;

// Canvas.
const canvas = document.createElement('canvas');
$('app').appendChild(canvas);
const ctx = canvas.getContext('2d')!;
let W = 0;
let H = 0;
let dpr = 1;
function resize(): void {
  dpr = Math.min(window.devicePixelRatio || 1, 3);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
}
window.addEventListener('resize', resize);
resize();

// Level bounds (x right, z down the screen, like looking down from above).
const bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
for (const e of track.edges) for (const p of e.poly.pts) {
  bounds.minX = Math.min(bounds.minX, p.x);
  bounds.maxX = Math.max(bounds.maxX, p.x);
  bounds.minZ = Math.min(bounds.minZ, p.z);
  bounds.maxZ = Math.max(bounds.maxZ, p.z);
}
const lowY = Math.min(...track.edges.flatMap((e) => e.poly.pts.map((p) => p.y)));

// Robots.
const player = new Rider(track);
const bot = new Rider(track);
const brain = new BotBrain(track, {
  get lookAheadLegs() { return t.botLookAheadLegs; },
  get falloff() { return t.botFalloff; },
  get yourCoinsWeight() { return t.botYourCoinsWeight; },
  get mistakes() { return t.botMistakes; },
});
const autoBrain = params.has('auto') ? new BotBrain(track, { lookAheadLegs: 4, falloff: 30, yourCoinsWeight: 0.33, mistakes: 0 }) : null;

function applyTuning(): void {
  audio.setVolumes(t.volume, t.music, t.musicVolume);
  player.topSpeed = t.playerSpeed;
  player.accelTime = t.accelTime;
  bot.topSpeed = t.playerSpeed * t.botSpeedShare;
  bot.accelTime = t.accelTime;
  document.documentElement.style.setProperty('--you', t.you);
  document.documentElement.style.setProperty('--bot', t.bot);
}

// Race state (same rules as the 3D game).
let state: State = 'menu';
let alive: boolean[] = [];
let pop: number[] = []; // Coin pop-in / pick-up animation, 0..1.
let score = { you: 0, bot: 0 };
let queue: TurnClass | null = null;
/** Screen-direction swipes: the wanted travel direction on the map. */
const want = new THREE.Vector3();
let wantSet = false;
let combo = 0;
let lastCoinAt = -10;
let bumpCooldown = 0;
let shake = 0;
let leader: 'you' | 'bot' | null = null;
let finalStretch = false;
let winner: 'you' | 'bot' = 'you';
let firstSwipeDone = false;
let raceTime = 0;
const stats = JSON.parse(localStorage.getItem('coinrush.stats') ?? '{"streak":0,"best":0}') as { streak: number; best: number };

function resetCoins(every: number): void {
  alive = track.coins.map((_, i) => i % every === 0);
  pop = alive.map((a) => (a ? 0 : 1));
}
const coinsLeft = () => alive.filter(Boolean).length;

function startMenu(): void {
  state = 'menu';
  resetCoins(Math.max(1, Math.round(t.coinEvery)));
  bot.park(track.botHome, track.startPort(track.botHome));
  player.park(track.spawns[0], track.startPort(track.spawns[0]));
  audio.setIntense(false);
  show('menu');
  $('menu-best').textContent = stats.streak > 0 ? `${stats.streak} WIN${stats.streak > 1 ? 'S' : ''} IN A ROW` : stats.best > 0 ? `BEST RUN ${stats.best}` : '';
}

function startRace(): void {
  audio.unlock();
  resetCoins(Math.max(1, Math.round(t.coinEvery)));
  score = { you: 0, bot: 0 };
  combo = 0;
  queue = null;
  wantSet = false;
  leader = null;
  finalStretch = false;
  raceTime = 0;
  firstSwipeDone = false;
  brain.reset();
  autoBrain?.reset();
  const spawns = track.spawns;
  const mine = spawns[Math.floor(Math.random() * spawns.length)];
  const p = track.nodes[mine].pos;
  let far = spawns[0];
  for (const s of spawns) if (track.nodes[s].pos.distanceTo(p) > track.nodes[far].pos.distanceTo(p)) far = s;
  player.park(mine, track.startPort(mine));
  bot.park(far, track.startPort(far));
  view.init = false;
  applyTuning();
  audio.setIntense(false);
  audio.go();
  state = 'playing';
  show('hud');
  hint('Swipe to go', true);
  updateHud();
}

function endRace(): void {
  state = 'over';
  winner = score.you > score.bot ? 'you' : 'bot';
  if (winner === 'you') {
    stats.streak++;
    stats.best = Math.max(stats.best, stats.streak);
    audio.win();
  } else {
    stats.streak = 0;
    audio.lose();
  }
  localStorage.setItem('coinrush.stats', JSON.stringify(stats));
  audio.setIntense(false);
  hint('', false);
  setTimeout(() => {
    if (state !== 'over') return;
    $('res-title').textContent = winner === 'you' ? 'YOU WIN' : 'BOT WINS';
    $('res-title').className = winner;
    $('res-you').textContent = String(score.you);
    $('res-bot').textContent = String(score.bot);
    $('res-streak').textContent = String(stats.streak);
    $('res-best').textContent = String(stats.best);
    $('res-newbest').style.display = winner === 'you' && stats.streak === stats.best && stats.best > 1 ? 'block' : 'none';
    show('results');
  }, 1000);
}

function show(screen: 'menu' | 'hud' | 'results' | 'pause'): void {
  for (const s of ['menu', 'hud', 'results', 'pause']) $(s).classList.toggle('on', s === screen || (screen === 'pause' && s === 'hud'));
}

let hintTimer = 0;
function hint(text: string, sticky: boolean): void {
  const el = $('hint');
  el.textContent = text;
  el.classList.toggle('on', !!text);
  clearTimeout(hintTimer);
  if (text && !sticky) hintTimer = window.setTimeout(() => el.classList.remove('on'), 3200);
}

let calloutTimer = 0;
function callout(text: string, cls: string): void {
  const el = $('callout');
  el.textContent = text;
  el.className = `on ${cls}`;
  void el.offsetWidth;
  el.classList.add('pop');
  clearTimeout(calloutTimer);
  calloutTimer = window.setTimeout(() => (el.className = ''), 1500);
}

function updateHud(): void {
  $('you-score').textContent = String(score.you);
  $('bot-score').textContent = String(score.bot);
  const total = Math.max(1, track.coins.filter((_, i) => i % Math.max(1, Math.round(t.coinEvery)) === 0).length);
  $('bar-you').style.width = `${(score.you / total) * 100}%`;
  $('bar-bot').style.width = `${(score.bot / total) * 100}%`;
  $('left').textContent = `${coinsLeft()} LEFT`;
  $('arrow').className = queue ? `on ${queue}` : '';
}

// View: the whole map, or zoomed in on you and turning with you.
const view = { cx: 0, cz: 0, scale: 1, rot: 0, init: false };
function updateView(dt: number): void {
  const top = 96; // Room for the score panel.
  if (t.view2d === 'follow' && state !== 'menu') {
    const target = state === 'over' && winner === 'bot' ? bot : player;
    const want = -Math.PI / 2 - Math.atan2(target.heading.z, target.heading.x);
    if (!view.init) {
      view.cx = target.pos.x;
      view.cz = target.pos.z;
      view.rot = want;
      view.init = true;
    }
    const k = 1 - Math.exp(-dt * 8);
    view.cx += (target.pos.x - view.cx) * k;
    view.cz += (target.pos.z - view.cz) * k;
    let d = want - view.rot;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    view.rot += d * (1 - Math.exp(-dt * t.camTurn));
    view.scale = t.zoom2d;
  } else {
    const pad = 14;
    const w = bounds.maxX - bounds.minX + 4;
    const h = bounds.maxZ - bounds.minZ + 4;
    view.scale = Math.min((W - pad * 2) / w, (H - top - pad * 2) / h);
    view.cx = (bounds.minX + bounds.maxX) / 2;
    view.cz = (bounds.minZ + bounds.maxZ) / 2;
    view.rot = 0;
    view.init = false;
  }
}
/** Screen centre of the view (the follow view keeps you a bit below the middle). */
function viewCentre(): [number, number] {
  if (t.view2d === 'follow' && state !== 'menu') return [W / 2, H * 0.6];
  return [W / 2, 96 + (H - 96) / 2];
}
function toScreen(x: number, z: number): [number, number] {
  const c = Math.cos(view.rot);
  const s = Math.sin(view.rot);
  const dx = x - view.cx;
  const dz = z - view.cz;
  const [ox, oy] = viewCentre();
  return [ox + (dx * c - dz * s) * view.scale, oy + (dx * s + dz * c) * view.scale];
}

// Player steering. Robot swipes work like the 3D game; screen swipes pick the exit that points
// most like the swipe on screen.
const SWIPE_DIR: Record<TurnClass, [number, number]> = { straight: [0, -1], back: [0, 1], left: [-1, 0], right: [1, 0] };
function playerChoose(r: Rider): Exit | null {
  if (t.controls2d === 'screen') {
    if (!wantSet) return null;
    const [n, p] = r.ahead();
    let best: Exit | null = null;
    let bestDot = 0.45;
    const exits = r.mode === 'parked' ? track.exits(n, -1) : track.exits(n, p);
    for (const e of exits) {
      const d = e.out.x * want.x + e.out.z * want.z;
      if (d > bestDot) {
        bestDot = d;
        best = e;
      }
    }
    return best;
  }
  if (!queue) return null;
  const [n, p] = r.ahead();
  if (r.mode === 'parked') {
    if (queue === 'back' && r.arrival >= 0) return track.exits(n, -1).find((e) => e.port === r.arrival) ?? null;
    return track.exits(n, r.arrival).find((e) => track.classify(r.heading, e.out) === queue) ?? null;
  }
  const h = r.headingInto();
  return track.exits(n, p).find((e) => track.classify(h, e.out) === queue) ?? null;
}

const input = new Input($('app'));
input.onSwipe = (d) => {
  if (state !== 'playing') {
    if (state === 'menu') startRace();
    return;
  }
  audio.unlock();
  audio.turn();
  if (!firstSwipeDone) {
    firstSwipeDone = true;
    hint(t.controls2d === 'screen' ? 'Swipe the way you want to go at the next junction' : 'Swipe left or right before a junction to turn', false);
  }
  queue = d;
  if (t.controls2d === 'screen') {
    // Screen direction -> map direction (undo the view's turn).
    const [sx, sy] = SWIPE_DIR[d];
    const c = Math.cos(-view.rot);
    const s = Math.sin(-view.rot);
    want.set(sx * c - sy * s, 0, sx * s + sy * c);
    wantSet = true;
    // Swiping against your travel direction turns you round on the rail.
    if (player.mode !== 'parked' && want.dot(player.heading) < -0.7) {
      player.reverse();
      wantSet = false;
      queue = null;
    }
  } else if (d === 'back' && player.mode !== 'parked') {
    player.reverse();
    queue = null;
  }
  updateHud();
};
input.onTap = () => {
  if (state === 'menu') startRace();
};

$('pause-btn').addEventListener('click', () => {
  if (state !== 'playing') return;
  state = 'paused';
  show('pause');
});
$('resume').addEventListener('click', () => {
  state = 'playing';
  show('hud');
});
$('restart').addEventListener('click', () => startRace());
$('to-menu').addEventListener('click', () => startMenu());
$('again').addEventListener('click', () => startRace());
$('res-menu').addEventListener('click', () => startMenu());
for (const id of ['pause-btn', 'resume', 'restart', 'to-menu', 'again', 'res-menu', 'tune-btn']) {
  $(id).addEventListener('pointerdown', (e) => e.stopPropagation());
}
const gui = buildPanel(t, () => applyTuning(), () => startRace(), '2d');
$('tune-btn').addEventListener('click', () => {
  if (gui._hidden) gui.show();
  else gui.hide();
});
gui.domElement.addEventListener('pointerdown', (e) => e.stopPropagation());

// Effects: rings where coins are taken and robots bump.
const rings: { x: number; z: number; age: number; color: string; size: number }[] = [];

// Pickups and contacts (same as the 3D game).
const tmp = new THREE.Vector3();
function pickups(r: Rider, who: 'you' | 'bot'): void {
  for (let i = 0; i < alive.length; i++) {
    if (!alive[i]) continue;
    const c = track.coins[i].pos;
    if (Math.hypot(c.x - r.pos.x, c.z - r.pos.z) > 1.0 || Math.abs(c.y - 1.03 - r.pos.y) > 1.5) continue;
    alive[i] = false;
    pop[i] = 0;
    rings.push({ x: c.x, z: c.z, age: 0, color: who === 'you' ? t.coin : t.bot, size: 1.6 });
    if (who === 'you') {
      combo = raceTime - lastCoinAt < 0.6 ? combo + 1 : 0;
      lastCoinAt = raceTime;
      score.you++;
      audio.coin(combo);
    } else {
      score.bot++;
      audio.botCoin();
    }
  }
}

function contacts(dt: number): void {
  bumpCooldown -= dt;
  if (bumpCooldown > 0) return;
  if (player.pos.distanceTo(bot.pos) > 1.25) return;
  const toBot = tmp.subVectors(bot.pos, player.pos).normalize();
  const pv = player.tan.clone().multiplyScalar(player.speed);
  const bv = bot.tan.clone().multiplyScalar(bot.speed);
  const pIn = pv.dot(toBot) > 0.3;
  const bIn = bv.dot(toBot) < -0.3;
  if (!pIn && !bIn) return;
  const k = t.bounce;
  if (pIn) player.speed = -(Math.abs(player.speed) * k + 2 * k);
  if (bIn) bot.speed = -(Math.abs(bot.speed) * k + 2 * k);
  bumpCooldown = 0.5;
  shake = 1;
  audio.bump();
  rings.push({ x: (player.pos.x + bot.pos.x) / 2, z: (player.pos.z + bot.pos.z) / 2, age: 0, color: '#ffffff', size: 3 });
  if (navigator.vibrate) navigator.vibrate(40);
}

// Drawing.
function polyPath(p: Poly): void {
  ctx.beginPath();
  p.pts.forEach((q, k) => {
    const [x, y] = toScreen(q.x, q.z);
    if (k) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  });
}

function drawTrack(): void {
  const s = view.scale;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Junction pads.
  ctx.fillStyle = COL.node;
  for (const n of track.nodes) {
    const [x, y] = toScreen(n.pos.x, n.pos.z);
    ctx.beginPath();
    ctx.arc(x, y, s * 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // Rails: dark edge, then the rail (lighter where it is raised).
  for (const e of track.edges) {
    polyPath(e.poly);
    ctx.strokeStyle = COL.railEdge;
    ctx.lineWidth = s * 1.15;
    ctx.stroke();
  }
  for (const e of track.edges) {
    const raised = e.poly.pts.some((p) => p.y > lowY + 0.5);
    polyPath(e.poly);
    ctx.strokeStyle = raised ? COL.raised : COL.rail;
    ctx.lineWidth = s * 0.55;
    ctx.stroke();
  }
  // The rail you picked.
  if (t.showNext2d && (state === 'playing' || state === 'paused')) {
    const edges = [player.mode === 'turn' ? player.turn?.edge : player.mode === 'edge' ? player.edge : undefined, player.next?.edge];
    ctx.strokeStyle = COL.next;
    ctx.lineWidth = s * 0.35;
    ctx.shadowColor = COL.next;
    ctx.shadowBlur = 8 * dpr;
    for (const e of edges) {
      if (e === undefined) continue;
      polyPath(track.edges[e].poly);
      ctx.stroke();
    }
    if (player.mode === 'turn' && player.turn) {
      polyPath(player.turn.poly);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  }
}

function drawCoins(dt: number): void {
  const s = view.scale;
  const r = (t.coin2d / 2) * s;
  for (let i = 0; i < track.coins.length; i++) {
    if (alive[i]) pop[i] = Math.min(1, pop[i] + dt * 3);
    if (!alive[i]) continue;
    const c = track.coins[i].pos;
    const [x, y] = toScreen(c.x, c.z);
    const k = pop[i];
    ctx.fillStyle = '#a87400';
    ctx.beginPath();
    ctx.arc(x, y, r * k + 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = t.coin;
    ctx.beginPath();
    ctx.arc(x, y, r * k * 0.8, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawRobot(r: Rider, color: string, body: string): void {
  const s = view.scale;
  const [x, y] = toScreen(r.pos.x, r.pos.z);
  const size = Math.max(t.robot2d * s, 14);
  const a = Math.atan2(r.tan.z, r.tan.x) + view.rot;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.shadowColor = color;
  ctx.shadowBlur = 10 * dpr;
  ctx.fillStyle = body;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, size * 0.14);
  ctx.beginPath();
  ctx.roundRect(-size * 0.5, -size * 0.42, size, size * 0.84, size * 0.22);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  // Nose: which way it faces.
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(size * 0.62, 0);
  ctx.lineTo(size * 0.2, -size * 0.26);
  ctx.lineTo(size * 0.2, size * 0.26);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawRings(dt: number): void {
  const s = view.scale;
  for (let i = rings.length - 1; i >= 0; i--) {
    const g = rings[i];
    g.age += dt * 2.5;
    if (g.age >= 1) {
      rings.splice(i, 1);
      continue;
    }
    const [x, y] = toScreen(g.x, g.z);
    ctx.globalAlpha = 1 - g.age;
    ctx.strokeStyle = g.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, (0.4 + g.age) * g.size * s, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

// The bot's marker on the screen edge when it is off screen (follow view).
const badge = $('badge');
function updateBadge(): void {
  if ((state !== 'playing' && state !== 'paused') || t.view2d !== 'follow') {
    badge.style.display = 'none';
    return;
  }
  let [x, y] = toScreen(bot.pos.x, bot.pos.z);
  const m = 24;
  const onScreen = x > m && x < W - m && y > 96 && y < H - m;
  if (onScreen) {
    badge.style.display = 'none';
    return;
  }
  const [ox, oy] = viewCentre();
  const dx = x - ox;
  const dy = y - oy;
  const f = Math.min((W / 2 - m) / Math.max(Math.abs(dx), 1e-3), (dy < 0 ? oy - 110 : H - oy - m) / Math.max(Math.abs(dy), 1e-3), 1);
  x = ox + dx * f;
  y = oy + dy * f;
  badge.style.display = 'block';
  badge.classList.add('edge');
  badge.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${Math.atan2(dy, dx) + Math.PI / 2}rad)`;
}

function draw(dt: number): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (shake > 0) {
    ctx.translate((Math.random() - 0.5) * shake * 6, (Math.random() - 0.5) * shake * 6);
    shake = Math.max(0, shake - dt * 3);
  }
  ctx.fillStyle = COL.bg;
  ctx.fillRect(-20, -20, W + 40, H + 40);
  // A faint 5 m grid helps read speed in the follow view.
  ctx.strokeStyle = COL.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = Math.floor(bounds.minX / 5) * 5 - 20; gx <= bounds.maxX + 20; gx += 5) {
    const [x0, y0] = toScreen(gx, bounds.minZ - 20);
    const [x1, y1] = toScreen(gx, bounds.maxZ + 20);
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  }
  for (let gz = Math.floor(bounds.minZ / 5) * 5 - 20; gz <= bounds.maxZ + 20; gz += 5) {
    const [x0, y0] = toScreen(bounds.minX - 20, gz);
    const [x1, y1] = toScreen(bounds.maxX + 20, gz);
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  }
  ctx.stroke();
  drawTrack();
  drawCoins(dt);
  drawRings(dt);
  drawRobot(bot, t.bot, '#3a2a22');
  if (state !== 'menu') drawRobot(player, t.you, '#1e2a3d');
}

// FPS counter.
const fpsEl = $('fps');
const fps = { frames: 0, time: 0, worst: 0 };
function countFps(raw: number): void {
  fpsEl.style.display = t.showFps ? 'block' : 'none';
  if (!t.showFps) return;
  fps.frames++;
  fps.time += raw;
  fps.worst = Math.max(fps.worst, raw);
  if (fps.time < 0.5) return;
  const avg = fps.frames / fps.time;
  fpsEl.textContent = `${Math.round(avg)} FPS · ${((fps.time / fps.frames) * 1000).toFixed(1)} ms · worst ${(fps.worst * 1000).toFixed(0)} ms`;
  fpsEl.className = avg >= 55 ? 'good' : avg >= 30 ? 'ok' : 'bad';
  fps.frames = 0;
  fps.time = 0;
  fps.worst = 0;
}

let last = performance.now();
function frame(now: number): void {
  requestAnimationFrame(frame);
  const raw = Math.max(0, (now - last) / 1000);
  last = now;
  countFps(raw);
  const dt = Math.min(raw, 1 / 20) * timeScale;
  audio.tick();

  if (state === 'playing') {
    raceTime += dt;
    const before = player.commits;
    player.update(dt, autoBrain ? (r) => autoBrain.choose(r, alive, bot) : playerChoose);
    if (player.commits !== before) {
      queue = null;
      wantSet = false;
      updateHud();
    }
    bot.update(dt, (r) => brain.choose(r, alive, player));
    contacts(dt);
    const was = score.you + score.bot;
    pickups(player, 'you');
    pickups(bot, 'bot');
    if (score.you + score.bot !== was) {
      updateHud();
      const lead = score.you > score.bot ? 'you' : score.bot > score.you ? 'bot' : leader;
      if (lead !== leader && score.you + score.bot >= 6 && lead) callout(lead === 'you' ? 'YOU TAKE THE LEAD' : 'BOT TAKES THE LEAD', lead);
      leader = lead;
      const left = coinsLeft();
      if (!finalStretch && left <= 20 && left > 0) {
        finalStretch = true;
        audio.setIntense(true);
        callout(`LAST ${left} COINS`, 'final');
      }
      if (left === 0) endRace();
    }
  }
  updateView(state === 'paused' ? 0 : dt);
  draw(dt);
  updateBadge();
}

document.body.classList.add('mode-2d');
applyTuning();
startMenu();
requestAnimationFrame(frame);
$('build').textContent = `2D · ${buildLabel()}`;
watchForUpdates(() => state === 'menu' || state === 'over');
if (params.has('tune')) gui.show();
(window as unknown as Record<string, unknown>).__game = { get state() { return state; }, get score() { return score; }, get raceTime() { return raceTime; }, player, bot };
