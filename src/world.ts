// The look: Mars, from Vlad's first Robotag concept image (Dec 19 2026). A dusty orange valley
// in warm haze with a big pale planet in the sky, chunky low-poly rocks, layered cliffs, and a
// frontier base (Mars Base 01 building, tower, dish, dome, banners, a bridge, a tunnel). The
// robots ride a metal rail on sleepers (on posts where it is raised); your current rail glows.
// All geometry is made in code; colours come from the tuning panel.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Track } from './track';
import { Tuning } from './tuning';

const RAIL_HALF = 0.17; // Rail width / 2.
const RAIL_DEPTH = 0.2;
const SLEEPER_STEP = 0.9;

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

type Geos = THREE.BufferGeometry[];

/** Strip uvs and indices so geometries of any kind merge. */
function merge(geos: Geos): THREE.BufferGeometry {
  return mergeGeometries(
    geos.map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      if (n.attributes.uv) n.deleteAttribute('uv');
      if (n.attributes.uv1) n.deleteAttribute('uv1');
      if (!n.attributes.normal) n.computeVertexNormals();
      return n;
    }),
  );
}

/** A box section swept along points (horizontal normals): rails, glow strips. */
function sweep(pts: THREE.Vector3[], half: number, top: number, bottom: number): THREE.BufferGeometry {
  const up = new THREE.Vector3(0, 1, 0);
  const pos: number[] = [];
  const idx: number[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n - 1, i + 1)];
    const d = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize();
    const side = new THREE.Vector3().crossVectors(d, up).normalize();
    const p = pts[i];
    for (const [o, y] of [[-half, top], [half, top], [half, bottom], [-half, bottom]] as const) pos.push(p.x + side.x * o, p.y + y, p.z + side.z * o);
  }
  for (let i = 0; i < n - 1; i++)
    for (let k = 0; k < 4; k++) {
      const a = i * 4 + k;
      const b = i * 4 + ((k + 1) % 4);
      const c = (i + 1) * 4 + k;
      const d = (i + 1) * 4 + ((k + 1) % 4);
      idx.push(a, c, b, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A sign or banner texture drawn on a canvas. */
function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  draw(cv.getContext('2d')!);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export class World {
  scene = new THREE.Scene();
  mats: Record<string, THREE.MeshStandardMaterial | THREE.MeshBasicMaterial> = {};
  private skyMat: THREE.ShaderMaterial;
  private planetMat: THREE.ShaderMaterial;
  private hemi = new THREE.HemisphereLight('#ffd9c0', '#7a3a24', 1);
  private sun = new THREE.DirectionalLight('#ffd2b0', 2.6);
  private sky: THREE.Mesh;
  private planet: THREE.Mesh;
  private ground: THREE.Mesh;
  props = new THREE.Group();
  coins: THREE.InstancedMesh;
  coinState: { alive: boolean; pop: number }[] = [];
  private fx: Burst;
  /** One glowing strip per rail, shown only under your robot. */
  private glows: THREE.Mesh[] = [];
  private bannerTex: THREE.CanvasTexture;
  private rand = rng(19);
  private sandKey = '';

  constructor(private track: Track, t: Tuning) {
    this.scene.fog = new THREE.Fog(t.fog, t.fogNear, t.fogFar);

    // Sky: warm dusty gradient.
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new THREE.Color(t.skyTop) }, horizon: { value: new THREE.Color(t.skyHorizon) } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 top; uniform vec3 horizon; varying vec3 vDir;
        void main(){ float h = clamp(vDir.y, 0.0, 1.0); vec3 c = mix(horizon, top, pow(h, 0.55)); gl_FragColor = vec4(c, 1.0); }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(450, 32, 16), this.skyMat);
    this.sky.renderOrder = -2;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // A big pale planet hanging in the haze, with soft craters.
    this.planetMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: { base: { value: new THREE.Color(t.planet) }, sky: { value: new THREE.Color(t.skyHorizon) } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 base; uniform vec3 sky; varying vec2 vUv;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
        void main(){ vec2 p = vUv*2.0-1.0; float r = length(p); if (r > 1.0) discard;
          float n = noise(p*3.0)*0.5 + noise(p*7.0)*0.3 + noise(p*15.0)*0.2;
          vec3 c = base * (0.82 + n*0.3);
          float lit = clamp(0.55 + 0.6*dot(normalize(vec3(p, sqrt(1.0-r*r))), normalize(vec3(-0.5, 0.4, 0.75))), 0.0, 1.0);
          c = mix(sky, c, 0.45 + 0.4*lit);
          gl_FragColor = vec4(c, smoothstep(1.0, 0.985, r) * 0.92); }`,
    });
    this.planet = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.planetMat);
    this.planet.scale.setScalar(150);
    this.planet.renderOrder = -1;
    this.scene.add(this.planet);

    // Sand: gentle dunes away from the track, two-tone patches (vertex colours).
    {
      const g = new THREE.PlaneGeometry(420, 420, 140, 140).rotateX(-Math.PI / 2);
      const pos = g.attributes.position as THREE.BufferAttribute;
      const near = this.trackSamples(6);
      const col: number[] = [];
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        let d = Infinity;
        for (const s of near) d = Math.min(d, (s.x - x) ** 2 + (s.z - z) ** 2);
        d = Math.sqrt(d);
        const dune = (Math.sin(x * 0.07) * Math.cos(z * 0.06) + Math.sin(x * 0.17 + z * 0.11) * 0.4) * Math.min(1, Math.max(0, (d - 6) / 14));
        pos.setY(i, -0.02 + dune * 0.9);
        col.push(1, 1, 1);
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.computeVertexNormals();
      this.mats.ground = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
      this.ground = new THREE.Mesh(g, this.mats.ground);
      this.ground.receiveShadow = true;
      this.scene.add(this.ground);
    }

    this.scene.add(this.hemi);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -32;
    sc.right = 32;
    sc.top = 32;
    sc.bottom = -32;
    sc.near = 1;
    sc.far = 180;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sun, this.sun.target);

    const m = this.mats;
    const std = (c: string, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, ...o });
    m.rock = std(t.rock, { flatShading: true, roughness: 1 });
    m.rockDark = std(t.rockDark, { flatShading: true, roughness: 1 });
    m.cliff = std(t.cliff, { flatShading: true, roughness: 1 });
    m.cliffBand = std(t.cliffBand, { flatShading: true, roughness: 1 });
    m.rail = std(t.rail, { roughness: 0.45, metalness: 0.15 });
    m.sleeper = std(t.sleeper, { roughness: 0.9 });
    m.metal = std(t.metal, { roughness: 0.55, metalness: 0.15 });
    m.metalDark = std('#5a5c66', { roughness: 0.6, metalness: 0.15 });
    m.lamp = new THREE.MeshBasicMaterial({ color: t.lamp });
    m.glow = new THREE.MeshBasicMaterial({ color: t.glow });
    m.glass = std('#c9b8b6', { roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.75, flatShading: true });
    m.cactus = std('#4d5a3a', { roughness: 0.9, flatShading: true });
    m.coin = std(t.coin, { metalness: 0.65, roughness: 0.3, emissive: t.coin, emissiveIntensity: 0.35 });
    this.bannerTex = canvasTexture(256, 512, (c) => this.drawBanner(c, t.banner));
    m.banner = std('#ffffff', { map: this.bannerTex, roughness: 0.9, side: THREE.DoubleSide });

    this.buildTrack();
    this.buildScenery();
    this.scene.add(this.props);

    // Coins.
    const coinGeo = merge([
      new THREE.CylinderGeometry(0.42, 0.42, 0.12, 28).rotateX(Math.PI / 2),
      new THREE.TorusGeometry(0.38, 0.05, 8, 28),
    ]);
    this.coins = new THREE.InstancedMesh(coinGeo, m.coin, track.coins.length);
    this.coins.castShadow = true;
    track.coins.forEach((c, i) => {
      this.coins.setMatrixAt(i, new THREE.Matrix4().makeTranslation(c.pos.x, c.pos.y, c.pos.z));
      this.coinState.push({ alive: true, pop: 0 });
    });
    this.scene.add(this.coins);
    this.fx = new Burst(this.scene);
  }

  private trackSamples(step: number): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    for (const e of this.track.edges) for (let k = 0; k < e.poly.pts.length; k += Math.max(1, Math.round(step / 0.5))) out.push(e.poly.pts[k]);
    for (const n of this.track.nodes) out.push(n.pos);
    return out;
  }

  private drawBanner(c: CanvasRenderingContext2D, color: string): void {
    c.fillStyle = color;
    c.fillRect(0, 0, 256, 512);
    c.fillStyle = 'rgba(0,0,0,0.18)';
    c.fillRect(0, 0, 256, 18);
    // Emblem: a robot head with horns (the Robotag crew mark).
    c.fillStyle = 'rgba(255,255,255,0.9)';
    c.beginPath();
    c.moveTo(62, 150); c.lineTo(40, 70); c.lineTo(98, 128); c.closePath(); c.fill();
    c.beginPath();
    c.moveTo(194, 150); c.lineTo(216, 70); c.lineTo(158, 128); c.closePath(); c.fill();
    c.beginPath();
    c.roundRect(58, 120, 140, 130, 34);
    c.fill();
    c.fillStyle = color;
    c.beginPath(); c.arc(100, 180, 18, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(156, 180, 18, 0, Math.PI * 2); c.fill();
    c.fillRect(104, 216, 48, 10);
    c.fillStyle = 'rgba(255,255,255,0.9)';
    c.font = 'bold 44px system-ui, sans-serif';
    c.textAlign = 'center';
    c.fillText('ROBOTAG', 128, 340);
    c.font = 'bold 28px system-ui, sans-serif';
    c.fillText('MARS CUP', 128, 384);
    // Swallowtail cut at the bottom.
    c.globalCompositeOperation = 'destination-out';
    c.beginPath();
    c.moveTo(0, 513); c.lineTo(128, 440); c.lineTo(256, 513); c.closePath();
    c.fill();
    c.globalCompositeOperation = 'source-over';
  }

  /** Rail (box section), sleepers every 0.9 m, posts where raised, a steel plate on each junction. */
  private buildTrack(): void {
    const tr = this.track;
    const rails: Geos = [];
    const sleepers: Geos = [];
    const posts: Geos = [];
    const plates: Geos = [];
    const down = new THREE.Vector3(0, -0.05, 0);
    const p = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const addSleepers = (pts: THREE.Vector3[], cum: number[], from: number, to: number) => {
      for (let s = from; s <= to; s += SLEEPER_STEP) {
        let k = 0;
        while (k < cum.length - 2 && cum[k + 1] < s) k++;
        const f = (s - cum[k]) / Math.max(1e-6, cum[k + 1] - cum[k]);
        p.lerpVectors(pts[k], pts[k + 1], f);
        tan.subVectors(pts[k + 1], pts[k]).setY(0).normalize();
        const yaw = Math.atan2(tan.x, tan.z);
        const y = p.y - RAIL_DEPTH - 0.06;
        sleepers.push(new THREE.BoxGeometry(1.25, 0.12, 0.32).rotateY(yaw).translate(p.x, y, p.z));
        if (y > 0.45 && Math.round(s / SLEEPER_STEP) % 3 === 0) {
          // A post under raised track, on a foot.
          const h = y - 0.06;
          posts.push(new THREE.BoxGeometry(0.3, h, 0.3).rotateY(yaw).translate(p.x, h / 2, p.z));
          posts.push(new THREE.BoxGeometry(0.7, 0.1, 0.7).rotateY(yaw).translate(p.x, 0.05, p.z));
        }
      }
    };
    for (const e of tr.edges) {
      const r = tr.radiusOn(e.i);
      const ks = e.poly.cum.map((c, k) => (c >= r - 0.01 && c <= e.length - r + 0.01 ? k : -1)).filter((k) => k >= 0);
      const pts = ks.map((k) => e.poly.pts[k].clone().add(down));
      if (pts.length > 1) {
        rails.push(sweep(pts, RAIL_HALF, 0, -RAIL_DEPTH));
        const glow = new THREE.Mesh(sweep(pts.map((q) => q.clone().add(new THREE.Vector3(0, 0.012, 0))), 0.06, 0.01, -0.02), this.mats.glow);
        glow.visible = false;
        this.glows[e.i] = glow;
        this.scene.add(glow);
      }
      addSleepers(e.poly.pts, e.poly.cum, r, e.length - r);
    }
    for (const n of tr.nodes) {
      const y = n.pos.y - RAIL_DEPTH - 0.12;
      plates.push(new THREE.CylinderGeometry(3.2, 3.2, 0.1, 28).translate(n.pos.x, y, n.pos.z));
      if (y > 0.4) posts.push(new THREE.CylinderGeometry(0.9, 1.1, y - 0.05, 10).translate(n.pos.x, (y - 0.05) / 2, n.pos.z));
      n.links.forEach((la, pa) =>
        n.links.forEach((lb, pb) => {
          if (!la || !lb || pb <= pa || n.ports[pa].dot(n.ports[pb]) > 0.5) return;
          const curve = tr.turnCurve(la.edge, (la.dir > 0 ? -1 : 1) as 1 | -1, lb.edge, lb.dir);
          rails.push(sweep(curve.pts.map((q) => q.clone().add(down)), RAIL_HALF * 0.85, 0, -RAIL_DEPTH));
        }),
      );
    }
    const add = (geos: Geos, mat: THREE.Material, cast = true) => {
      if (!geos.length) return;
      const mesh = new THREE.Mesh(merge(geos), mat);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    };
    add(rails, this.mats.rail);
    add(sleepers, this.mats.sleeper);
    add(posts, this.mats.sleeper);
    add(plates, this.mats.metalDark, false);
  }

  /** Rocks, mesas, cliffs and the base. Kept clear of the rails. */
  private buildScenery(): void {
    const R = this.rand;
    const samples = this.trackSamples(2);
    const clearance = (x: number, z: number) => {
      let d = Infinity;
      for (const s of samples) d = Math.min(d, Math.hypot(s.x - x, s.z - z));
      return d;
    };
    const g: Record<string, Geos> = { rock: [], rockDark: [], cliff: [], cliffBand: [], metal: [], metalDark: [], lamp: [], glass: [], cactus: [], banner: [], sleeper: [] };

    // Chunky faceted rocks (like the concept), small near the rails, bigger further out.
    for (let i = 0; i < 260; i++) {
      const x = (R() - 0.5) * 150;
      const z = (R() - 0.5) * 150;
      const c = clearance(x, z);
      if (c < 2.6) continue;
      const s = Math.min(c > 10 ? 0.6 + R() * 2.4 : 0.3 + R() * 0.9, c - 2.2);
      if (s < 0.2) continue;
      const geo = new THREE.DodecahedronGeometry(s, 0).scale(1 + R() * 0.6, 0.55 + R() * 0.35, 1 + R() * 0.5).rotateY(R() * 6).translate(x, s * 0.25, z);
      (R() < 0.35 ? g.rockDark : g.rock).push(geo);
    }
    // Mesas: stacked chunky blocks with darker bands.
    const mesa = (x: number, z: number, w: number, h: number) => {
      const layers = Math.max(2, Math.round(h / 1.6));
      let lw = w;
      let y = 0;
      for (let k = 0; k < layers; k++) {
        const lh = h / layers;
        const geo = new THREE.BoxGeometry(lw * (0.9 + R() * 0.2), lh, lw * (0.8 + R() * 0.3)).rotateY(R() * 0.5).translate(x + (R() - 0.5) * 0.4, y + lh / 2, z + (R() - 0.5) * 0.4);
        (k % 2 ? g.cliffBand : g.cliff).push(geo);
        y += lh;
        lw *= 0.86 + R() * 0.08;
      }
    };
    for (let i = 0; i < 90; i++) {
      const x = (R() - 0.5) * 130;
      const z = (R() - 0.5) * 130;
      const c = clearance(x, z);
      if (c < 9) continue;
      const w = Math.min(c - 6, c > 18 ? 4 + R() * 7 : 2 + R() * 2.5);
      if (w > 1.6) mesa(x, z, w, c > 18 ? 3 + R() * 6 : 1.2 + R() * 1.8);
    }
    // The valley walls: a ring of tall layered cliffs (a gap in the north for the base).
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2 + R() * 0.05;
      const r = 70 + R() * 22;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (z < -55 && Math.abs(x - 8) < 34) continue;
      mesa(x, z, 10 + R() * 12, 10 + R() * 18);
    }
    // Cacti (the concept has a few).
    for (let i = 0; i < 26; i++) {
      const x = (R() - 0.5) * 120;
      const z = (R() - 0.5) * 120;
      if (clearance(x, z) < 4) continue;
      const h = 1.4 + R() * 1.6;
      const side = R() < 0.5 ? -1 : 1;
      g.cactus.push(new THREE.CylinderGeometry(0.22, 0.26, h, 7).translate(x, h / 2, z));
      g.cactus.push(new THREE.CylinderGeometry(0.15, 0.15, 0.8, 7).translate(x + side * 0.42, h * 0.62, z));
      g.cactus.push(new THREE.CylinderGeometry(0.15, 0.15, 0.5, 7).rotateZ(Math.PI / 2).translate(x + side * 0.22, h * 0.45, z));
    }

    // --- The base, north of the valley (-z) ---
    const bx = 8;
    const bz = -64;
    // Main building "MARS BASE 01".
    g.metal.push(new THREE.BoxGeometry(18, 12, 12).translate(bx, 6, bz));
    g.metalDark.push(new THREE.BoxGeometry(18.4, 0.8, 12.4).translate(bx, 12.2, bz));
    g.metalDark.push(new THREE.BoxGeometry(6, 2.2, 0.4).translate(bx - 4, 1.1, bz + 6.1));
    g.lamp.push(new THREE.BoxGeometry(18.2, 0.25, 0.1).translate(bx, 9.6, bz + 6.06));
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(7, 5),
      new THREE.MeshStandardMaterial({
        map: canvasTexture(448, 320, (c) => {
          c.fillStyle = '#5c5f68';
          c.fillRect(0, 0, 448, 320);
          c.strokeStyle = '#8b8e97';
          c.lineWidth = 10;
          c.strokeRect(10, 10, 428, 300);
          c.fillStyle = '#e9e4df';
          c.font = 'bold 96px system-ui, sans-serif';
          c.textAlign = 'center';
          c.fillText('MARS', 224, 130);
          c.fillText('BASE 01', 224, 240);
        }),
        roughness: 0.8,
      }),
    );
    sign.position.set(bx + 4.5, 6.5, bz + 6.05);
    this.props.add(sign);
    const banner = (x: number, y: number, z: number, yaw: number, w = 2.6, h = 5.2) => {
      g.banner.push(new THREE.PlaneGeometry(w, h).rotateY(yaw).translate(x, y, z));
    };
    banner(bx - 5, 7, bz + 6.08, 0);
    // Tower with orange light strips.
    const tx = bx - 14;
    g.metal.push(new THREE.BoxGeometry(4, 16, 4).translate(tx, 8, bz + 2));
    g.metalDark.push(new THREE.BoxGeometry(5, 1, 5).translate(tx, 16.5, bz + 2));
    g.metal.push(new THREE.BoxGeometry(1.6, 8, 1.6).translate(tx, 21, bz + 2));
    g.metalDark.push(new THREE.CylinderGeometry(0.15, 0.25, 9, 6).translate(tx, 29, bz + 2));
    for (let k = 0; k < 4; k++) g.lamp.push(new THREE.BoxGeometry(0.3, 6, 0.1).translate(tx - 1.2 + k * 0.8, 9, bz + 4.06));
    g.lamp.push(new THREE.SphereGeometry(0.35, 8, 6).translate(tx, 33.6, bz + 2));
    // Satellite dish on the roof.
    g.metalDark.push(new THREE.CylinderGeometry(0.3, 0.5, 3, 8).translate(bx + 3, 14, bz - 1));
    g.metal.push(new THREE.SphereGeometry(4.2, 24, 12, 0, Math.PI * 2, 0, 0.75).rotateX(-0.9).rotateY(-0.5).translate(bx + 3, 16.2, bz - 1));
    g.metalDark.push(new THREE.CylinderGeometry(0.06, 0.06, 3.2, 5).rotateX(-0.9).rotateY(-0.5).translate(bx + 3, 17.3, bz - 0.4));
    // Geodesic dome.
    g.glass.push(new THREE.IcosahedronGeometry(9, 2).translate(bx + 22, 0, bz - 2));
    g.metal.push(new THREE.CylinderGeometry(9.3, 9.6, 2.4, 24).translate(bx + 22, 1.2, bz - 2));
    // A bridge on pillars (west).
    for (let k = 0; k < 6; k++) g.cliffBand.push(new THREE.BoxGeometry(1.6, 9, 1.6).translate(-58 + k * 7, 4.5, -38 - k * 1.2));
    g.metalDark.push(new THREE.BoxGeometry(40, 1, 3).rotateY(0.17).translate(-40, 9.4, -41));
    // A natural arch (north-west).
    for (const sx of [-1, 1]) g.cliff.push(new THREE.BoxGeometry(5, 14, 5).translate(-36 + sx * 7, 7, -70));
    g.cliffBand.push(new THREE.TorusGeometry(7, 2.6, 6, 12, Math.PI).translate(-36, 13, -70));
    // A tunnel mouth in the east cliffs with a lit door.
    g.metalDark.push(new THREE.BoxGeometry(9, 6, 2).translate(66, 3, -6));
    g.metal.push(new THREE.BoxGeometry(10, 1.2, 2.4).translate(66, 6.4, -6));
    g.lamp.push(new THREE.BoxGeometry(2.4, 0.3, 0.1).translate(66, 5.2, -4.94));
    // Crates and banner posts near the track.
    for (let i = 0; i < 40; i++) {
      const x = (R() - 0.5) * 110;
      const z = (R() - 0.5) * 110;
      const c = clearance(x, z);
      if (c < 3.5 || c > 7) continue;
      if (i % 3 === 0) {
        g.metalDark.push(new THREE.CylinderGeometry(0.1, 0.1, 5.4, 6).translate(x, 2.7, z));
        banner(x + 0.08, 3.2, z, R() * 6, 1.6, 3.2);
      } else {
        const s = 0.8 + R() * 0.5;
        g.sleeper.push(new THREE.BoxGeometry(s, s, s).rotateY(R() * 3).translate(x, s / 2, z));
      }
    }

    for (const [key, geos] of Object.entries(g)) {
      if (!geos.length) continue;
      const mesh = new THREE.Mesh(merge(geos), this.mats[key]);
      mesh.castShadow = key !== 'glass' && key !== 'lamp';
      mesh.receiveShadow = true;
      this.props.add(mesh);
    }
  }

  applyTuning(t: Tuning): void {
    const m = this.mats as Record<string, THREE.MeshStandardMaterial>;
    for (const k of ['rock', 'rockDark', 'cliff', 'cliffBand', 'rail', 'sleeper', 'metal'] as const) m[k].color.set(t[k]);
    (this.mats.lamp as THREE.MeshBasicMaterial).color.set(t.lamp);
    (this.mats.glow as THREE.MeshBasicMaterial).color.set(t.glow);
    m.coin.color.set(t.coin);
    m.coin.emissive.set(t.coin);
    const ctx = (this.bannerTex.image as HTMLCanvasElement).getContext('2d')!;
    ctx.clearRect(0, 0, 256, 512);
    this.drawBanner(ctx, t.banner);
    this.bannerTex.needsUpdate = true;
    this.skyMat.uniforms.top.value.set(t.skyTop);
    this.skyMat.uniforms.horizon.value.set(t.skyHorizon);
    this.planetMat.uniforms.base.value.set(t.planet);
    this.planetMat.uniforms.sky.value.set(t.skyHorizon);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.set(t.fog);
    fog.near = t.fogNear;
    fog.far = t.fogFar;
    this.hemi.color.set(t.skyHorizon).lerp(new THREE.Color('#ffffff'), 0.45);
    this.hemi.groundColor.set(t.ground2).multiplyScalar(0.6);
    this.hemi.intensity = t.ambient;
    this.sun.intensity = t.sunLight;
    this.sun.castShadow = t.shadows;
    this.props.visible = t.props;
    // Re-tint the sand only when its colours change (vertex colours).
    if (this.sandKey !== t.ground + t.ground2) {
      this.sandKey = t.ground + t.ground2;
      const pos = this.ground.geometry.attributes.position as THREE.BufferAttribute;
      const col = this.ground.geometry.attributes.color as THREE.BufferAttribute;
      const c1 = new THREE.Color(t.ground);
      const c2 = new THREE.Color(t.ground2);
      const c = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const f = 0.5 + 0.5 * Math.sin(x * 0.13 + Math.sin(z * 0.09) * 2.3) * Math.cos(z * 0.11 + Math.cos(x * 0.05) * 1.7);
        c.copy(c1).lerp(c2, f * f * 0.85);
        col.setXYZ(i, c.r, c.g, c.b);
      }
      col.needsUpdate = true;
    }
  }

  /** Show the glowing strip on the rails you are on and heading for. */
  setGlow(edges: (number | null | undefined)[]): void {
    this.glows.forEach((g, i) => {
      if (g) g.visible = edges.includes(i);
    });
  }

  /** Keep sky, planet and the sun's shadow box around the camera / robot. */
  follow(camera: THREE.Camera, focus?: THREE.Vector3): void {
    this.sky.position.copy(camera.position);
    this.planet.position.set(camera.position.x + 120, 95 + camera.position.y * 0.3, camera.position.z - 330);
    this.planet.lookAt(camera.position);
    const f = focus ?? camera.position;
    this.sun.target.position.set(f.x, 0, f.z);
    this.sun.position.set(f.x - 45, 60, f.z - 70); // Low warm sun from behind the base (north).
  }

  resetCoins(every: number): void {
    this.coinState.forEach((s, i) => {
      s.alive = i % every === 0;
      s.pop = s.alive ? 0 : 1;
    });
  }

  takeCoin(i: number, color: THREE.ColorRepresentation): void {
    this.coinState[i].alive = false;
    this.coinState[i].pop = 0.0001;
    this.fx.emit(this.track.coins[i].pos, color, 18);
  }

  sparks(at: THREE.Vector3, color: THREE.ColorRepresentation, n = 26): void {
    this.fx.emit(at, color, n, 5);
  }

  update(dt: number, time: number): void {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const yAxis = new THREE.Vector3(0, 1, 0);
    this.coinState.forEach((st, i) => {
      const base = this.track.coins[i].pos;
      if (st.alive) {
        q.setFromAxisAngle(yAxis, time * 2.4 + i * 0.37);
        p.set(base.x, base.y + Math.sin(time * 2 + i) * 0.08, base.z);
        s.set(1, 1, 1);
      } else if (st.pop > 0 && st.pop < 1) {
        st.pop = Math.min(1, st.pop + dt / 0.28);
        q.setFromAxisAngle(yAxis, time * 14);
        p.set(base.x, base.y + st.pop * 1.3, base.z);
        const k = 1 - st.pop;
        s.set(k * 1.3, k * 1.3, k * 1.3);
      } else {
        s.set(0, 0, 0);
      }
      m.compose(p, q, s);
      this.coins.setMatrixAt(i, m);
    });
    this.coins.instanceMatrix.needsUpdate = true;
    this.fx.update(dt);
  }
}

/** Additive spark particles. */
class Burst {
  private max = 400;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private geo = new THREE.BufferGeometry();
  private next = 0;
  constructor(scene: THREE.Scene) {
    this.pos = new Float32Array(this.max * 3).fill(-999);
    this.col = new Float32Array(this.max * 3);
    this.vel = new Float32Array(this.max * 3);
    this.life = new Float32Array(this.max);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const dot = document.createElement('canvas');
    dot.width = dot.height = 32;
    const g2 = dot.getContext('2d')!;
    const grad = g2.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, '#fff');
    grad.addColorStop(0.4, 'rgba(255,255,255,0.8)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g2.fillStyle = grad;
    g2.fillRect(0, 0, 32, 32);
    const mat = new THREE.PointsMaterial({ size: 0.18, map: new THREE.CanvasTexture(dot), vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
    const pts = new THREE.Points(this.geo, mat);
    pts.frustumCulled = false;
    scene.add(pts);
  }
  emit(at: THREE.Vector3, color: THREE.ColorRepresentation, n: number, speed = 3.5): void {
    const c = new THREE.Color(color);
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.max;
      const a = Math.random() * Math.PI * 2;
      const u = Math.random() * 0.9 + 0.3;
      this.pos.set([at.x, at.y, at.z], i * 3);
      this.vel.set([Math.cos(a) * speed * u, speed * (0.6 + Math.random()), Math.sin(a) * speed * u], i * 3);
      this.col.set([c.r * 1.5, c.g * 1.5, c.b * 1.5], i * 3);
      this.life[i] = 0.5 + Math.random() * 0.3;
    }
  }
  update(dt: number): void {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const j = i * 3;
      this.vel[j + 1] -= 12 * dt;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      const f = Math.max(0, 1 - dt * 3);
      this.col[j] *= f;
      this.col[j + 1] *= f;
      this.col[j + 2] *= f;
      if (this.life[i] <= 0) this.pos[j + 1] = -999;
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }
}

/**
 * The Robotag robot from the concept: a big rounded white head with glowing lights on both
 * sides and a face screen, a small body with a chest light, little arms, one big wheel.
 */
export class RobotModel {
  group = new THREE.Group();
  private body = new THREE.Group();
  private wheel = new THREE.Group();
  bodyMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  private lean = 0;
  private pitch = 0;
  private spin = 0;
  private yaw = 0;

  constructor(color: string, body: string) {
    this.bodyMat = new THREE.MeshStandardMaterial({ color: body, roughness: 0.4, metalness: 0.05, emissive: body, emissiveIntensity: 0.18 });
    this.accentMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.6, roughness: 0.3 });
    const dark = new THREE.MeshStandardMaterial({ color: '#1d1f26', roughness: 0.5 });
    const grey = new THREE.MeshStandardMaterial({ color: '#b9bcc6', roughness: 0.45, metalness: 0.3 });
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      o.castShadow = true;
      return o;
    };
    // Wheel: tyre, rim and a glowing hub.
    this.wheel.add(
      mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 24).rotateZ(Math.PI / 2), dark),
      mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.32, 20).rotateZ(Math.PI / 2), grey),
      mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.34, 14).rotateZ(Math.PI / 2), this.accentMat),
    );
    this.wheel.position.y = 0.42;
    // Fork from the wheel up to the body.
    for (const sx of [-1, 1]) this.body.add(mesh(new RoundedBoxGeometry(0.08, 0.5, 0.16, 2, 0.03), grey, sx * 0.2, 0.62, 0));
    // Body with a chest light front and back.
    this.body.add(mesh(new RoundedBoxGeometry(0.56, 0.46, 0.42, 3, 0.12), this.bodyMat, 0, 0.98, 0));
    this.body.add(mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 16).rotateX(Math.PI / 2), this.accentMat, 0, 1.0, 0.22));
    this.body.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 16).rotateX(Math.PI / 2), this.accentMat, 0, 1.0, -0.22));
    // Little arms.
    for (const sx of [-1, 1]) this.body.add(mesh(new RoundedBoxGeometry(0.12, 0.34, 0.14, 2, 0.05), grey, sx * 0.36, 0.95, 0));
    // Head: big rounded box, face screen with eyes in front, glowing side lights.
    this.body.add(mesh(new RoundedBoxGeometry(0.98, 0.78, 0.82, 4, 0.2), this.bodyMat, 0, 1.6, 0));
    this.body.add(mesh(new RoundedBoxGeometry(0.72, 0.46, 0.06, 3, 0.1), dark, 0, 1.6, -0.41));
    for (const sx of [-1, 1]) {
      this.body.add(mesh(new THREE.CapsuleGeometry(0.06, 0.08, 4, 8), this.accentMat, sx * 0.15, 1.62, -0.45));
      this.body.add(mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 18).rotateZ(Math.PI / 2), grey, sx * 0.52, 1.6, 0));
      this.body.add(mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.06, 18).rotateZ(Math.PI / 2), this.accentMat, sx * 0.59, 1.6, 0));
    }
    this.group.add(this.body, this.wheel);
  }

  setColors(color: string, body: string): void {
    this.accentMat.color.set(color);
    this.accentMat.emissive.set(color);
    this.bodyMat.color.set(body);
    this.bodyMat.emissive.set(body);
  }

  /** Place on the rail: position, travel direction, speed, sideways pull. */
  pose(pos: THREE.Vector3, tan: THREE.Vector3, speed: number, lateral: number, dt: number, distance: number, extraSpin = 0): void {
    // The wheel sits on the rail top (the rail runs 0.05 m under the rail line).
    this.group.position.set(pos.x, pos.y - 0.05, pos.z);
    const targetYaw = Math.atan2(-tan.x, -tan.z);
    let d = targetYaw - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * Math.min(1, dt * 14);
    this.spin += extraSpin * dt;
    this.group.rotation.set(0, this.yaw + this.spin, 0);
    const targetPitch = Math.asin(Math.max(-1, Math.min(1, tan.y)));
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 10);
    this.lean += (Math.max(-0.35, Math.min(0.35, -lateral * 0.025)) - this.lean) * Math.min(1, dt * 8);
    // Leans a touch forward at speed.
    this.body.rotation.set(this.pitch * 0.6 - Math.min(0.12, Math.abs(speed) * 0.008), 0, this.lean);
    this.body.position.y = Math.abs(Math.sin(distance * 2.2)) * 0.025 * Math.min(1, Math.abs(speed) / 5);
    this.wheel.rotation.set(this.pitch, 0, 0);
    this.wheel.children.forEach((c) => (c.rotation.x = -distance / 0.42));
  }
}
