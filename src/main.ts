// Coin Rush (web): you and a bot race for the coins on the rails. Whoever has more when the
// last coin is taken wins. Menu -> race -> results, with a live tuning panel (⚙).
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import './style.css';
import { Track, TurnClass, Exit } from './track';
import { Rider } from './rider';
import { BotBrain, Roamer } from './bot';
import { World, RobotModel } from './world';
import { Input } from './input';
import { Audio } from './audio';
import { Tuning, buildPanel, loadTuning } from './tuning';
import { buildLabel, watchForUpdates } from './version';

type State = 'menu' | 'playing' | 'paused' | 'over';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const t: Tuning = loadTuning();
const track = new Track();
const world = new World(track, t);
const audio = new Audio();

// Renderer and post effects.
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('app').appendChild(renderer.domElement);
const camera = new THREE.PerspectiveCamera(t.camFov, 1, 0.1, 1200);
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(world.scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), t.bloomStrength, t.bloomRadius, t.bloomThreshold);
composer.addPass(bloom);
composer.addPass(new OutputPass());

function resize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const pr = Math.min(window.devicePixelRatio || 1, t.resolution);
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h);
  composer.setPixelRatio(pr);
  composer.setSize(w, h);
  bloom.resolution.set(w * pr * 0.5, h * pr * 0.5);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// Robots.
const player = new Rider(track);
const bot = new Rider(track);
const roamer = new Rider(track);
const brain = new BotBrain(track, {
  get lookAheadLegs() { return t.botLookAheadLegs; },
  get falloff() { return t.botFalloff; },
  get yourCoinsWeight() { return t.botYourCoinsWeight; },
  get mistakes() { return t.botMistakes; },
});
const roam = new Roamer(track);
// Test helpers: ?auto lets a second brain drive you, ?timescale=4 runs the game faster.
const params = new URLSearchParams(location.search);
const autoBrain = params.has('auto') ? new BotBrain(track, { lookAheadLegs: 4, falloff: 30, yourCoinsWeight: 0.33, mistakes: 0 }) : null;
const timeScale = Number(params.get('timescale') ?? 1) || 1;
const you = new RobotModel(t.you, t.robotBody);
const them = new RobotModel(t.bot, t.botBody);
world.scene.add(you.group, them.group);

function applyTuning(): void {
  world.applyTuning(t);
  you.setColors(t.you, t.robotBody);
  them.setColors(t.bot, t.botBody);
  renderer.toneMappingExposure = t.exposure;
  bloom.strength = t.bloomStrength;
  bloom.radius = t.bloomRadius;
  bloom.threshold = t.bloomThreshold;
  audio.setVolumes(t.volume, t.music, t.musicVolume);
  player.topSpeed = t.playerSpeed;
  player.accelTime = t.accelTime;
  bot.topSpeed = t.playerSpeed * t.botSpeedShare;
  bot.accelTime = t.accelTime;
  document.documentElement.style.setProperty('--you', t.you);
  document.documentElement.style.setProperty('--bot', t.bot);
  resize();
}

// Race state.
let state: State = 'menu';
let alive: boolean[] = [];
let score = { you: 0, bot: 0 };
let queue: TurnClass | null = null;
let combo = 0;
let lastCoinAt = -10;
let bumpCooldown = 0;
let shake = 0;
let leader: 'you' | 'bot' | null = null;
let finalStretch = false;
let overTime = 0;
let winner: 'you' | 'bot' = 'you';
let firstSwipeDone = false;
let raceTime = 0;
const stats = JSON.parse(localStorage.getItem('coinrush.stats') ?? '{"streak":0,"best":0}') as { streak: number; best: number };

function coinsLeft(): number {
  return alive.filter(Boolean).length;
}

function startMenu(): void {
  state = 'menu';
  world.resetCoins(1);
  alive = world.coinState.map((c) => c.alive);
  roamer.topSpeed = 7;
  roamer.accelTime = 0.6;
  roamer.park(track.botHome, -1);
  you.group.visible = false;
  them.group.visible = true;
  bot.park(track.botHome, track.startPort(track.botHome));
  them.pose(bot.pos, bot.tan, 0, 0, 1, 0);
  audio.setIntense(false);
  show('menu');
  $('menu-best').textContent = stats.streak > 0 ? `${stats.streak} WIN${stats.streak > 1 ? 'S' : ''} IN A ROW` : stats.best > 0 ? `BEST RUN ${stats.best}` : '';
}

