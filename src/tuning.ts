// Every number and colour worth playing with, in one place. The ⚙ button opens a live panel;
// changes are saved on the device. "Copy settings" puts them on the clipboard to paste into
// the chat, so the values can become the new defaults.
import GUI from 'lil-gui';

export const defaults = {
  // Movement
  playerSpeed: 9.8,
  accelTime: 0.5,
  // Bot
  botSpeedShare: 0.88,
  botLookAheadLegs: 4,
  botFalloff: 30,
  botYourCoinsWeight: 0.33,
  botMistakes: 0,
  // Race
  coinEvery: 1, // 1 = all coins, 2 = every other one.
  bounce: 0.45,
  // 2D version
  view2d: 'follow', // 'map' = whole level on screen, 'follow' = zoomed in on you, turning with you.
  controls2d: 'screen', // 'screen' = swipe up goes up the screen, 'robot' = relative to your robot.
  zoom2d: 22, // Follow view: screen points per metre.
  you2dY: 0.74, // Follow view: where you sit on the screen (0 top, 1 bottom); lower = see further ahead.
  robot2d: 1.6, // Robot size on the map (m).
  coin2d: 0.8, // Coin size on the map (m).
  showNext2d: true, // Highlight the rail you picked.
  // Camera
  camDistance: 7.4,
  camHeight: 4.0,
  camLookAhead: 4,
  camLookHeight: 0.9,
  camFov: 62,
  camSpeedFov: 6,
  camFollow: 7,
  camTurn: 4.5,
  camShake: 1,
  // Colours (Mars level, from Vlad's concept image)
  skyTop: '#b9583f',
  skyHorizon: '#f3a27c',
  planet: '#f2bca3',
  ground: '#d9784b',
  ground2: '#c2633c',
  rock: '#cf6a42',
  rockDark: '#a14c30',
  cliff: '#c96a43',
  cliffBand: '#ad5537',
  rail: '#b8bfcc',
  sleeper: '#6e5a52',
  glow: '#2fa8ff',
  metal: '#7f8189',
  banner: '#d6343a',
  lamp: '#ffb547',
  coin: '#ffc933',
  you: '#3f9bff',
  bot: '#ff7a1a',
  robotBody: '#f3f3f6',
  botBody: '#ff8a3d',
  // Light & fog
  fog: '#e28d66',
  fogNear: 35,
  fogFar: 240,
  sunLight: 2.6,
  ambient: 1.0,
  exposure: 1.0,
  // Effects
  bloom: true,
  bloomStrength: 0.35,
  bloomRadius: 0.35,
  bloomThreshold: 0.85,
  resolution: 1.5, // Max device pixel ratio.
  props: true,
  shadows: true,
  showFps: true,
  // Audio
  volume: 0.8,
  music: true,
  musicVolume: 0.45,
};

export type Tuning = typeof defaults;

const KEY = 'coinrush.tuning.v3'; // v3: 2D follow view default (v2: Mars level).

export function loadTuning(): Tuning {
  const t = { ...defaults };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    for (const k of Object.keys(t) as (keyof Tuning)[]) {
      if (k in saved && typeof saved[k] === typeof t[k]) (t as Record<string, unknown>)[k] = saved[k];
    }
  } catch {
    /* Fresh defaults. */
  }
  return t;
}

export function saveTuning(t: Tuning): void {
  localStorage.setItem(KEY, JSON.stringify(t));
}

/** Only the values that differ from the defaults. */
export function changedValues(t: Tuning): Partial<Tuning> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(defaults) as (keyof Tuning)[]) if (t[k] !== defaults[k]) out[k] = t[k];
  return out as Partial<Tuning>;
}

