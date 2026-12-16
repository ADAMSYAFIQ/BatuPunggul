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
  ctx.clearRect(0, 0, 128, 128);
  for (let k = 0; k < 8; k++) {
    const cx = 64 + (Math.random() - 0.5) * 40;
    const cy = 64 + (Math.random() - 0.5) * 40;
    const r = 28 + Math.random() * 20;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
    grad.addColorStop(0.6, 'rgba(235, 240, 255, 0.22)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

// White ring used for the "brush/tap here" circle hint and the tap ripple
function createRingTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.beginPath();
  ctx.arc(64, 64, 50, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(64, 64, 50, 0, Math.PI * 2);
  ctx.stroke();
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

const DEFAULT_HINT_TEXT = {
  murut: 'Sapukan / ketuk kabus untuk melihat Batu Punggul!',
  bm: 'Sapukan / ketuk kabus untuk melihat Batu Punggul!',
  eng: 'Swipe or tap the mist to reveal Batu Punggul!'
};

export function setupScene11(options = {}) {
  const {
    modelPath = './assets/models/scene11.glb',
    initialLang = 'murut',
    smokeCount = 65,
    smokeSize = 0.42,
    fogHeight = 0.75,
    fogStormColor = 0xc9c2e6,
    fogMorningColor = 0xeef2ff,
    autoClearThreshold = 0.5,
    dimUnderSmoke = 0.6,
    showHint = true,
    hintColor = 0xffc857,
    showHintMessage = true,
    hintText = {},
    mistAudioPath = './assets/audio/mist.mp3',
    forestAudioPath = './assets/audio/forest.mp3',
    riverAudioPath = './assets/audio/river.mp3',
    soundVolume = 0.7,
    mistVolume = 0.9,
    forestVolume = 0.8,
    riverVolume = 0.7,
    onAudioStateChange = null,
    onSmokeStateChange = null,
    onWipeProgress = null
  } = options;

  let disposed = false;

  const group = new THREE.Group();
  const spin = new THREE.Group();
  group.add(spin);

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
  let focus = [];
  const emissiveMats = [];

  /* ---------- Hint message & 3D circle rings ---------- */

  const hintMessages = { ...DEFAULT_HINT_TEXT, ...hintText };
  let hintEl = null;
  let hintDismissed = false;
  let hintShown = false;
  let hintLang = '';

  function ensureHintEl() {
    if (!showHintMessage || typeof document === 'undefined') return null;
    if (hintEl) return hintEl;
    const host =
      document.getElementById('ar-container') ||
      document.getElementById('viewer-3d-stage') ||
      document.body;
    hintEl = document.createElement('div');
    hintEl.className = 'scene11-hint-badge';
    Object.assign(hintEl.style, {
      position: 'fixed',
      top: '76px',
      left: '50%',
      transform: 'translateX(-50%)',
      maxWidth: 'min(92vw, 420px)',
      background: 'rgba(15, 23, 42, 0.94)',
      color: '#ffffff',
      padding: '10px 18px',
      borderRadius: '999px',
      border: '2px solid #ffc857',
      fontFamily: 'sans-serif',
      fontSize: '14px',
      fontWeight: '700',
      lineHeight: '1.3',
      textAlign: 'center',
      zIndex: '35',
      display: 'none',
      opacity: '0',
      transition: 'opacity 0.25s ease',
      pointerEvents: 'none',
      boxShadow: '0 6px 20px rgba(0, 0, 0, 0.35)'
    });
    host.appendChild(hintEl);
    return hintEl;
  }

  function renderHint() {
    const el = ensureHintEl();
    if (!el) return;
    const lang = typeof currentLang === 'string' ? currentLang : initialLang;
    const shouldShow = !hintDismissed;
    if (shouldShow !== hintShown || lang !== hintLang) {
      hintShown = shouldShow;
      hintLang = lang;
      el.textContent = hintMessages[lang] || hintMessages.bm || hintMessages.eng || '';
      if (shouldShow) {
        el.style.display = 'block';
        requestAnimationFrame(() => {
          if (hintEl && hintShown) hintEl.style.opacity = '1';
        });
      } else {
        el.style.opacity = '0';
        setTimeout(() => {
          if (hintEl && !hintShown) el.style.display = 'none';
        }, 260);
      }
    }
  }

  const ringTex = createRingTexture();
  const hintRings = [];
  let circleHintVisible = !!showHint;

  function clearCircleHintRings() {
    hintRings.forEach((h) => {
      spin.remove(h.sprite);
      spin.remove(h.ripple);
      h.mat.dispose();
      h.rippleMat.dispose();
    });
    hintRings.length = 0;
  }

  function buildCircleHintRings() {
    clearCircleHintRings();
    if (!showHint) return;
    const ringColor = new THREE.Color(hintColor);
    const points = focus.length > 0 ? focus : [{ cx: area.cx, cz: area.cz, maxY: area.fogTop }];

    points.forEach((pt, idx) => {
      const mat = new THREE.SpriteMaterial({
        map: ringTex,
        color: ringColor,
        transparent: true,
        depthTest: false,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.renderOrder = 10;
      sprite.visible = circleHintVisible;
      spin.add(sprite);

      const rippleMat = new THREE.SpriteMaterial({
        map: ringTex,
        color: ringColor,
        transparent: true,
        depthTest: false,
        depthWrite: false
      });
      const ripple = new THREE.Sprite(rippleMat);
      ripple.renderOrder = 11;
      ripple.visible = false;
      spin.add(ripple);

      hintRings.push({
        sprite,
        mat,
        ripple,
        rippleMat,
        rippleT: -1,
        x: pt.cx,
        y: (typeof pt.maxY === 'number' ? pt.maxY : area.fogTop) + 0.06,
        z: pt.cz,
        phase: idx * 0.9
      });
    });
  }

  function triggerCircleRipple() {
    circleHintVisible = false;
    hintRings.forEach((h) => {
      h.sprite.visible = false;
      h.rippleT = 0;
      h.ripple.visible = true;
    });
  }

  function dismissHints() {
    hintDismissed = true;
    renderHint();
    triggerCircleRipple();
  }

  function setHintVisible(visible = true) {
    hintDismissed = !visible;
    circleHintVisible = !!visible && showHint;
    if (!visible) {
      hintRings.forEach((h) => {
        h.sprite.visible = false;
      });
    }
    renderHint();
  }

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
      buildCircleHintRings();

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

  const stormLight = new THREE.Color(0xb7b0d6);
  const dayLight = new THREE.Color(0xe9eef7);
  const revealLight = new THREE.PointLight(0xb7b0d6, 1.6, 6);
  revealLight.position.set(0, 1.8, 1.0);
  spin.add(revealLight);

  /* ---------- 2. Mist (Sprite puffs visible in AR & 3D) ---------- */

  const stormColorObj = new THREE.Color(fogStormColor);
  const morningColorObj = new THREE.Color(fogMorningColor);
  const fogTexture = createFogTexture();

  const fogGroup = new THREE.Group();
  fogGroup.name = 'Scene11MistSprites';
  spin.add(fogGroup);

  const puffs = Array.from({ length: smokeCount }, (_, i) => {
    const mat = new THREE.SpriteMaterial({
      map: fogTexture,
      color: stormColorObj.clone(),
      transparent: true,
      opacity: 0.65,
      depthTest: false,
      depthWrite: false
    });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 7;
    sprite.frustumCulled = false;
    fogGroup.add(sprite);

    return {
      sprite,
      mat,
      seed: Math.random() * Math.PI * 2,
      speed: 0.6 + Math.random() * 0.8,
      h: Math.random(),
      anchor: -1,
      radius: 0.15,
      angle: Math.random() * Math.PI * 2,
      orbit: 0.04,
      wiped: 0,
      baseScale: 0.8 + ((i * 5) % 5) * 0.1
    };
  });

  function fogY(p) {
    return area.minY + p.h * (area.fogTop - area.minY);
  }

  function placePuff(p, index = 0) {
    const anchored = focus.length > 0 && Math.random() < 0.4;
    if (anchored) {
      p.anchor = index % focus.length;
      p.radius = (0.04 + Math.random() * 0.2) * area.size;
      p.angle = Math.random() * Math.PI * 2;
      p.orbit = (Math.random() < 0.5 ? -1 : 1) * (0.03 + Math.random() * 0.05);
      p.h = Math.pow(Math.random(), 1.2);
      const f = focus[p.anchor];
      p.sprite.position.set(
        f.cx + Math.cos(p.angle) * p.radius,
        fogY(p),
        f.cz + Math.sin(p.angle) * p.radius * 0.8
      );
    } else {
      p.anchor = -1;
      p.h = Math.pow(Math.random(), 1.5);
      p.sprite.position.set(
        area.minX + Math.random() * (area.maxX - area.minX),
        fogY(p),
        area.minZ + Math.random() * (area.maxZ - area.minZ)
      );
    }
  }

  function resetFog() {
    puffs.forEach((p, idx) => {
      p.wiped = 0;
      placePuff(p, idx);
    });
  }
  resetFog();

  let smokeClear = 0;
  let targetClear = 0;
  let refillTimer = 0;
  let lastProgress = -1;

  function notifySmokeState() {
    if (typeof onSmokeStateChange === 'function') {
      onSmokeStateChange(targetClear >= 0.99 ? 'cleared' : 'smoky');
    }
  }

  function clearSmoke() {
    dismissHints();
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

  /* ---------- 3. Morning birds ---------- */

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
      items.sort((p, q) => q.area - p.area);
      const objects = items.slice(1).sort((p, q) => q.maxY - q.minY - (p.maxY - p.minY));
      return objects.slice(0, 2);
    }
    return [];
  }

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

    revealLight.position.set(area.cx, maxY + 0.6, area.cz + area.size * 0.25);
    birds.forEach((bd) => bd.bird.scale.setScalar(area.size / 1.8));
    resetFog();
  }

  /* ---------- 4. Touch: brush the mist away, then rotate and zoom ---------- */

  const wipePoint = new THREE.Vector3();
  let wipeUntil = 0;
  let gestureCleanup = null;

  function wipeFromScreenCoords(clientX, clientY, domElement, camera) {
    if (!domElement || !camera) return;
    const rect = domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    spin.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(spin.matrixWorld).invert();
    ray.ray.applyMatrix4(inv);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(area.minY + area.fogTop) / 2);
    const hit = new THREE.Vector3();
    if (ray.ray.intersectPlane(plane, hit)) {
      wipePoint.copy(hit);
      wipeUntil = performance.now() + 180;
    }
  }

  function handleTap(clientX, clientY, camera, domElement) {
    if (disposed || !camera || !domElement) return 'none';
    startAmbience();
    if (targetClear < 0.5) {
      dismissHints();
      wipeFromScreenCoords(clientX, clientY, domElement, camera);
      const radius = 0.26 * area.size;
      for (const p of puffs) {
        const dx = p.sprite.position.x - wipePoint.x;
        const dz = p.sprite.position.z - wipePoint.z;
        if (dx * dx + dz * dz < radius * radius) {
          p.wiped = Math.min(1, p.wiped + 0.5);
        }
      }
      return 'mist_wipe';
    }
    return 'none';
  }

  function attachGestures(domElement, camera) {
    if (gestureCleanup) gestureCleanup();

    const pointers = new Map();
    let startDist = 0;
    let startScale = 1;

    domElement.style.touchAction = 'none';

    function pinchDistance() {
      const [p1, p2] = [...pointers.values()];
      return Math.hypot(p1.x - p2.x, p1.y - p2.y);
    }

    function onDown(e) {
      startAmbience();
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (domElement.setPointerCapture) {
        try {
          domElement.setPointerCapture(e.pointerId);
        } catch {}
      }
      if (pointers.size === 2) {
        startDist = pinchDistance();
        startScale = spin.scale.x;
      } else if (pointers.size === 1 && targetClear < 0.5) {
        dismissHints();
        wipeFromScreenCoords(e.clientX, e.clientY, domElement, camera);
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
        if (targetClear < 0.5) {
          dismissHints();
          wipeFromScreenCoords(e.clientX, e.clientY, domElement, camera);
        } else {
          spin.rotation.y += dx * 0.01;
        }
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

  let ctx = null;
  let master = null;
  let soundStarted = false;
  let noiseBuffer = null;
  let duck = 1;
  let soundTick = 0;
  let nextDrip = 1;
  let nextChirp = 1;
  const fileData = { mist: null, forest: null, river: null };
  const buffers = { mist: null, forest: null, river: null };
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

  function playReveal() {
    if (!ctx || !master || disposed) return;
    const t = ctx.currentTime;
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
    if (disposed || ctx !== c) return;
    buffers.forest = await decodeFile('forest', c);
    if (disposed || ctx !== c) return;
    buffers.river = await decodeFile('river', c);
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
  renderHint();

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
    renderHint();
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
    const unit = area.size / 1.8;

    renderHint();

    smokeClear += (targetClear - smokeClear) * Math.min(1, delta * 1.5);
    const clear = smokeClear;

    revealLight.intensity = 1.6 + clear * 0.8;
    revealLight.color.lerpColors(stormLight, dayLight, clear);
    const brightness = dimUnderSmoke + (1 - dimUnderSmoke) * clear;
    emissiveMats.forEach((em) => {
      em.mat.emissiveIntensity = em.intensity * brightness;
    });

    const lift = 1 - clear * 1.25;
    const wipeActive = performance.now() < wipeUntil;
    const wipeR = 0.22 * area.size;
    const refill = refillTimer > 0 ? 0.8 : 0.03;
    if (refillTimer > 0) refillTimer = Math.max(0, refillTimer - delta);
    const width = area.maxX - area.minX;
    const depth = area.maxZ - area.minZ;
    let wipedSum = 0;

    for (let i = 0; i < puffs.length; i++) {
      const p = puffs[i];
      const pos = p.sprite.position;

      if (p.anchor >= 0 && focus[p.anchor]) {
        const f = focus[p.anchor];
        p.angle += p.orbit * delta;
        const r = p.radius * (1 + 0.12 * Math.sin(elapsedTime * 0.3 + p.seed));
        pos.x = f.cx + Math.cos(p.angle) * r;
        pos.z = f.cz + Math.sin(p.angle) * r * 0.8;
      } else {
        pos.x += (Math.cos(elapsedTime * 0.18 + p.seed) * 0.03 + 0.025 * p.speed) * unit * delta;
        pos.z += Math.sin(elapsedTime * 0.15 + p.seed * 1.7) * 0.03 * unit * delta;
        if (pos.x > area.maxX) pos.x -= width;
        else if (pos.x < area.minX) pos.x += width;
        if (pos.z > area.maxZ) pos.z -= depth;
        else if (pos.z < area.minZ) pos.z += depth;
      }
      pos.y = fogY(p) + Math.sin(elapsedTime * 0.35 + p.seed) * 0.02 * unit;

      if (wipeActive) {
        const wx = pos.x - wipePoint.x;
        const wz = pos.z - wipePoint.z;
        if (wx * wx + wz * wz < wipeR * wipeR) {
          p.wiped = Math.min(1, p.wiped + 2.5 * delta);
        }
      }
      if (targetClear < 0.5) p.wiped = Math.max(0, p.wiped - refill * delta);
      wipedSum += p.wiped;

      let visible = 1 - smoothstep(lift, lift + 0.25, p.h);
      visible = Math.max(visible, 0.15 * (1 - p.h) * clear);

      const alpha = 0.65 * visible * (1 - p.wiped) * (1 - 0.35 * p.h);
      p.mat.opacity = Math.max(0, Math.min(0.85, alpha));
      p.sprite.visible = p.mat.opacity > 0.015;

      const puffSize = smokeSize * area.size * p.baseScale;
      p.sprite.scale.set(puffSize, puffSize, 1);

      const tint = 0.5 + 0.5 * Math.sin(p.seed * 3);
      const mix = clear * (0.55 + 0.45 * p.h);
      p.mat.color
        .copy(stormColorObj)
        .lerp(morningColorObj, mix * (0.4 + 0.6 * tint));
    }

    const progress = wipedSum / puffs.length;
    if (typeof onWipeProgress === 'function' && Math.abs(progress - lastProgress) > 0.01) {
      lastProgress = progress;
      onWipeProgress(progress);
    }
    if (targetClear < 0.5 && progress >= autoClearThreshold) {
      clearSmoke();
    }

    for (let i = 0; i < hintRings.length; i++) {
      const h = hintRings[i];
      h.sprite.visible = circleHintVisible && targetClear < 0.5;
      if (h.sprite.visible) {
        const pulse = 0.5 + 0.5 * Math.sin(elapsedTime * 3 + h.phase);
        const s = 0.12 * area.size * (0.85 + 0.25 * pulse);
        h.sprite.scale.set(s, s, 1);
        h.sprite.position.set(h.x, h.y, h.z);
        h.mat.opacity = 0.5 + 0.4 * pulse;
      }
      if (h.rippleT >= 0) {
        h.rippleT += delta;
        const p = Math.min(1, h.rippleT / 0.6);
        const s = 0.12 * area.size * (0.8 + 1.8 * p);
        h.ripple.scale.set(s, s, 1);
        h.ripple.position.set(h.x, h.y, h.z);
        h.rippleMat.opacity = (1 - p) * 0.8;
        if (p >= 1) {
          h.rippleT = -1;
          h.ripple.visible = false;
        }
      }
    }

    updateSound(delta, clear, wipeActive);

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

    clearCircleHintRings();
    ringTex.dispose();

    if (hintEl && hintEl.parentNode) {
      hintEl.parentNode.removeChild(hintEl);
      hintEl = null;
    }
    hintShown = false;

    emissiveMats.forEach((em) => {
      em.mat.emissiveIntensity = em.intensity;
    });

    puffs.forEach((p) => {
      fogGroup.remove(p.sprite);
      p.mat.dispose();
    });
    spin.remove(fogGroup);
    fogTexture.dispose();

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

    group.removeFromParent();
  }

  return {
    group,
    update,
    clearSmoke,
    summonSmoke,
    toggleSmokeReveal,
    handleTap,
    setHintVisible,
    attachGestures,
    dispose,
    startAmbience,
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