function startRace(): void {
  audio.unlock();
  world.resetCoins(Math.max(1, Math.round(t.coinEvery)));
  alive = world.coinState.map((c) => c.alive);
  score = { you: 0, bot: 0 };
  combo = 0;
  queue = null;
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
  you.group.visible = true;
  them.group.visible = true;
  applyTuning();
  audio.setIntense(false);
  audio.go();
  state = 'playing';
  show('hud');
  hint('Swipe up to go', true);
  updateHud();
}

function endRace(): void {
  state = 'over';
  overTime = 0;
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
  }, 1400);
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
  const total = Math.max(1, world.coinState.filter((_, i) => i % Math.max(1, Math.round(t.coinEvery)) === 0).length);
  $('bar-you').style.width = `${(score.you / total) * 100}%`;
  $('bar-bot').style.width = `${(score.bot / total) * 100}%`;
  $('left').textContent = `${coinsLeft()} LEFT`;
  const arrow = $('arrow');
  arrow.className = queue ? `on ${queue}` : '';
}

// Player steering.
function playerChoose(r: Rider): Exit | null {
  if (!queue) return null;
  const [n, p] = r.ahead();
  if (r.mode === 'parked') {
    if (queue === 'back' && r.arrival >= 0) {
      const back = track.exits(n, -1).find((e) => e.port === r.arrival);
      return back ?? null;
    }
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
    hint('Swipe left or right before a junction to turn', false);
  }
  if (d === 'back' && player.mode !== 'parked') {
    player.reverse();
    queue = null;
  } else queue = d;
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

const gui = buildPanel(t, () => applyTuning(), () => startRace());
$('tune-btn').addEventListener('click', () => {
  if (gui._hidden) gui.show();
  else gui.hide();
});
gui.domElement.addEventListener('pointerdown', (e) => e.stopPropagation());

// Camera.
const cam = { yaw: 0, pos: new THREE.Vector3(0, 30, 60), look: new THREE.Vector3(), y: 0, init: false };
function updateCamera(dt: number, target: Rider, model: RobotModel | null, orbit: boolean): void {
  const p = target.pos;
  if (orbit && model) {
    const a = overTime * 0.5;
    const want = new THREE.Vector3(p.x + Math.sin(a) * 5, p.y + 2.4, p.z + Math.cos(a) * 5);
    cam.pos.lerp(want, 1 - Math.exp(-dt * 3));
    cam.look.lerp(p.clone().add(new THREE.Vector3(0, 1, 0)), 1 - Math.exp(-dt * 4));
  } else {
    const h = target.heading;
    const want = Math.atan2(h.x, h.z);
    if (!cam.init) {
      cam.yaw = want;
      cam.y = p.y;
      cam.init = true;
    }
    let d = want - cam.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    cam.yaw += d * (1 - Math.exp(-dt * t.camTurn));
    cam.y += (p.y - cam.y) * (1 - Math.exp(-dt * 4));
    const fx = Math.sin(cam.yaw);
    const fz = Math.cos(cam.yaw);
    const wantPos = new THREE.Vector3(p.x - fx * t.camDistance, cam.y + t.camHeight, p.z - fz * t.camDistance);
    const wantLook = new THREE.Vector3(p.x + fx * t.camLookAhead, cam.y + t.camLookHeight, p.z + fz * t.camLookAhead);
    const k = 1 - Math.exp(-dt * t.camFollow);
    cam.pos.lerp(wantPos, k);
    cam.look.lerp(wantLook, Math.min(1, k * 1.5));
  }
  camera.position.copy(cam.pos);
  if (shake > 0) {
    camera.position.x += (Math.random() - 0.5) * shake * 0.3 * t.camShake;
    camera.position.y += (Math.random() - 0.5) * shake * 0.3 * t.camShake;
    shake = Math.max(0, shake - dt * 3);
  }
  camera.lookAt(cam.look);
  const fov = t.camFov + t.camSpeedFov * Math.min(1, Math.abs(target.speed) / Math.max(1, t.playerSpeed));
  if (Math.abs(camera.fov - fov) > 0.01) {
    camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * 4));
    camera.updateProjectionMatrix();
  }
}