export function buildPanel(t: Tuning, onChange: (key: keyof Tuning) => void, onRestart: () => void, mode: '2d' | '3d' = '3d'): GUI {
  const gui = new GUI({ title: 'Tuning', width: 300 });
  gui.domElement.classList.add('tuning');
  const ch = (key: keyof Tuning) => () => {
    saveTuning(t);
    onChange(key);
  };
  const add = (f: GUI, key: keyof Tuning, name: string, min?: number | string[], max?: number, step?: number) => {
    const c = Array.isArray(min) ? f.add(t, key, min) : typeof t[key] === 'string' ? f.addColor(t, key) : f.add(t, key, min, max, step);
    c.name(name).onChange(ch(key));
    return c;
  };

  const actions = {
    restart: () => onRestart(),
    copy: () => {
      const text = JSON.stringify(changedValues(t), null, 1);
      navigator.clipboard?.writeText(text).then(
        () => toast('Settings copied. Paste them in the chat.'),
        () => toast(text),
      );
    },
    reset: () => {
      Object.assign(t, defaults);
      saveTuning(t);
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
      for (const k of Object.keys(defaults) as (keyof Tuning)[]) onChange(k);
      toast('Back to defaults');
    },
  };
  gui.add(actions, 'restart').name('↻ Restart race');
  gui.add(actions, 'copy').name('📋 Copy settings');
  gui.add(actions, 'reset').name('⟲ Reset to defaults');

  const move = gui.addFolder('Movement');
  add(move, 'playerSpeed', 'Your top speed (m/s)', 4, 16, 0.1);
  add(move, 'accelTime', 'Launch / stop time (s)', 0.1, 1.5, 0.05);

  const bot = gui.addFolder('Bot');
  add(bot, 'botSpeedShare', 'Speed (share of yours)', 0.5, 1.2, 0.01);
  add(bot, 'botLookAheadLegs', 'Looks ahead (rails)', 1, 6, 1);
  add(bot, 'botFalloff', 'Prefers near coins (m)', 5, 80, 1);
  add(bot, 'botYourCoinsWeight', 'Wants coins near you', 0, 1, 0.01);
  add(bot, 'botMistakes', 'Random turns', 0, 1, 0.01);

  const race = gui.addFolder('Race');
  add(race, 'coinEvery', 'Coins (1 all, 2 half)', 1, 3, 1).onFinishChange(() => onRestart());
  add(race, 'bounce', 'Bump strength', 0, 1.5, 0.05);

  if (mode === '2d') {
    const v = gui.addFolder('2D view');
    add(v, 'view2d', 'View', ['map', 'follow']);
    add(v, 'controls2d', 'Swipes', ['screen', 'robot']);
    add(v, 'zoom2d', 'Follow zoom', 6, 40, 0.5);
    add(v, 'you2dY', 'Follow: you on screen (0 top, 1 bottom)', 0.4, 0.9, 0.01);
    add(v, 'robot2d', 'Robot size (m)', 1, 5, 0.1);
    add(v, 'coin2d', 'Coin size (m)', 0.3, 2, 0.05);
    add(v, 'showNext2d', 'Highlight picked rail');
    const col = gui.addFolder('Colours');
    const colours: [keyof Tuning, string][] = [
      ['ground', 'Sand'], ['ground2', 'Sand patches'], ['rock', 'Rocks'], ['rockDark', 'Rock shade'], ['cliff', 'Mesas'],
      ['cliffBand', 'Mesa bands'], ['rail', 'Rail'], ['sleeper', 'Sleepers'], ['glow', 'Your rail glow'], ['metal', 'Base & plates'],
      ['banner', 'Banners'], ['lamp', 'Lamps'], ['coin', 'Coins'], ['you', 'Your lights'], ['bot', 'Bot lights'],
      ['robotBody', 'Your robot'], ['botBody', 'Bot robot'],
    ];
    for (const [k, n] of colours) add(col, k, n);
    col.close();
    add(gui, 'showFps', 'FPS counter');
    const audio = gui.addFolder('Sound');
    add(audio, 'volume', 'Volume', 0, 1, 0.01);
    add(audio, 'music', 'Music');
    add(audio, 'musicVolume', 'Music volume', 0, 1, 0.01);
    audio.close();
    gui.hide();
    return gui;
  }

  const cam = gui.addFolder('Camera');
  add(cam, 'camDistance', 'Distance behind', 2, 16, 0.1);
  add(cam, 'camHeight', 'Height', 0.5, 12, 0.1);
  add(cam, 'camLookAhead', 'Looks ahead', 0, 12, 0.1);
  add(cam, 'camLookHeight', 'Look height', 0, 4, 0.1);
  add(cam, 'camFov', 'Field of view', 30, 100, 1);
  add(cam, 'camSpeedFov', 'Extra FOV at speed', 0, 25, 0.5);
  add(cam, 'camFollow', 'Follow tightness', 1, 20, 0.1);
  add(cam, 'camTurn', 'Turn tightness', 0.5, 15, 0.1);
  add(cam, 'camShake', 'Shake', 0, 3, 0.1);

  const col = gui.addFolder('Colours');
  const colours: [keyof Tuning, string][] = [
    ['skyTop', 'Sky top'], ['skyHorizon', 'Sky horizon'], ['planet', 'Planet'], ['ground', 'Sand'], ['ground2', 'Sand patches'],
    ['rock', 'Rocks'], ['rockDark', 'Rock shade'], ['cliff', 'Cliffs'], ['cliffBand', 'Cliff bands'], ['rail', 'Rail'],
    ['sleeper', 'Sleepers & posts'], ['glow', 'Your rail glow'], ['metal', 'Base metal'], ['banner', 'Banners'], ['lamp', 'Lamps'],
    ['coin', 'Coins'], ['you', 'Your lights'], ['bot', 'Bot lights'], ['robotBody', 'Your robot'], ['botBody', 'Bot robot'],
  ];
  for (const [k, n] of colours) add(col, k, n);
  col.close();

  const light = gui.addFolder('Light & fog');
  add(light, 'fog', 'Fog colour');
  add(light, 'fogNear', 'Fog starts (m)', 0, 200, 1);
  add(light, 'fogFar', 'Fog full (m)', 20, 500, 1);
  add(light, 'sunLight', 'Sun light', 0, 5, 0.05);
  add(light, 'ambient', 'Ambient light', 0, 4, 0.05);
  add(light, 'exposure', 'Exposure', 0.2, 3, 0.05);
  light.close();

  const fx = gui.addFolder('Effects');
  add(fx, 'bloom', 'Glow (bloom)');
  add(fx, 'bloomStrength', 'Glow strength', 0, 3, 0.05);
  add(fx, 'bloomRadius', 'Glow radius', 0, 1.5, 0.05);
  add(fx, 'bloomThreshold', 'Glow threshold', 0, 1, 0.01);
  add(fx, 'resolution', 'Resolution (pixel ratio)', 0.5, 3, 0.25);
  add(fx, 'props', 'Scenery props');
  add(fx, 'shadows', 'Sun shadows');
  add(gui, 'showFps', 'FPS counter');
  fx.close();

  const audio = gui.addFolder('Sound');
  add(audio, 'volume', 'Volume', 0, 1, 0.01);
  add(audio, 'music', 'Music');
  add(audio, 'musicVolume', 'Music volume', 0, 1, 0.01);
  audio.close();

  gui.hide();
  return gui;
}

let toastTimer = 0;
export function toast(text: string): void {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove('show'), 2600);
}
