// The look: a retro synthwave valley (striped sunset, neon grid, purple rocks with lime tops,
// palms) around a purple deck with glowing edges on pillars. All geometry is made in code, so
// a style experiment is a code or colour change. Colours come from the tuning panel.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Track } from './track';
import { Tuning } from './tuning';

const DECK_HALF = 1.25;
const DECK_DEPTH = 0.45;
const RAIL_TOP = 0.12; // Rail top above the deck.
const PAD_RADIUS = 4.3;

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export class World {
  scene = new THREE.Scene();
  mats: Record<string, THREE.Material> = {};
  private skyMat: THREE.ShaderMaterial;
  private sunMat: THREE.ShaderMaterial;
  private groundMat: THREE.ShaderMaterial;
  private hemi = new THREE.HemisphereLight('#ffffff', '#000000', 1);
  private sun = new THREE.DirectionalLight('#ffd0e8', 1.6);
  props = new THREE.Group();
  coins: THREE.InstancedMesh;
  private coinBase: THREE.Matrix4[] = [];
  coinState: { alive: boolean; pop: number }[] = [];
  private fx: Burst;

  constructor(private track: Track, t: Tuning) {
    this.scene.fog = new THREE.Fog(t.fog, t.fogNear, t.fogFar);
    const fogUniforms = () => ({ fogColor: { value: new THREE.Color(t.fog) }, fogNear: { value: t.fogNear }, fogFar: { value: t.fogFar } });

    // Sky dome.
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new THREE.Color(t.skyTop) }, horizon: { value: new THREE.Color(t.skyHorizon) } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 top; uniform vec3 horizon; varying vec3 vDir;
        void main(){ float h = clamp(vDir.y, -0.2, 1.0); float f = pow(clamp(h*2.2,0.0,1.0), 0.6);
        vec3 c = mix(horizon, top, f); if (h < 0.0) c = mix(horizon, top*0.6, clamp(-h*5.0,0.0,1.0));
        gl_FragColor = vec4(c,1.0); }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(450, 32, 16), this.skyMat);
    sky.renderOrder = -2;
    sky.frustumCulled = false;
    this.scene.add(sky);
    this.sky = sky;

    // The striped sun, far north (-z).
    this.sunMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new THREE.Color(t.sunTop) }, bottom: { value: new THREE.Color(t.sunBottom) } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 top; uniform vec3 bottom; varying vec2 vUv;
        void main(){ vec2 p = vUv*2.0-1.0; float r = length(p); if (r > 1.0) discard;
        float y = vUv.y; vec3 c = mix(bottom, top, smoothstep(0.1, 0.9, y));
        if (y < 0.55) { float band = fract((0.55 - y) * 9.0 * (1.0 + (0.55-y)*2.0)); if (band < 0.18 + (0.55-y)*0.9) discard; }
        float edge = smoothstep(1.0, 0.97, r);
        gl_FragColor = vec4(c*1.4, edge); }`,
    });
    const sunDisc = new THREE.Mesh(new THREE.PlaneGeometry(150, 150), this.sunMat);
    sunDisc.position.set(0, 38, -400);
    sunDisc.renderOrder = -1;
    this.scene.add(sunDisc);
    this.sunDisc = sunDisc;

    // Ground with a neon grid that fades into the fog.
    this.groundMat = new THREE.ShaderMaterial({
      fog: false,
      uniforms: { base: { value: new THREE.Color(t.ground) }, grid: { value: new THREE.Color(t.grid) }, ...fogUniforms() },
      vertexShader: `varying vec3 vW; varying float vD; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix*w; vD = -mv.z; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform vec3 base; uniform vec3 grid; uniform vec3 fogColor; uniform float fogNear; uniform float fogFar;
        varying vec3 vW; varying float vD;
        void main(){ vec2 g = abs(fract(vW.xz/6.0 - 0.5) - 0.5) / fwidth(vW.xz/6.0);
        float line = 1.0 - min(min(g.x, g.y), 1.0);
        vec3 c = base + grid * line * 0.9;
        float f = smoothstep(fogNear, fogFar, vD); gl_FragColor = vec4(mix(c, fogColor, f), 1.0); }`,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), this.groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    this.scene.add(ground);

    this.scene.add(this.hemi);
    this.sun.position.set(0.3, 1, -1).multiplyScalar(100);
    this.scene.add(this.sun);

    const m = this.mats;
    m.deck = new THREE.MeshStandardMaterial({ color: t.deck, roughness: 0.8, flatShading: false });
    m.neon = new THREE.MeshBasicMaterial({ color: t.neon });
    m.rail = new THREE.MeshStandardMaterial({ color: t.rail, roughness: 0.35, metalness: 0.3, emissive: t.rail, emissiveIntensity: 0.15 });
    m.pillar = new THREE.MeshStandardMaterial({ color: t.pillar, roughness: 0.9 });
    m.pillarGlow = new THREE.MeshBasicMaterial({ color: t.pillarGlow });
    m.rock = new THREE.MeshStandardMaterial({ color: t.rock, roughness: 1, flatShading: true });
    m.rockTop = new THREE.MeshStandardMaterial({ color: t.rockTop, roughness: 1, flatShading: true, emissive: t.rockTop, emissiveIntensity: 0.25 });
    m.palm = new THREE.MeshStandardMaterial({ color: t.palm, roughness: 0.8, flatShading: true, emissive: t.palm, emissiveIntensity: 0.15, side: THREE.DoubleSide });
    m.trunk = new THREE.MeshStandardMaterial({ color: '#2a0f40', roughness: 1, flatShading: true });
    m.cube = new THREE.MeshBasicMaterial({ color: t.grid });
    m.mountain = new THREE.MeshStandardMaterial({ color: '#1c0636', roughness: 1, flatShading: true });
    m.coin = new THREE.MeshStandardMaterial({ color: t.coin, metalness: 0.65, roughness: 0.3, emissive: t.coin, emissiveIntensity: 0.45 });

    this.buildTrack();
    this.buildProps();
    this.scene.add(this.props);

    // Coins.
    const coinGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.1, 28).rotateX(Math.PI / 2);
    this.coins = new THREE.InstancedMesh(coinGeo, m.coin, track.coins.length);
    track.coins.forEach((c, i) => {
      const mtx = new THREE.Matrix4().makeTranslation(c.pos.x, c.pos.y, c.pos.z);
      this.coinBase.push(mtx);
      this.coins.setMatrixAt(i, mtx);
      this.coinState.push({ alive: true, pop: 0 });
    });
    this.scene.add(this.coins);
    this.fx = new Burst(this.scene);
  }

  private sky: THREE.Mesh;
  private sunDisc: THREE.Mesh;

  /** Deck, neon edges, rails, junction pads, pillars. Merged per material (few draw calls). */
  private buildTrack(): void {
    const tr = this.track;
    const deck: THREE.BufferGeometry[] = [];
    const neon: THREE.BufferGeometry[] = [];
    const rails: THREE.BufferGeometry[] = [];
    const pillars: THREE.BufferGeometry[] = [];
    const glows: THREE.BufferGeometry[] = [];
    const up = new THREE.Vector3(0, 1, 0);

    const ribbon = (pts: THREE.Vector3[], off0: number, off1: number, top: number, bottom: number) => {
      // A closed box section swept along pts (horizontal normals).
      const pos: number[] = [];
      const idx: number[] = [];
      const n = pts.length;
      for (let i = 0; i < n; i++) {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(n - 1, i + 1)];
        const d = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize();
        const side = new THREE.Vector3().crossVectors(d, up).normalize();
        const p = pts[i];
        for (const [o, y] of [[off0, top], [off1, top], [off1, bottom], [off0, bottom]] as const) {
          pos.push(p.x + side.x * o, p.y + y, p.z + side.z * o);
        }
      }
      for (let i = 0; i < n - 1; i++) {
        for (let k = 0; k < 4; k++) {
          const a = i * 4 + k;
          const b = i * 4 + ((k + 1) % 4);
          const c = (i + 1) * 4 + k;
          const d = (i + 1) * 4 + ((k + 1) % 4);
          idx.push(a, c, b, b, c, d);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    const tube = (pts: THREE.Vector3[], r: number) => {
      const curve = new THREE.CatmullRomCurve3(pts);
      return new THREE.TubeGeometry(curve, Math.max(2, pts.length), r, 6, false);
    };

    for (const e of tr.edges) {
      const a = tr.nodes[e.from[0]].pos;
      const b = tr.nodes[e.to[0]].pos;
      const outside = (p: THREE.Vector3, r: number) => Math.hypot(p.x - a.x, p.z - a.z) > r && Math.hypot(p.x - b.x, p.z - b.z) > r;
      const deckPts = e.poly.pts.filter((p) => outside(p, PAD_RADIUS - 0.3));
      const edgePts = e.poly.pts.filter((p) => outside(p, PAD_RADIUS));
      if (deckPts.length > 1) deck.push(ribbon(deckPts, -DECK_HALF, DECK_HALF, -RAIL_TOP, -RAIL_TOP - DECK_DEPTH));
      if (edgePts.length > 1) {
        neon.push(ribbon(edgePts, -DECK_HALF - 0.02, -DECK_HALF + 0.1, -RAIL_TOP + 0.12, -RAIL_TOP - 0.06));
        neon.push(ribbon(edgePts, DECK_HALF - 0.1, DECK_HALF + 0.02, -RAIL_TOP + 0.12, -RAIL_TOP - 0.06));
      }
      // The rail outside the junction curves.
      const r = tr.radiusOn(e.i);
      const railPts = e.poly.pts.filter((_, k) => e.poly.cum[k] >= r - 0.01 && e.poly.cum[k] <= e.length - r + 0.01);
      if (railPts.length > 1) rails.push(tube(railPts.map((p) => p.clone().add(new THREE.Vector3(0, -0.07, 0))), 0.075));
      // Pillars every 7 m where the deck is up.
      for (let s = 3.5; s < e.length; s += 7) {
        const p = new THREE.Vector3();
        const tan = new THREE.Vector3();
        tr.at(e.i, 1, s, p, tan);
        if (!outside(p, PAD_RADIUS)) continue;
        const bottom = p.y - RAIL_TOP - DECK_DEPTH;
        if (bottom < 0.6) continue;
        pillars.push(new THREE.BoxGeometry(0.7, bottom, 0.7).translate(p.x, bottom / 2, p.z));
        glows.push(new THREE.BoxGeometry(0.74, 0.12, 0.74).translate(p.x, bottom - 0.35, p.z));
      }
    }
    // Junction pads, their neon rims and the junction curves (every pair of exits).
    for (const n of tr.nodes) {
      const y = n.pos.y - RAIL_TOP;
      deck.push(new THREE.CylinderGeometry(PAD_RADIUS, PAD_RADIUS, DECK_DEPTH, 40).translate(n.pos.x, y - DECK_DEPTH / 2 + 0.005, n.pos.z));
      neon.push(new THREE.TorusGeometry(PAD_RADIUS - 0.04, 0.07, 6, 48).rotateX(Math.PI / 2).translate(n.pos.x, y + 0.03, n.pos.z));
      if (y - DECK_DEPTH > 0.6) {
        pillars.push(new THREE.CylinderGeometry(1.1, 1.3, y - DECK_DEPTH, 10).translate(n.pos.x, (y - DECK_DEPTH) / 2, n.pos.z));
        glows.push(new THREE.CylinderGeometry(1.16, 1.16, 0.14, 10).translate(n.pos.x, y - DECK_DEPTH - 0.4, n.pos.z));
      }
      n.links.forEach((la, pa) => {
        n.links.forEach((lb, pb) => {
          if (!la || !lb || pb <= pa) return;
          if (n.ports[pa].dot(n.ports[pb]) > 0.5) return; // No sharp turn between them.
          // Ride into the node along la's edge (reverse of leaving by pa), out by pb.
          const inDir = (la.dir > 0 ? -1 : 1) as 1 | -1;
          const curve = tr.turnCurve(la.edge, inDir, lb.edge, lb.dir);
          rails.push(tube(curve.pts.map((p) => p.clone().add(new THREE.Vector3(0, -0.07, 0))), 0.075));
        });
      });
    }
    const add = (geos: THREE.BufferGeometry[], mat: THREE.Material) => {
      if (!geos.length) return;
      const g = mergeGeometries(geos.map((x) => (x.index ? x.toNonIndexed() : x)).map((x) => { x.deleteAttribute('uv'); return x; }));
      g.computeVertexNormals();
      this.scene.add(new THREE.Mesh(g, mat));
    };
    add(deck, this.mats.deck);
    add(neon, this.mats.neon);
    add(rails, this.mats.rail);
    add(pillars, this.mats.pillar);
    add(glows, this.mats.pillarGlow);
  }

  /** Rocks with lime tops, palms, glowing cubes, a ring of mountains. Kept 4 m clear of the track. */
  private buildProps(): void {
    const tr = this.track;
    const rand = rng(7);
    const samples: THREE.Vector3[] = [];
    for (const e of tr.edges) for (let k = 0; k < e.poly.pts.length; k += 4) samples.push(e.poly.pts[k]);
    for (const n of tr.nodes) samples.push(n.pos);
    const clearance = (x: number, z: number) => {
      let d = Infinity;
      for (const s of samples) d = Math.min(d, Math.hypot(s.x - x, s.z - z));
      return d;
    };
    const rocks: THREE.BufferGeometry[] = [];
    const tops: THREE.BufferGeometry[] = [];
    const palms: THREE.BufferGeometry[] = [];
    const trunks: THREE.BufferGeometry[] = [];
    const cubes: THREE.BufferGeometry[] = [];
    const mountains: THREE.BufferGeometry[] = [];

    const rock = (x: number, z: number, s: number, h: number) => {
      const g = new THREE.CylinderGeometry(s * 0.75, s, h, 6 + Math.floor(rand() * 3), 1).rotateY(rand() * 6).translate(x, h / 2, z);
      rocks.push(g);
      tops.push(new THREE.CylinderGeometry(s * 0.78, s * 0.76, 0.25, 6 + Math.floor(rand() * 3)).rotateY(rand() * 6).translate(x, h + 0.1, z));
    };
    const palm = (x: number, z: number, h: number) => {
      const lean = (rand() - 0.5) * 0.5;
      const trunk = new THREE.CylinderGeometry(0.14, 0.24, h, 5).translate(0, h / 2, 0).rotateZ(lean).translate(x, 0, z);
      trunks.push(trunk);
      const topX = x - Math.sin(lean) * h;
      const topY = Math.cos(lean) * h;
      for (let k = 0; k < 6; k++) {
        const leaf = new THREE.ConeGeometry(0.45, 3.2, 3, 1).rotateX(Math.PI / 2).translate(0, 0, 1.6).rotateX(0.35).rotateY((k / 6) * Math.PI * 2 + rand());
        palms.push(leaf.scale(1, 0.35, 1).translate(topX, topY, z));
      }
    };
    for (let i = 0; i < 900 && (rocks.length < 70 || trunks.length < 46); i++) {
      const x = (rand() - 0.5) * 170;
      const z = (rand() - 0.5) * 170;
      const c = clearance(x, z);
      if (c < 4.5) continue;
      const far = Math.hypot(x, z) > 50;
      if (rand() < 0.55 && rocks.length < 70) {
        const s = Math.min(far ? 2 + rand() * 4 : 0.8 + rand() * 1.4, c - 3.2);
        if (s < 0.6) continue;
        rock(x, z, s, far ? 2 + rand() * 7 : 0.6 + rand() * 1.8);
        if (far && rand() < 0.4) palm(x + 0.3, z, 3 + rand() * 2);
      } else if (trunks.length < 46) {
        palm(x, z, 3.2 + rand() * 3);
      } else if (cubes.length < 22 && c > 5) {
        const s = 0.6 + rand() * 0.8;
        cubes.push(new THREE.BoxGeometry(s, s, s).rotateY(rand() * 3).translate(x, s / 2 + 0.2, z));
      }
    }
    for (let i = 0; i < 22; i++) {
      const x = (rand() - 0.5) * 100;
      const z = (rand() - 0.5) * 100;
      if (clearance(x, z) < 5) continue;
      const s = 0.5 + rand() * 0.7;
      cubes.push(new THREE.BoxGeometry(s, s, s).rotateY(rand() * 3).translate(x, s / 2 + 0.2, z));
    }
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2 + rand() * 0.1;
      const r = 150 + rand() * 90;
      const h = 18 + rand() * 45;
      mountains.push(new THREE.ConeGeometry(18 + rand() * 25, h, 5).rotateY(rand() * 3).translate(Math.cos(a) * r, h / 2 - 1, Math.sin(a) * r));
    }
    const add = (geos: THREE.BufferGeometry[], mat: THREE.Material) => {
      if (!geos.length) return;
      const g = mergeGeometries(geos.map((x) => { const y = x.index ? x.toNonIndexed() : x; y.deleteAttribute('uv'); return y; }));
      g.computeVertexNormals();
      this.props.add(new THREE.Mesh(g, mat));
    };
    add(rocks, this.mats.rock);
    add(tops, this.mats.rockTop);
    add(trunks, this.mats.trunk);
    add(palms, this.mats.palm);
    add(cubes, this.mats.cube);
    add(mountains, this.mats.mountain);
  }

  applyTuning(t: Tuning): void {
    const set = (key: string, c: string) => {
      const m = this.mats[key] as THREE.MeshStandardMaterial;
      m.color.set(c);
      if ('emissive' in m && m.emissive) m.emissive.set(c);
    };
    set('deck', t.deck);
    (this.mats.deck as THREE.MeshStandardMaterial).emissive.set('#000000');
    set('neon', t.neon);
    set('rail', t.rail);
    set('pillar', t.pillar);
    (this.mats.pillar as THREE.MeshStandardMaterial).emissive.set('#000000');
    set('pillarGlow', t.pillarGlow);
    set('rock', t.rock);
    (this.mats.rock as THREE.MeshStandardMaterial).emissive.set('#000000');
    set('rockTop', t.rockTop);
    set('palm', t.palm);
    set('cube', t.grid);
    set('coin', t.coin);
    this.skyMat.uniforms.top.value.set(t.skyTop);
    this.skyMat.uniforms.horizon.value.set(t.skyHorizon);
    this.sunMat.uniforms.top.value.set(t.sunTop);
    this.sunMat.uniforms.bottom.value.set(t.sunBottom);
    this.groundMat.uniforms.base.value.set(t.ground);
    this.groundMat.uniforms.grid.value.set(t.grid);
    this.groundMat.uniforms.fogColor.value.set(t.fog);
    this.groundMat.uniforms.fogNear.value = t.fogNear;
    this.groundMat.uniforms.fogFar.value = t.fogFar;
    const fog = this.scene.fog as THREE.Fog;
    fog.color.set(t.fog);
    fog.near = t.fogNear;
    fog.far = t.fogFar;
    this.hemi.color.set(t.skyHorizon).lerp(new THREE.Color('#ffffff'), 0.7);
    this.hemi.groundColor.set(t.ground);
    this.hemi.intensity = t.ambient;
    this.sun.intensity = t.sunLight;
    this.props.visible = t.props;
  }

  /** Keep sky and sun around the camera. */
  follow(camera: THREE.Camera): void {
    this.sky.position.copy(camera.position);
    this.sunDisc.position.set(camera.position.x, 38 + camera.position.y * 0.3, camera.position.z - 400);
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

/** A cute rail robot: rounded body, glowing visor and antenna in its colour, one wheel. */
export class RobotModel {
  group = new THREE.Group();
  private body = new THREE.Group();
  private wheel: THREE.Mesh;
  bodyMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshBasicMaterial;
  private shadow: THREE.Mesh;
  private lean = 0;
  private pitch = 0;
  private spin = 0;
  private yaw = 0;

  constructor(color: string, body: string) {
    this.bodyMat = new THREE.MeshStandardMaterial({ color: body, roughness: 0.45, metalness: 0.1 });
    this.accentMat = new THREE.MeshBasicMaterial({ color });
    const dark = new THREE.MeshStandardMaterial({ color: '#1b1030', roughness: 0.6 });
    const torso = new THREE.Mesh(new RoundedBoxGeometry(0.95, 0.72, 1.05, 3, 0.22), this.bodyMat);
    torso.position.y = 0.72;
    const stripe = new THREE.Mesh(new RoundedBoxGeometry(0.99, 0.14, 1.09, 2, 0.06), this.accentMat);
    stripe.position.y = 0.6;
    const head = new THREE.Mesh(new RoundedBoxGeometry(0.72, 0.42, 0.66, 3, 0.16), this.bodyMat);
    head.position.set(0, 1.27, -0.05);
    const visor = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.18, 0.1, 2, 0.05), this.accentMat);
    visor.position.set(0, 1.28, -0.39);
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6), dark);
    stalk.position.set(0, 1.62, 0.05);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), this.accentMat);
    bulb.position.set(0, 1.8, 0.05);
    this.wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.5, 14).rotateZ(Math.PI / 2), dark);
    this.wheel.position.y = 0.3;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.52, 10).rotateZ(Math.PI / 2), this.accentMat);
    hub.position.y = 0.3;
    this.body.add(torso, stripe, head, visor, stalk, bulb, hub);
    this.group.add(this.body, this.wheel);
    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.75, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.45, depthWrite: false }),
    );
    this.shadow.position.y = -0.1;
    this.group.add(this.shadow);
  }

  setColors(color: string, body: string): void {
    this.accentMat.color.set(color);
    this.bodyMat.color.set(body);
  }

  /** Place on the rail: position, travel direction, speed, sideways pull. */
  pose(pos: THREE.Vector3, tan: THREE.Vector3, speed: number, lateral: number, dt: number, distance: number, extraSpin = 0): void {
    this.group.position.copy(pos);
    const targetYaw = Math.atan2(-tan.x, -tan.z);
    let d = targetYaw - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * Math.min(1, dt * 14);
    this.spin += extraSpin * dt;
    this.group.rotation.set(0, this.yaw + this.spin, 0);
    const targetPitch = Math.asin(Math.max(-1, Math.min(1, tan.y)));
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 10);
    this.lean += (Math.max(-0.35, Math.min(0.35, -lateral * 0.025)) - this.lean) * Math.min(1, dt * 8);
    this.body.rotation.set(this.pitch, 0, this.lean);
    this.body.position.y = Math.abs(Math.sin(distance * 2.2)) * 0.025 * Math.min(1, Math.abs(speed) / 5);
    this.wheel.rotation.x = -distance / 0.3;
  }
}