// The bot's badge on the screen edge when it is off screen.
const badge = $('badge');
function updateBadge(): void {
  if (state !== 'playing' && state !== 'paused') {
    badge.style.display = 'none';
    return;
  }
  const p = bot.pos.clone().add(new THREE.Vector3(0, 2.3, 0)).project(camera);
  const behind = p.z > 1;
  let x = p.x;
  let y = p.y;
  if (behind) {
    x = -x;
    y = -Math.abs(y) - 1;
  }
  const onScreen = !behind && Math.abs(x) < 0.92 && Math.abs(y) < 0.9;
  const m = Math.max(Math.abs(x) / 0.88, Math.abs(y) / 0.8, 1);
  if (!onScreen) {
    x /= m;
    y /= m;
  }
  badge.style.display = 'block';
  badge.classList.toggle('edge', !onScreen);
  badge.style.transform = `translate(${((x + 1) / 2) * window.innerWidth}px, ${((1 - y) / 2) * window.innerHeight}px) translate(-50%, -50%) rotate(${onScreen ? 0 : Math.atan2(-y, x) + Math.PI / 2}rad)`;
}

// Pickups and contacts.
const tmp = new THREE.Vector3();
function pickups(r: Rider, who: 'you' | 'bot'): void {
  for (let i = 0; i < alive.length; i++) {
    if (!alive[i]) continue;
    const c = track.coins[i].pos;
    if (Math.hypot(c.x - r.pos.x, c.z - r.pos.z) > 1.0 || Math.abs(c.y - 1.03 - r.pos.y) > 1.5) continue;
    alive[i] = false;
    world.takeCoin(i, who === 'you' ? t.coin : t.bot);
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
  world.sparks(player.pos.clone().lerp(bot.pos, 0.5).add(new THREE.Vector3(0, 0.8, 0)), '#ffffff');
  if (navigator.vibrate) navigator.vibrate(40);
}

// Main loop.
const clock = new THREE.Clock();
let time = 0;
const lat = { you: { h: new THREE.Vector3(), v: 0 }, bot: { h: new THREE.Vector3(), v: 0 } };
function lateral(r: Rider, key: 'you' | 'bot', dt: number): number {
  const s = lat[key];
  const turn = Math.atan2(s.h.x * r.heading.z - s.h.z * r.heading.x, s.h.dot(r.heading));
  s.h.copy(r.heading);
  const yawRate = dt > 0 ? turn / dt : 0;
  s.v += (yawRate * r.speed - s.v) * Math.min(1, dt * 10);
  return s.v;
}

// FPS counter (tuning: "FPS counter"): frames per second and frame time, over half a second.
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

function frame(): void {
  requestAnimationFrame(frame);
  const raw = clock.getDelta();
  countFps(raw);
  const dt = Math.min(raw, 1 / 20) * timeScale;
  time += dt;
  audio.tick();

  if (state === 'menu') {
    roamer.update(dt, (r) => roam.choose(r));
    updateCamera(dt, roamer, null, false);
  } else if (state === 'playing') {
    raceTime += dt;
    const before = player.commits;
    player.update(dt, autoBrain ? (r) => autoBrain.choose(r, alive, bot) : playerChoose);
    if (player.commits !== before) {
      queue = null;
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
    updateCamera(dt, player, you, false);
  } else if (state === 'paused') {
    updateCamera(0, player, you, false);
  } else if (state === 'over') {
    overTime += dt;
    updateCamera(dt, winner === 'you' ? player : bot, winner === 'you' ? you : them, true);
  }

  if (state !== 'menu') {
    you.pose(player.pos, player.tan, player.speed, lateral(player, 'you', dt), dt, player.distance, state === 'over' && winner === 'you' ? 6 : 0);
  }
  them.pose(bot.pos, bot.tan, bot.speed, lateral(bot, 'bot', dt), dt, bot.distance, state === 'over' && winner === 'bot' ? 6 : 0);
  world.update(dt, time);
  const focus = state === 'menu' ? roamer : state === 'over' && winner === 'bot' ? bot : player;
  world.follow(camera, focus.pos);
  // Your rail glows: the one you are on and the one you have picked.
  world.setGlow(state === 'menu' ? [] : [player.mode === 'turn' ? player.turn?.edge : player.mode === 'edge' ? player.edge : null, player.next?.edge]);
  updateBadge();
  if (t.bloom) composer.render();
  else renderer.render(world.scene, camera);
}

applyTuning();
startMenu();
frame();
$('build').textContent = buildLabel();
// Only jump to a newer build from the menu or results, never mid-race.
watchForUpdates(() => state === 'menu' || state === 'over');
if (params.has('tune')) gui.show();
(window as unknown as Record<string, unknown>).__game = { get state() { return state; }, get score() { return score; }, get raceTime() { return raceTime; }, player, bot };
