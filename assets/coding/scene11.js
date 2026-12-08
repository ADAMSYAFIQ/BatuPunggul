import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Soft, wispy mist puff (round and fuzzy, never a square dot)
function createFogTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  for (let k = 0; k < 8; k++) {
    const cx = 64 + (Math.random() - 0.5) * 44;
    const cy = 64 + (Math.random() - 0.5) * 44;
    const r = 30 + Math.random() * 22;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

// A small bird made of two triangle wings
function createBird() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([-0.015, 0, 0, 0.015, 0, 0, 0, 0, 0.07]), 3)
  );
  const mat = new THREE.MeshBasicMaterial({ color: 0x1f2937, side: THREE.DoubleSide });
  const bird = new THREE.Group();
  const right = new THREE.Mesh(geo, mat);
  const left = new THREE.Mesh(geo, mat);
  left.scale.z = -1;
  bird.add(right, left);
  bird.userData.right = right;
  bird.userData.left = left;
  return bird;
}

function rgb(hex) {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

export function setupScene11(options = {}) {
  const {
    modelPath = './assets/models/scene11.glb',
    initialLang = 'murut',
    smokeCount = 440, // number of mist puffs
    smokeSize = 0.26, // size of each puff as a fraction of the plane size
    fogHeight = 0.75, // how high the mist reaches on the pillars (1 = hides them completely)
    fogStormColor = 0x8f7fb8, // purple left behind by the storm
    fogMorningColor = 0xd3d6e6, // pale grey-lavender morning mist
    autoClearThreshold = 0.5, // rub away this much of the mist and the rest lifts by itself
    dimUnderSmoke = 0.6, // how dark the model is while it is hidden (1 = no change)
    // Sound. If a file is missing, a simple generated sound is used instead.
    mistAudioPath = './assets/audio/mist.mp3', // misty phase, fades out as the mist lifts
    forestAudioPath = './assets/audio/forest.mp3', // morning forest, fades in as the mist lifts
    riverAudioPath = './assets/audio/river.mp3', // always there, quiet in the mist and clearer in the morning
    revealAudioPath = './assets/audio/scene11_reveal.mp3', // optional short swell when the mist lifts
    soundVolume = 0.7, // overall level
    mistVolume = 0.9, // balance the three layers against each other (0 to 1)
    forestVolume = 0.8,
    riverVolume = 0.7,
    onAudioStateChange = null,
    onSmokeStateChange = null,
    onWipeProgress = null // called with 0..1 while the child rubs the mist away
  } = options;

  let disposed = false;

  const group = new THREE.Group();
  // Model, mist and light all live in `spin`, so rotating or zooming moves them together
  const spin = new THREE.Group();
  group.add(spin);

  // Size of the plane and the mist layer (fitted to the model once it loads)
  const area = {
    minX: -0.75,
    maxX: 0.75,
    minZ: -0.75,
    maxZ: 0.75,
    minY: 0.1,
    maxY: 1.0,
    topY: 1.15,
    fogTop: 0.9,
    cx: 0,
    cz: 0,
    size: 1.5
  };
  let focus = []; // pillar positions that the mist clings to
  const emissiveMats = []; // model materials that fade up once the mist lifts

  /* ---------- 1. Load the Scene 11 environment ---------- */

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.load(
    modelPath,
    (gltf) => {
      if (disposed) {
        gltf.scene.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
        });
        return;
      }
      spin.add(gltf.scene);
      fitToModel(gltf.scene);

      // Models exported from Blender often use only an emissive texture, which
      // lights do not affect, so the fade-up is applied to those materials directly.
      const seen = new Set();
      gltf.scene.traverse((o) => {
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        mats.forEach((m) => {
          if (m.emissiveMap && !seen.has(m)) {
            seen.add(m);
            emissiveMats.push({ mat: m, intensity: m.emissiveIntensity });
          }
        });
      });
      console.log(`${modelPath} loaded successfully!`);
    },
    undefined,
    (error) => {
      console.error(`Error loading ${modelPath}:`, error);
    }
  );

  // Cold purple-grey light under the mist, turning to plain pale morning light
  const stormLight = new THREE.Color(0xb7b0d6);
  const dayLight = new THREE.Color(0xe9eef7);
  const revealLight = new THREE.PointLight(0xb7b0d6, 1.6, 6);
  revealLight.position.set(0, 1.8, 1.0);
  spin.add(revealLight);

  /* ---------- 2. Mist (clings to the pillars, then lifts from the top down) ---------- */

  const stormA = rgb(fogStormColor);
  const stormB = rgb(0x7a8bb8); // a cooler blue-grey for variety
  const morning = rgb(fogMorningColor);

  const fogPositions = new Float32Array(smokeCount * 3);
  const fogColors = new Float32Array(smokeCount * 4); // r, g, b, alpha per puff
  const fogSeeds = new Float32Array(smokeCount);
  const fogH = new Float32Array(smokeCount); // 0 = ground, 1 = top of the mist
  const fogSpeed = new Float32Array(smokeCount);
  const fogAnchor = new Int16Array(smokeCount); // which pillar it clings to, -1 = free
  const fogRadius = new Float32Array(smokeCount);
  const fogAngle = new Float32Array(smokeCount);
  const fogOrbit = new Float32Array(smokeCount);
  const wiped = new Float32Array(smokeCount); // 0 = thick mist, 1 = rubbed away

  for (let i = 0; i < smokeCount; i++) {
    fogSeeds[i] = Math.random() * Math.PI * 2;
    fogSpeed[i] = 0.6 + Math.random() * 0.8;
    fogColors[i * 4] = stormA[0];
    fogColors[i * 4 + 1] = stormA[1];
    fogColors[i * 4 + 2] = stormA[2];
    fogColors[i * 4 + 3] = 0;
  }

  function fogY(i) {
    return area.minY + fogH[i] * (area.fogTop - area.minY);
  }

  function placePuff(i) {
    // Roughly 40% of the mist wraps around the pillars, the rest lies across the plane
    const anchored = focus.length > 0 && Math.random() < 0.4;
    if (anchored) {
      fogAnchor[i] = i % focus.length;
      fogRadius[i] = (0.04 + Math.random() * 0.2) * area.size;
      fogAngle[i] = Math.random() * Math.PI * 2;
      fogOrbit[i] = (Math.random() < 0.5 ? -1 : 1) * (0.03 + Math.random() * 0.05);
      fogH[i] = Math.pow(Math.random(), 1.2);
    } else {
      fogAnchor[i] = -1;
      fogPositions[i * 3] = area.minX + Math.random() * (area.maxX - area.minX);
      fogPositions[i * 3 + 2] = area.minZ + Math.random() * (area.maxZ - area.minZ);
      fogH[i] = Math.pow(Math.random(), 1.5); // thickest near the ground
    }
    fogPositions[i * 3 + 1] = fogY(i);
    if (anchored) {
      const f = focus[fogAnchor[i]];
      fogPositions[i * 3] = f.cx + Math.cos(fogAngle[i]) * fogRadius[i];
      fogPositions[i * 3 + 2] = f.cz + Math.sin(fogAngle[i]) * fogRadius[i] * 0.8;
    }
  }

  function resetFog() {
    for (let i = 0; i < smokeCount; i++) placePuff(i);
  }
  resetFog();

  const fogGeo = new THREE.BufferGeometry();
  const fogPosAttr = new THREE.BufferAttribute(fogPositions, 3);
  const fogColAttr = new THREE.BufferAttribute(fogColors, 4);
  fogGeo.setAttribute('position', fogPosAttr);
  fogGeo.setAttribute('color', fogColAttr);

  const fogTexture = createFogTexture();
  const fogMat = new THREE.PointsMaterial({
    map: fogTexture,
    size: smokeSize * area.size,
    sizeAttenuation: true,
    transparent: true,
    vertexColors: true,
    depthWrite: false
  });
  // Very large points are cut off by some phone GPUs, so cap the size on screen
  fogMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <logdepthbuf_vertex>',
      'gl_PointSize = min(gl_PointSize, 256.0);\n#include <logdepthbuf_vertex>'
    );
  };

  const fogPoints = new THREE.Points(fogGeo, fogMat);
  fogPoints.frustumCulled = false; // positions change every frame
  spin.add(fogPoints);

  // 0 = thick mist covering the plane, 1 = lifted to reveal Batu Punggul
  let smokeClear = 0;
  let targetClear = 0;
  let refillTimer = 0; // while > 0, rubbed-away mist comes back quickly
  let lastProgress = -1;

  function notifySmokeState() {
    if (typeof onSmokeStateChange === 'function') {
      onSmokeStateChange(targetClear >= 0.99 ? 'cleared' : 'smoky');
    }
  }

  function clearSmoke() {
    if (targetClear < 0.99) playReveal();
    targetClear = 1;
    notifySmokeState();
  }

  function summonSmoke() {
    targetClear = 0;
    refillTimer = 1.5;
    notifySmokeState();
  }

  function toggleSmokeReveal() {
    if (targetClear >= 0.99) summonSmoke();
    else clearSmoke();
  }

  /* ---------- 3. Morning birds (appear after the mist lifts) ---------- */

  const birds = [0, 1, 2, 3].map((i) => {
    const bird = createBird();
    bird.visible = false;
    spin.add(bird);
    return {
      bird,
      angle: (i / 4) * Math.PI * 2,
      speed: 0.35 + i * 0.07,
      radius: 0.4 + (i % 2) * 0.12,
      height: 0.25 + i * 0.08,
      flap: 8 + i,
      phase: i * 1.3
    };
  });

  // The tallest objects standing on the plane are the pillars
  function findFocusPoints(root) {
    let children = root.children.slice();
    while (children.length === 1 && children[0].children.length) {
      children = children[0].children.slice();
    }
    const items = [];
    children.forEach((obj) => {
      const box = new THREE.Box3().setFromObject(obj);
      if (box.isEmpty()) return;
      const a = spin.worldToLocal(box.min.clone());
      const b = spin.worldToLocal(box.max.clone());
      const minX = Math.min(a.x, b.x);
      const maxX = Math.max(a.x, b.x);
      const minZ = Math.min(a.z, b.z);
      const maxZ = Math.max(a.z, b.z);
      items.push({
        cx: (minX + maxX) / 2,
        cz: (minZ + maxZ) / 2,
        minY: Math.min(a.y, b.y),
        maxY: Math.max(a.y, b.y),
        area: (maxX - minX) * (maxZ - minZ)
      });
    });
    if (items.length >= 2) {
      items.sort((p, q) => q.area - p.area); // the biggest footprint is the ground
      const objects = items.slice(1).sort((p, q) => q.maxY - q.minY - (p.maxY - p.minY));
      return objects.slice(0, 2);
    }
    return [];
  }

  // Fit mist, light and birds to the size of the loaded model
  function fitToModel(root) {
    group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    if (box.isEmpty()) return;
    const a = spin.worldToLocal(box.min.clone());
    const b = spin.worldToLocal(box.max.clone());
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    const minZ = Math.min(a.z, b.z);
    const maxZ = Math.max(a.z, b.z);
    const padX = (maxX - minX) * 0.08;
    const padZ = (maxZ - minZ) * 0.08;

    area.minX = minX - padX;
    area.maxX = maxX + padX;
    area.minZ = minZ - padZ;
    area.maxZ = maxZ + padZ;
    area.minY = minY + 0.02;
    area.maxY = maxY;
    area.fogTop = minY + (maxY - minY) * fogHeight;
    area.topY = maxY;
    area.cx = (area.minX + area.maxX) / 2;
    area.cz = (area.minZ + area.maxZ) / 2;
    area.size = Math.max(area.maxX - area.minX, area.maxZ - area.minZ);

    focus = findFocusPoints(root);
    if (!focus.length) focus = [{ cx: area.cx, cz: area.cz, minY: area.minY, maxY }];

    fogMat.size = smokeSize * area.size;
    revealLight.position.set(area.cx, maxY + 0.6, area.cz + area.size * 0.25);
    birds.forEach((bd) => bd.bird.scale.setScalar(area.size / 1.8));
    resetFog();
  }

  /* ---------- 4. Touch: brush the mist away, then rotate and zoom ---------- */

  const wipePoint = new THREE.Vector3();
  let wipeUntil = 0;
  let gestureCleanup = null;

  // Before the reveal: one finger brushes the mist away.
  // After the reveal: one finger rotates, two fingers pinch to zoom.
  function attachGestures(domElement, camera) {
    if (gestureCleanup) gestureCleanup();

    const pointers = new Map();
    let startDist = 0;
    let startScale = 1;
    const ndc = new THREE.Vector2();
    const ray = new THREE.Raycaster();
    const inv = new THREE.Matrix4();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();

    domElement.style.touchAction = 'none';

    function pinchDistance() {
      const [p1, p2] = [...pointers.values()];
      return Math.hypot(p1.x - p2.x, p1.y - p2.y);
    }

    function wipeFrom(e) {
      const rect = domElement.getBoundingClientRect();
      ndc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      ray.setFromCamera(ndc, camera);
      spin.updateMatrixWorld(true);
      inv.copy(spin.matrixWorld).invert();
      ray.ray.applyMatrix4(inv); // into the mist's own coordinates
      plane.constant = -(area.minY + area.fogTop) / 2;
      if (ray.ray.intersectPlane(plane, hit)) {
        wipePoint.copy(hit);
        wipeUntil = performance.now() + 150;
      }
    }

    function onDown(e) {
      startAmbience(); // browsers only allow sound after a touch
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (domElement.setPointerCapture) domElement.setPointerCapture(e.pointerId);
      if (pointers.size === 2) {
        startDist = pinchDistance();
        startScale = spin.scale.x;
      } else if (pointers.size === 1 && targetClear < 0.5) {
        wipeFrom(e);
      }
    }

    function onMove(e) {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      p.x = e.clientX;
      p.y = e.clientY;

      if (pointers.size === 2) {
        if (startDist > 0) {
          const s = Math.min(2.5, Math.max(0.6, (startScale * pinchDistance()) / startDist));
          spin.scale.setScalar(s);
        }
      } else if (pointers.size === 1) {
        if (targetClear < 0.5) wipeFrom(e);
        else spin.rotation.y += dx * 0.01;
      }
    }

    function onUp(e) {
      pointers.delete(e.pointerId);
    }

    domElement.addEventListener('pointerdown', onDown);
    domElement.addEventListener('pointermove', onMove);
    domElement.addEventListener('pointerup', onUp);
    domElement.addEventListener('pointercancel', onUp);

    gestureCleanup = () => {
      domElement.removeEventListener('pointerdown', onDown);
      domElement.removeEventListener('pointermove', onMove);
      domElement.removeEventListener('pointerup', onUp);
      domElement.removeEventListener('pointercancel', onUp);
      gestureCleanup = null;
    };
    return gestureCleanup;
  }

  /* ---------- Sound effects ---------- */

  // Layers: the mist sound fades out as the mist lifts, the forest fades in, and the
  // river runs underneath all the time (quiet in the mist, clearer in the morning).
  // A soft rustle follows the finger while brushing, and a gentle swell plays
  // when the mist lifts.
  let ctx = null;
  let master = null;
  let soundStarted = false;
  let noiseBuffer = null;
  let duck = 1; // lowered while the narration plays
  let soundTick = 0;
  let nextDrip = 1;
  let nextChirp = 1;
  const fileData = { mist: null, forest: null, river: null, reveal: null }; // raw bytes, if the files exist
  const buffers = { mist: null, forest: null, river: null, reveal: null }; // decoded files
  const nodes = {};

  function loadSoundFile(key, path) {
    if (!path) return;
    fetch(encodeURI(path))
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((data) => {
        fileData[key] = data;
      })
      .catch(() => {});
  }
  loadSoundFile('mist', mistAudioPath);
  loadSoundFile('forest', forestAudioPath);
  loadSoundFile('river', riverAudioPath);
  loadSoundFile('reveal', revealAudioPath);

  function decodeFile(key, c) {
    const data = fileData[key];
    if (!data) return Promise.resolve(null);
    return new Promise((resolve) => {
      c.decodeAudioData(data.slice(0), resolve, () => resolve(null));
    });
  }

  function makeNoiseBuffer() {
    const seconds = 4;
    const buf = ctx.createBuffer(1, Math.floor(seconds * ctx.sampleRate), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  function loopSource(buffer, dest) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(dest);
    src.start();
    return src;
  }

  // Generated wind: low filtered noise that slowly swells and fades
  function buildWind(dest) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 350;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.35;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.1;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.15;
    lfo.connect(lfoDepth);
    lfoDepth.connect(windGain.gain);
    src.connect(lowpass);
    lowpass.connect(windGain);
    windGain.connect(dest);
    src.start();
    lfo.start();
  }

  // Generated calm river: soft band of noise
  function buildRiver(dest) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 700;
    band.Q.value = 0.5;
    const riverGain = ctx.createGain();
    riverGain.gain.value = 0.12;
    src.connect(band);
    band.connect(riverGain);
    riverGain.connect(dest);
    src.start();
  }

  // Soft rustle that follows the finger while brushing the mist
  function buildBrush() {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 2400;
    band.Q.value = 0.9;
    nodes.brushGain = ctx.createGain();
    nodes.brushGain.gain.value = 0;
    src.connect(band);
    band.connect(nodes.brushGain);
    nodes.brushGain.connect(master);
    src.start();
  }

  function playDrip() {
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const f = 1300 + Math.random() * 1100;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(f * 0.6, t + 0.08);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.06, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    osc.connect(g);
    g.connect(nodes.mistGain);
    osc.start(t);
    osc.stop(t + 0.14);
  }

  function playChirp() {
    const notes = 2 + Math.floor(Math.random() * 3);
    const base = 2400 + Math.random() * 1600;
    const t0 = ctx.currentTime;
    for (let j = 0; j < notes; j++) {
      const t = t0 + j * 0.13;
      const f = base * (1 + (Math.random() - 0.5) * 0.15);
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * (1.15 + Math.random() * 0.35), t + 0.07);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.05, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      osc.connect(g);
      g.connect(nodes.forestGain);
      osc.start(t);
      osc.stop(t + 0.12);
    }
  }

  // A gentle swell of air when the mist lifts
  function playReveal() {
    if (!ctx || !master || disposed) return;
    const t = ctx.currentTime;
    if (buffers.reveal) {
      const src = ctx.createBufferSource();
      src.buffer = buffers.reveal;
      src.connect(master);
      src.start(t);
      return;
    }
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(200, t);
    lowpass.frequency.exponentialRampToValueAtTime(1400, t + 1.4);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3, t + 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.0);
    src.connect(lowpass);
    lowpass.connect(g);
    g.connect(master);
    src.start(t);
    src.stop(t + 2.1);
  }

  // Must be called from a touch or click (the first touch on the scene does this)
  async function startAmbience() {
    if (disposed || soundStarted) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    soundStarted = true;
    ctx = new AC();
    if (ctx.state === 'suspended') ctx.resume();
    master = ctx.createGain();
    master.gain.value = soundVolume * duck;
    master.connect(ctx.destination);
    noiseBuffer = makeNoiseBuffer();

    const c = ctx;
    buffers.mist = await decodeFile('mist', c);
    if (disposed || ctx !== c) return; // the scene was left while the sounds were loading
    buffers.forest = await decodeFile('forest', c);
    if (disposed || ctx !== c) return;
    buffers.river = await decodeFile('river', c);
    if (disposed || ctx !== c) return;
    buffers.reveal = await decodeFile('reveal', c);
    if (disposed || ctx !== c) return;

    nodes.mistGain = ctx.createGain();
    nodes.mistGain.gain.value = 0;
    nodes.mistGain.connect(master);
    if (buffers.mist) loopSource(buffers.mist, nodes.mistGain);
    else buildWind(nodes.mistGain);

    nodes.forestGain = ctx.createGain();
    nodes.forestGain.gain.value = 0;
    nodes.forestGain.connect(master);
    if (buffers.forest) loopSource(buffers.forest, nodes.forestGain);

    nodes.riverGain = ctx.createGain();
    nodes.riverGain.gain.value = 0;
    nodes.riverGain.connect(master);
    if (buffers.river) loopSource(buffers.river, nodes.riverGain);
    else buildRiver(nodes.riverGain);

    buildBrush();
  }

  function stopAmbience() {
    if (ctx && ctx.close) ctx.close().catch(() => {});
    ctx = null;
    master = null;
    soundStarted = false;
    Object.keys(nodes).forEach((k) => delete nodes[k]);
  }

  function updateSound(delta, clear, brushing) {
    if (!ctx || !nodes.brushGain || !nodes.mistGain || !nodes.forestGain || !nodes.riverGain) return;

    // Generated drips and chirps (only if there is no recorded file for that layer)
    const mistLevel = 1 - smoothstep(0, 0.8, clear);
    const forestLevel = smoothstep(0.25, 1, clear);
    const riverLevel = 0.3 + 0.7 * smoothstep(0.1, 1, clear);
    nextDrip -= delta;
    if (nextDrip <= 0) {
      if (!buffers.mist && mistLevel > 0.05) playDrip();
      nextDrip = (1.2 + Math.random() * 3) * (1 + 2 * clear);
    }
    nextChirp -= delta;
    if (nextChirp <= 0) {
      if (!buffers.forest && forestLevel > 0.15) playChirp();
      nextChirp = 0.8 + Math.random() * 2.5;
    }

    // Levels are updated about ten times a second
    soundTick += delta;
    if (soundTick < 0.1) return;
    soundTick = 0;
    const now = ctx.currentTime;
    nodes.mistGain.gain.setTargetAtTime(mistLevel * mistVolume, now, 0.15);
    nodes.forestGain.gain.setTargetAtTime(forestLevel * forestVolume, now, 0.15);
    nodes.riverGain.gain.setTargetAtTime(riverLevel * riverVolume, now, 0.15);
    nodes.brushGain.gain.setTargetAtTime(brushing ? 0.14 : 0, now, 0.08);
    master.gain.setTargetAtTime(soundVolume * duck, now, 0.3);
  }

  function stopAllAudio() {
    stopNarration();
    stopAmbience();
  }

  /* ---------- 5. Narration audio (Murut / BM / Eng) ---------- */

  const audioFiles = {
    murut: encodeURI('./assets/audio/murut/AR page 11 murut.mpeg'),
    bm: encodeURI('./assets/audio/malay/AR page 11 malay.mp3'),
    eng: encodeURI('./assets/audio/eng/AR page 11 eng.mp3')
  };

  let currentLang = audioFiles[initialLang] ? initialLang : 'murut';
  const narrationAudio = new Audio(audioFiles[currentLang]);
  narrationAudio.preload = 'auto';

  function notifyAudioState(state) {
    if (typeof onAudioStateChange === 'function') {
      onAudioStateChange({ lang: currentLang, state });
    }
  }

  narrationAudio.addEventListener('play', () => {
    duck = 0.45;
    notifyAudioState('playing');
  });
  narrationAudio.addEventListener('pause', () => {
    duck = 1;
    notifyAudioState('paused');
  });
  narrationAudio.addEventListener('ended', () => {
    duck = 1;
    notifyAudioState('ended');
  });
  narrationAudio.addEventListener('error', () => {
    if (disposed) return;
    duck = 1;
    console.warn('Could not load narration audio:', narrationAudio.src);
    notifyAudioState('error');
  });

  function setLanguage(lang, autoPlay = true) {
    if (!audioFiles[lang]) return;
    startAmbience();
    const wasPlaying = !narrationAudio.paused;
    currentLang = lang;
    narrationAudio.pause();
    narrationAudio.src = audioFiles[currentLang];
    narrationAudio.currentTime = 0;
    notifyAudioState('ready');

    if (autoPlay || wasPlaying) {
      narrationAudio.play().catch((err) => {
        console.warn('Audio playback blocked until user interaction:', err);
      });
    }
  }

  function playNarration() {
    startAmbience();
    if (!narrationAudio.src) {
      narrationAudio.src = audioFiles[currentLang];
    }
    return narrationAudio.play().catch((err) => {
      console.warn('Audio playback blocked until user interaction:', err);
    });
  }

  function pauseNarration() {
    narrationAudio.pause();
  }

  function stopNarration() {
    narrationAudio.pause();
    narrationAudio.currentTime = 0;
    notifyAudioState('stopped');
  }

  /* ---------- 6. Frame-by-frame update ---------- */

  let prevElapsed = 0;
  function update(elapsedTime) {
    if (disposed) return;
    const delta = Math.min(Math.max(elapsedTime - prevElapsed, 0), 0.05);
    prevElapsed = elapsedTime;
    const unit = area.size / 1.8; // scales speeds to the size of the plane

    // Smoothly move between misty and lifted
    smokeClear += (targetClear - smokeClear) * Math.min(1, delta * 1.5);
    const clear = smokeClear;

    // Light and model fade up gently as the mist lifts (no glow, never brighter than normal)
    revealLight.intensity = 1.6 + clear * 0.8;
    revealLight.color.lerpColors(stormLight, dayLight, clear);
    const brightness = dimUnderSmoke + (1 - dimUnderSmoke) * clear;
    emissiveMats.forEach((em) => {
      em.mat.emissiveIntensity = em.intensity * brightness;
    });

    // ----- Mist: drifts slowly, clings to the pillars, and lifts from the top down -----
    const lift = 1 - clear * 1.25; // height above which the mist has already gone
    const wipeActive = performance.now() < wipeUntil;
    const wipeR = 0.16 * area.size;
    const refill = refillTimer > 0 ? 0.8 : 0.03;
    if (refillTimer > 0) refillTimer = Math.max(0, refillTimer - delta);
    const width = area.maxX - area.minX;
    const depth = area.maxZ - area.minZ;
    let wipedSum = 0;

    for (let i = 0; i < smokeCount; i++) {
      const k = i * 3;
      const seed = fogSeeds[i];
      const spd = fogSpeed[i];
      const h = fogH[i];
      let x;
      let z;

      if (fogAnchor[i] >= 0) {
        // Mist wrapped around a pillar, turning very slowly
        const f = focus[fogAnchor[i]];
        fogAngle[i] += fogOrbit[i] * delta;
        const r = fogRadius[i] * (1 + 0.12 * Math.sin(elapsedTime * 0.3 + seed));
        x = f.cx + Math.cos(fogAngle[i]) * r;
        z = f.cz + Math.sin(fogAngle[i]) * r * 0.8;
      } else {
        // Mist lying across the plane, drifting sideways with a gentle swirl
        x = fogPositions[k];
        z = fogPositions[k + 2];
        x += (Math.cos(elapsedTime * 0.18 + seed) * 0.03 + 0.025 * spd) * unit * delta;
        z += Math.sin(elapsedTime * 0.15 + seed * 1.7) * 0.03 * unit * delta;
        // Wrap around the edges so the mist flows on without popping
        if (x > area.maxX) x -= width;
        else if (x < area.minX) x += width;
        if (z > area.maxZ) z -= depth;
        else if (z < area.minZ) z += depth;
      }
      const y = fogY(i) + Math.sin(elapsedTime * 0.35 + seed) * 0.02 * unit;

      fogPositions[k] = x;
      fogPositions[k + 1] = y;
      fogPositions[k + 2] = z;

      // Brushing: puffs near the finger fade out, then slowly drift back
      if (wipeActive) {
        const wx = x - wipePoint.x;
        const wz = z - wipePoint.z;
        if (wx * wx + wz * wz < wipeR * wipeR) {
          wiped[i] = Math.min(1, wiped[i] + 2.5 * delta);
        }
      }
      if (targetClear < 0.5) wiped[i] = Math.max(0, wiped[i] - refill * delta);
      wipedSum += wiped[i];

      // Lifting: high mist thins out first, a low valley mist stays behind
      let visible = 1 - smoothstep(lift, lift + 0.25, h);
      visible = Math.max(visible, 0.12 * (1 - h) * clear);

      const edgeFade =
        fogAnchor[i] >= 0
          ? 1
          : smoothstep(0, 0.1 * width, Math.min(x - area.minX, area.maxX - x)) *
            smoothstep(0, 0.1 * depth, Math.min(z - area.minZ, area.maxZ - z));
      fogColors[i * 4 + 3] = 0.55 * visible * (1 - wiped[i]) * edgeFade * (1 - 0.4 * h);

      // Colour: storm purple or blue-grey, easing to pale morning mist as it lifts
      const tint = 0.5 + 0.5 * Math.sin(seed * 3);
      const mix = clear * (0.55 + 0.45 * h);
      for (let c = 0; c < 3; c++) {
        const base = stormA[c] + (stormB[c] - stormA[c]) * tint;
        fogColors[i * 4 + c] = base + (morning[c] - base) * mix;
      }
    }
    fogPosAttr.needsUpdate = true;
    fogColAttr.needsUpdate = true;

    // Progress of the brushing, and lift everything once enough is gone
    const progress = wipedSum / smokeCount;
    if (typeof onWipeProgress === 'function' && Math.abs(progress - lastProgress) > 0.01) {
      lastProgress = progress;
      onWipeProgress(progress);
    }
    if (targetClear < 0.5 && progress >= autoClearThreshold) {
      clearSmoke();
    }

    updateSound(delta, clear, wipeActive);

    // Birds circle above the pillars once the mist has lifted
    birds.forEach((bd) => {
      bd.bird.visible = clear > 0.3;
      if (!bd.bird.visible) return;
      const grow = smoothstep(0.3, 1, clear);
      bd.angle += bd.speed * delta;
      const r = bd.radius * area.size;
      bd.bird.position.set(
        area.cx + Math.cos(bd.angle) * r,
        area.topY + bd.height * area.size + Math.sin(elapsedTime * 1.3 + bd.phase) * 0.02,
        area.cz + Math.sin(bd.angle) * r
      );
      bd.bird.rotation.y = Math.atan2(-Math.cos(bd.angle), -Math.sin(bd.angle));
      bd.bird.scale.setScalar(Math.max(0.0001, unit * grow));
      const flap = Math.sin(elapsedTime * bd.flap + bd.phase) * 0.7;
      bd.bird.userData.right.rotation.x = flap;
      bd.bird.userData.left.rotation.x = -flap;
    });
  }

  /* ---------- Clean-up (call when leaving this scene) ---------- */

  function dispose() {
    if (disposed) return;
    disposed = true;

    if (gestureCleanup) gestureCleanup();
    stopAmbience();
    narrationAudio.pause();
    narrationAudio.removeAttribute('src');
    narrationAudio.load();

    // Put the model's materials back the way they were
    emissiveMats.forEach((em) => {
      em.mat.emissiveIntensity = em.intensity;
    });

    group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      mats.forEach((m) => {
        Object.keys(m).forEach((key) => {
          const v = m[key];
          if (v && v.isTexture) v.dispose();
        });
        m.dispose();
      });
    });
    fogTexture.dispose();

    group.removeFromParent();
  }

  return {
    group,
    update,
    clearSmoke,
    summonSmoke,
    toggleSmokeReveal,
    attachGestures,
    dispose,
    startAmbience, // call from a button or tap if you are not using attachGestures
    stopAllAudio,
    audioController: {
      setLanguage,
      playNarration,
      pauseNarration,
      stopNarration,
      getLanguage: () => currentLang
    }
  };
}