import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

function roundedRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function createShoutSprite(text, bgColor = '#1e3a8a', borderColor = '#fde047', textColor = '#ffffff') {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 176;
  const ctx = canvas.getContext('2d');

  const pad = 16;
  const w = canvas.width - pad * 2;
  const h = canvas.height - pad * 2;

  ctx.fillStyle = bgColor;
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 8;

  roundedRectPath(ctx, pad, pad, w, h, 34);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.font = 'bold 58px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 3);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false
  });

  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.36, 0.13, 1);
  sprite.visible = false;
  return sprite;
}

function createSplashRingTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);

  ctx.strokeStyle = 'rgba(224, 242, 254, 0.9)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(64, 64, 46, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(64, 64, 30, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createHintRingTexture() {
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

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createFlameTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);

  const grad = ctx.createRadialGradient(64, 72, 6, 64, 64, 58);
  grad.addColorStop(0.0, 'rgba(255, 255, 210, 1.0)');
  grad.addColorStop(0.32, 'rgba(255, 196, 40, 0.92)');
  grad.addColorStop(0.68, 'rgba(249, 115, 22, 0.55)');
  grad.addColorStop(1.0, 'rgba(234, 88, 12, 0.0)');

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(64, 66, 36, 52, 0, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createRiverRippleTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(224, 242, 254, 0.35)';
  ctx.lineWidth = 2.5;
  for (let i = 0; i < 10; i++) {
    const y = ((i + 0.5) / 10) * 256;
    ctx.beginPath();
    ctx.moveTo(12, y);
    ctx.lineTo(244, y);
    ctx.stroke();
  }

  const rings = [
    { cx: 68, cy: 76, r: 22 },
    { cx: 164, cy: 148, r: 26 },
    { cx: 215, cy: 92, r: 18 }
  ];
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 2.5;
  rings.forEach(({ cx, cy, r }) => {
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 1.25, r * 0.72, 0, 0, Math.PI * 2);
    ctx.stroke();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.needsUpdate = true;
  return tex;
}

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function attachScene4DioramaExtras(targetHolder, gltfRoot, options = {}) {
  const {
    seed = 4,
    grassCount = 44,
    pebbleCount = 20,
    treeCount = 7,
    sparkleCount = 26,
    riverFlowSpeed = 0.35,
    riverEdge = 'bottom',
    riverStripRatio = 0.17,
    avoidPoints = [],
    clearanceRadius = 0.16
  } = options;

  targetHolder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(gltfRoot);
  if (box.isEmpty()) {
    return { update() {}, dispose() {} };
  }

  const max = targetHolder.worldToLocal(box.max.clone());

  let groundMesh = gltfRoot;
  let groundBox = box.clone();
  let bestArea = 0;

  gltfRoot.traverse((obj) => {
    if (!obj.isMesh) return;
    const b = new THREE.Box3().setFromObject(obj);
    if (b.isEmpty()) return;
    const lMin = targetHolder.worldToLocal(b.min.clone());
    const lMax = targetHolder.worldToLocal(b.max.clone());
    const area = Math.abs((lMax.x - lMin.x) * (lMax.z - lMin.z));
    if (area > bestArea) {
      bestArea = area;
      groundMesh = obj;
      groundBox = b.clone();
    }
  });

  const gMin = targetHolder.worldToLocal(groundBox.min.clone());
  const gMax = targetHolder.worldToLocal(groundBox.max.clone());
  const plateauTopY = gMax.y;

  const isBottom = riverEdge === 'bottom';
  let riverMinX = gMin.x + 0.02;
  let riverMaxX = gMax.x - 0.02;
  let riverMinZ = isBottom ? gMax.z - (gMax.z - gMin.z) * riverStripRatio : gMin.z + 0.02;
  let riverMaxZ = isBottom ? gMax.z - 0.01 : gMax.z - 0.02;

  if (!isBottom) {
    riverMinX = gMax.x - (gMax.x - gMin.x) * riverStripRatio;
    riverMaxX = gMax.x - 0.01;
    riverMinZ = gMin.z + 0.02;
    riverMaxZ = gMax.z - 0.02;
  }

  let riverMesh = null;
  gltfRoot.traverse((obj) => {
    if (!obj.isMesh) return;
    const name = (obj.name || '').toLowerCase();
    if (name.includes('river') || name.includes('water') || name.includes('stream')) {
      const mBox = new THREE.Box3().setFromObject(obj);
      if (!mBox.isEmpty()) {
        riverMesh = obj;
        const mMin = targetHolder.worldToLocal(mBox.min.clone());
        const mMax = targetHolder.worldToLocal(mBox.max.clone());
        riverMinX = mMin.x;
        riverMaxX = mMax.x;
        riverMinZ = mMin.z;
        riverMaxZ = mMax.z;
      }
    }
  });

  const raycaster = new THREE.Raycaster();
  const rayOrigin = new THREE.Vector3();
  const rayDown = new THREE.Vector3(0, -1, 0);

  function sampleSurfaceY(x, z, targetObj = groundMesh, minAllowedY = plateauTopY - 0.12) {
    rayOrigin.set(x, max.y + 0.5, z);
    targetHolder.localToWorld(rayOrigin);
    raycaster.set(rayOrigin, rayDown);
    const hits = raycaster.intersectObject(targetObj, true);
    if (!hits.length) return null;
    const localPt = targetHolder.worldToLocal(hits[0].point.clone());
    if (localPt.y < minAllowedY) return null;
    return localPt.y;
  }

  const extrasGroup = new THREE.Group();
  extrasGroup.name = 'Scene4DioramaExtras';
  targetHolder.add(extrasGroup);

  const disposables = [];
  const rand = seededRandom(seed);

  /* ---------- 1. Animated River Ripples + Sparkles ---------- */
  const rWidth = Math.max(0.05, riverMaxX - riverMinX);
  const rDepth = Math.max(0.04, riverMaxZ - riverMinZ);
  const rCenterX = (riverMinX + riverMaxX) * 0.5;
  const rCenterZ = (riverMinZ + riverMaxZ) * 0.5;

  const sampledRiver =
    sampleSurfaceY(rCenterX, rCenterZ, riverMesh || groundMesh, plateauTopY - 0.15) ??
    plateauTopY;
  const waterSurfaceY = sampledRiver + 0.002;

  const rippleTex = createRiverRippleTexture();
  const rippleGeo = new THREE.PlaneGeometry(rWidth * 0.96, rDepth * 0.88);
  rippleGeo.rotateX(-Math.PI / 2);
  const rippleMat = new THREE.MeshBasicMaterial({
    map: rippleTex,
    transparent: true,
    opacity: 0.65,
    depthWrite: false
  });
  const ripplePlane = new THREE.Mesh(rippleGeo, rippleMat);
  ripplePlane.position.set(rCenterX, waterSurfaceY, rCenterZ);
  ripplePlane.renderOrder = 4;
  extrasGroup.add(ripplePlane);
  disposables.push(rippleTex, rippleGeo, rippleMat);

  const sparkleSurfaceY = waterSurfaceY + 0.0015;
  const sparklePositions = new Float32Array(sparkleCount * 3);
  const sparklePhases = new Float32Array(sparkleCount);
  for (let i = 0; i < sparkleCount; i++) {
    const sx = riverMinX + rand() * rWidth;
    const sz = riverMinZ + rand() * rDepth;
    const sy =
      (sampleSurfaceY(sx, sz, riverMesh || groundMesh, plateauTopY - 0.15) ?? sampledRiver) +
      0.0015;
    sparklePositions[i * 3] = sx;
    sparklePositions[i * 3 + 1] = sy;
    sparklePositions[i * 3 + 2] = sz;
    sparklePhases[i] = rand() * Math.PI * 2;
  }
  const sparkleGeo = new THREE.BufferGeometry();
  const sparkleAttr = new THREE.BufferAttribute(sparklePositions, 3);
  sparkleGeo.setAttribute('position', sparkleAttr);
  const sparkleMat = new THREE.PointsMaterial({
    color: 0xffffff,
    size: 0.009,
    transparent: true,
    opacity: 0.7,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const sparkles = new THREE.Points(sparkleGeo, sparkleMat);
  sparkles.frustumCulled = false;
  extrasGroup.add(sparkles);
  disposables.push(sparkleGeo, sparkleMat);

  /* ---------- 2. Land Clearing Bounds ---------- */
  const landMinX = gMin.x + 0.05;
  const landMaxX = gMax.x - 0.05;
  const landMinZ = gMin.z + 0.05;
  const landMaxZ = (isBottom ? riverMinZ : gMax.z) - 0.025;

  function isValidLandSpot(x, z, extraClearance = 0) {
    if (x < landMinX || x > landMaxX || z < landMinZ || z > landMaxZ) return false;
    for (const pt of avoidPoints) {
      if (Math.hypot(x - pt[0], z - pt[1]) < clearanceRadius + extraClearance) {
        return false;
      }
    }
    return true;
  }

  const dummy = new THREE.Object3D();

  /* ---------- 3. Instanced Grass Tufts ---------- */
  const bladeGeo = new THREE.ConeGeometry(0.011, 0.032, 4);
  bladeGeo.translate(0, 0.016, 0);
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
    flatShading: true
  });
  const grassMesh = new THREE.InstancedMesh(bladeGeo, grassMat, grassCount);
  grassMesh.frustumCulled = false;
  const grassPalette = ['#4d9b47', '#63b352', '#3f873c'].map((hex) => new THREE.Color(hex));

  const grassItems = [];
  for (let i = 0; i < grassCount * 6 && grassItems.length < grassCount; i++) {
    const x = landMinX + rand() * Math.max(0.05, landMaxX - landMinX);
    const z = landMinZ + rand() * Math.max(0.05, landMaxZ - landMinZ);
    if (!isValidLandSpot(x, z, -0.05)) continue;

    const gy = sampleSurfaceY(x, z);
    if (gy === null) continue;

    grassMesh.setColorAt(grassItems.length, grassPalette[grassItems.length % grassPalette.length]);
    grassItems.push({
      x,
      y: gy,
      z,
      s: 0.7 + rand() * 0.6,
      rotY: rand() * Math.PI * 2,
      phase: rand() * Math.PI * 2
    });
  }
  grassMesh.count = grassItems.length;
  if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
  extrasGroup.add(grassMesh);
  disposables.push(bladeGeo, grassMat);

  /* ---------- 4. Instanced Pebbles ---------- */
  const pebbleGeo = new THREE.DodecahedronGeometry(0.012, 0);
  pebbleGeo.scale(1.25, 0.65, 1.0);
  const pebbleMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.9,
    flatShading: true
  });
  const pebbleMesh = new THREE.InstancedMesh(pebbleGeo, pebbleMat, pebbleCount);
  pebbleMesh.frustumCulled = false;

  let placedPebbles = 0;
  for (let i = 0; i < pebbleCount * 6 && placedPebbles < pebbleCount; i++) {
    const nearBank = i % 2 === 0 && isBottom;
    const x = landMinX + rand() * Math.max(0.05, landMaxX - landMinX);
    const z = nearBank
      ? Math.max(landMinZ, landMaxZ - rand() * 0.08)
      : landMinZ + rand() * Math.max(0.05, landMaxZ - landMinZ);
    if (!isValidLandSpot(x, z, -0.06)) continue;

    const gy = sampleSurfaceY(x, z);
    if (gy === null) continue;

    dummy.position.set(x, gy + 0.004, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.setScalar(0.65 + rand() * 0.75);
    dummy.updateMatrix();
    pebbleMesh.setMatrixAt(placedPebbles, dummy.matrix);
    placedPebbles++;
  }
  pebbleMesh.count = placedPebbles;
  pebbleMesh.instanceMatrix.needsUpdate = true;
  extrasGroup.add(pebbleMesh);
  disposables.push(pebbleGeo, pebbleMat);

  /* ---------- 5. Instanced Low-Poly Trees ---------- */
  const trunkGeo = new THREE.CylinderGeometry(0.01, 0.015, 0.06, 6);
  trunkGeo.translate(0, 0.03, 0);
  const crownGeo = new THREE.ConeGeometry(0.05, 0.11, 7);
  crownGeo.translate(0, 0.105, 0);

  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x6b4423,
    roughness: 0.95,
    flatShading: true
  });
  const crownMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    flatShading: true
  });

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
  trunkInst.frustumCulled = false;
  crownInst.frustumCulled = false;

  const crownPalette = ['#2f6f3e', '#3b8248', '#275c34'].map((hex) => new THREE.Color(hex));
  const treeItems = [];

  for (let i = 0; i < treeCount * 10 && treeItems.length < treeCount; i++) {
    const x = landMinX + 0.03 + rand() * Math.max(0.06, landMaxX - landMinX - 0.06);
    const z = landMinZ + 0.03 + rand() * Math.max(0.06, landMaxZ - landMinZ - 0.06);

    if (!isValidLandSpot(x, z, 0.03)) continue;
    if (treeItems.some((t) => Math.hypot(x - t.x, z - t.z) < 0.13)) continue;

    const gy = sampleSurfaceY(x, z);
    if (gy === null) continue;

    crownInst.setColorAt(treeItems.length, crownPalette[treeItems.length % crownPalette.length]);
    treeItems.push({
      x,
      y: gy,
      z,
      s: 0.75 + rand() * 0.4,
      rotY: rand() * Math.PI * 2,
      phase: rand() * Math.PI * 2
    });
  }

  trunkInst.count = treeItems.length;
  crownInst.count = treeItems.length;
  if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
  extrasGroup.add(trunkInst, crownInst);
  disposables.push(trunkGeo, crownGeo, trunkMat, crownMat);

  function update(elapsedTime = 0, delta = 0.016) {
    rippleTex.offset.x -= riverFlowSpeed * delta;

    const sAttr = sparkleGeo.getAttribute('position');
    for (let i = 0; i < sparkleCount; i++) {
      let sx = sAttr.getX(i) + riverFlowSpeed * 0.25 * delta;
      const sz = sAttr.getZ(i);
      if (sx > riverMaxX) {
        sx = riverMinX;
      }
      sAttr.setXYZ(i, sx, sparkleSurfaceY, sz);
    }
    sAttr.needsUpdate = true;

    for (let i = 0; i < grassItems.length; i++) {
      const g = grassItems[i];
      dummy.position.set(g.x, g.y, g.z);
      dummy.rotation.set(0, g.rotY, Math.sin(elapsedTime * 2.4 + g.phase) * 0.08);
      dummy.scale.setScalar(g.s);
      dummy.updateMatrix();
      grassMesh.setMatrixAt(i, dummy.matrix);
    }
    if (grassItems.length > 0) grassMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < treeItems.length; i++) {
      const tr = treeItems[i];
      dummy.position.set(tr.x, tr.y, tr.z);
      dummy.rotation.set(0, tr.rotY, Math.sin(elapsedTime * 1.1 + tr.phase) * 0.025);
      dummy.scale.setScalar(tr.s);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      crownInst.setMatrixAt(i, dummy.matrix);
    }
    if (treeItems.length > 0) {
      trunkInst.instanceMatrix.needsUpdate = true;
      crownInst.instanceMatrix.needsUpdate = true;
    }
  }

  function dispose() {
    disposables.forEach((d) => d && d.dispose && d.dispose());
    targetHolder.remove(extrasGroup);
  }

  return { update, dispose };
}

function loadSoundFile(url, { volume = 0.85, loop = false, preload = 'auto' } = {}) {
  if (!url) return null;
  const audio = new Audio(encodeURI(url));
  audio.volume = volume;
  audio.loop = loop;
  audio.preload = preload;
  audio.addEventListener('error', () => {
    console.warn('Could not load audio file:', audio.src);
  });
  return audio;
}

function normalizeName(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

const DEFAULT_HINT_TEXT = {
  murut: 'Ketuk anjing untuk melihat aksi berenang & ketawa!',
  bm: 'Ketuk anjing untuk melihat aksi berenang & ketawa!',
  eng: 'Tap the dog to trigger swimming & laughter!'
};

export function setupScene4(options = {}) {
  const {
    modelPath = './assets/models/scene4.glb',
    villagerPos = [0.22, 0.45, 0.15],
    dogPos = [-0.15, 0.18, 0.12],
    dogKeywords = ['dog', 'anjing', 'pup', 'hound', 'canine'],
    magunKeywords = ['magun'],
    woodKeywords = ['wood', 'stick', 'log', 'branch'],
    idleKeywords = ['idle', 'dle', 'stand', 'wait', 'watch'],
    laughKeywords = ['laugh', 'laughing', 'chuckle', 'giggle', 'happy'],
    swimKeywords = ['swim', 'swimming', 'paddle', 'water'],
    dogSwimTimeScale = 1.0,
    stripSwimRootPosition = false,
    fireScale = 1.0,
    fireAlwaysOn = true,
    splashAudioPath = './assets/audio/splash.mp3',
    splashVolume = 0.85,
    dogAudioPath = './assets/audio/dog.mp3',
    dogVolume = 0.8,
    laughAudioPath = './assets/audio/boy_laugh.mp3',
    laughVolume = 0.85,
    laughDelayMs = 250,
    dioramaExtrasOptions = {},
    actionDuration = 3.8,
    initialLang = 'murut',
    showHint = true,
    hintColor = 0xffc857,
    showHintMessage = true,
    hintText = {},
    onAudioStateChange = null,
    onScene4Triggered = null
  } = options;

  let disposed = false;

  const group = new THREE.Group();
  const sceneHolder = new THREE.Group();
  group.add(sceneHolder);

  let dioramaExtras = null;

  let mixer = null;
  let magunMixer = null;
  let dogMixer = null;
  const villagerIdleActions = [];
  const villagerLaughActions = [];
  const dogIdleActions = [];
  const dogSwimActions = [];
  const magunIdleActions = [];

  const villagerTapTargets = [];
  const dogTapTargets = [];
  const magunTapTargets = [];
  const woodMeshes = [];

  const villagerRoots = [];
  const dogRoots = [];
  let magunRoot = null;

  let isActionActive = false;
  let actionTimer = 0;
  let laughDelayTimer = null;

  /* ---------- Hint pill & 3D ring hint ---------- */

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
    hintEl.className = 'scene4-hint-badge';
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

  function renderHint(activeLang) {
    const el = ensureHintEl();
    if (!el || disposed) return;
    const shouldShow = !hintDismissed;
    if (shouldShow !== hintShown || activeLang !== hintLang) {
      hintShown = shouldShow;
      hintLang = activeLang;
      el.textContent = hintMessages[activeLang] || hintMessages.bm || hintMessages.eng || '';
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

  const hintRingTex = createHintRingTexture();
  const hintRingColor = new THREE.Color(hintColor);

  const hintRingMat = new THREE.SpriteMaterial({
    map: hintRingTex,
    color: hintRingColor,
    transparent: true,
    depthTest: false,
    depthWrite: false
  });
  const hintRingSprite = new THREE.Sprite(hintRingMat);
  hintRingSprite.renderOrder = 10;
  hintRingSprite.visible = !!showHint;
  hintRingSprite.position.set(dogPos[0], dogPos[1] + 0.16, dogPos[2]);
  sceneHolder.add(hintRingSprite);

  const hintRippleMat = new THREE.SpriteMaterial({
    map: hintRingTex,
    color: hintRingColor,
    transparent: true,
    depthTest: false,
    depthWrite: false
  });
  const hintRippleSprite = new THREE.Sprite(hintRippleMat);
  hintRippleSprite.renderOrder = 11;
  hintRippleSprite.visible = false;
  hintRippleSprite.position.set(dogPos[0], dogPos[1] + 0.16, dogPos[2]);
  sceneHolder.add(hintRippleSprite);

  let circleHintVisible = !!showHint;
  let hintRippleTimer = -1;
  const hintRingAnchor = new THREE.Vector3(dogPos[0], dogPos[1] + 0.16, dogPos[2]);

  function triggerHintRipple() {
    circleHintVisible = false;
    hintRingSprite.visible = false;
    hintRippleTimer = 0;
    hintRippleSprite.position.copy(hintRingAnchor);
    hintRippleSprite.visible = true;
  }

  function dismissHints(activeLang) {
    hintDismissed = true;
    renderHint(activeLang);
    triggerHintRipple();
  }

  // Callout sprites
  const laughSprite = createShoutSprite('HAHAHA!', '#1e3a8a', '#fde047', '#ffffff');
  laughSprite.position.set(...villagerPos);
  sceneHolder.add(laughSprite);

  const dogSprite = createShoutSprite('SPLASH!', '#0369a1', '#bae6fd', '#ffffff');
  dogSprite.scale.set(0.3, 0.11, 1);
  dogSprite.position.set(dogPos[0], dogPos[1] + 0.18, dogPos[2]);
  sceneHolder.add(dogSprite);

  // Expanding water ripple rings around the dog when swimming
  const rippleTex = createSplashRingTexture();
  const ripples = [];
  for (let i = 0; i < 3; i++) {
    const mat = new THREE.MeshBasicMaterial({
      map: rippleTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.28), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(dogPos[0], dogPos[1] + 0.01, dogPos[2]);
    mesh.visible = false;
    sceneHolder.add(mesh);
    ripples.push({ mesh, mat, phase: i / 3 });
  }

  // Fire effect anchored to the `wood` stick on the dog
  const fireGroup = new THREE.Group();
  sceneHolder.add(fireGroup);

  const flameTex = createFlameTexture();
  const flamePalette = [0xffedd5, 0xfb923c, 0xf97316, 0xfacc15];
  const flames = [];

  for (let i = 0; i < 7; i++) {
    const mat = new THREE.SpriteMaterial({
      map: flameTex,
      color: flamePalette[i % flamePalette.length],
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const sprite = new THREE.Sprite(mat);
    fireGroup.add(sprite);

    const spread = ((i / 6) - 0.5) * 0.09;
    flames.push({
      sprite,
      mat,
      offsetX: spread,
      offsetZ: i % 2 === 0 ? 0.018 : -0.018,
      baseSize: (0.075 + (i % 3) * 0.022) * fireScale,
      speed: 7.5 + (i % 4) * 1.8,
      phase: i * 1.15
    });
  }

  // Rising ember sparks above the wood stick
  const emberCount = 18;
  const emberPositions = new Float32Array(emberCount * 3);
  const emberPhases = new Float32Array(emberCount);
  const emberSpeeds = new Float32Array(emberCount);
  for (let i = 0; i < emberCount; i++) {
    emberPhases[i] = Math.random();
    emberSpeeds[i] = 0.75 + Math.random() * 0.65;
  }
  const emberGeo = new THREE.BufferGeometry();
  const emberPosAttr = new THREE.BufferAttribute(emberPositions, 3);
  emberGeo.setAttribute('position', emberPosAttr);
  const emberMat = new THREE.PointsMaterial({
    color: 0xffb703,
    size: 0.022 * fireScale,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const emberPoints = new THREE.Points(emberGeo, emberMat);
  emberPoints.frustumCulled = false;
  fireGroup.add(emberPoints);

  const fireLight = new THREE.PointLight(0xff7b1c, 1.1, 1.4);
  fireLight.position.set(dogPos[0], dogPos[1] + 0.14, dogPos[2]);
  fireGroup.add(fireLight);

  const woodCenterLocal = new THREE.Vector3(dogPos[0], dogPos[1] + 0.1, dogPos[2]);
  const woodBox = new THREE.Box3();
  const tmpMin = new THREE.Vector3();
  const tmpMax = new THREE.Vector3();

  // SFX Setup
  const splashAudio = loadSoundFile(splashAudioPath, { volume: splashVolume });
  const dogAudio = loadSoundFile(dogAudioPath, { volume: dogVolume });
  const laughAudio = loadSoundFile(laughAudioPath, { volume: laughVolume });

  function clearLaughTimer() {
    if (laughDelayTimer !== null) {
      clearTimeout(laughDelayTimer);
      laughDelayTimer = null;
    }
  }

  function playSfxSequence() {
    clearLaughTimer();

    if (splashAudio) {
      splashAudio.currentTime = 0;
      splashAudio.play().catch((err) => {
        console.warn('Splash audio blocked until user interaction:', err);
      });
    }

    if (dogAudio) {
      dogAudio.currentTime = 0;
      dogAudio.play().catch((err) => {
        console.warn('Dog audio blocked until user interaction:', err);
      });
    }

    if (laughAudio) {
      const triggerLaughSound = () => {
        if (disposed || !isActionActive) return;
        laughAudio.currentTime = 0;
        laughAudio.play().catch((err) => {
          console.warn('Laugh audio blocked until user interaction:', err);
        });
      };

      if (laughDelayMs > 0) {
        laughDelayTimer = setTimeout(triggerLaughSound, laughDelayMs);
      } else {
        triggerLaughSound();
      }
    }
  }

  function stopSfx() {
    clearLaughTimer();
    [splashAudio, dogAudio, laughAudio].forEach((sfx) => {
      if (!sfx) return;
      sfx.pause();
      sfx.currentTime = 0;
    });
  }

  function hasNameKeyword(obj, keywords) {
    const normKeywords = keywords.map(normalizeName).filter(Boolean);
    let curr = obj;
    while (curr) {
      const normName = normalizeName(curr.name);
      if (normKeywords.some((kw) => normName.includes(kw))) return true;
      curr = curr.parent;
    }
    return false;
  }

  function isWoodObject(obj) {
    return hasNameKeyword(obj, woodKeywords);
  }

  function getCharacterRoot(skinnedMesh, sceneRoot) {
    let curr = skinnedMesh;
    while (curr.parent && curr.parent !== sceneRoot) {
      curr = curr.parent;
    }
    return curr;
  }

  function classifyRole(obj, charRoot) {
    if (hasNameKeyword(obj, dogKeywords) || hasNameKeyword(charRoot, dogKeywords)) return 'dog';
    if (hasNameKeyword(obj, magunKeywords) || hasNameKeyword(charRoot, magunKeywords)) return 'magun';
    return 'villager';
  }

  function keepMagunIdleLocked() {
    magunIdleActions.forEach((act) => {
      act.enabled = true;
      act.paused = false;
      act.setEffectiveWeight(1.0);
      act.setEffectiveTimeScale(1.0);
      if (!act.isRunning()) {
        act.reset().play();
      }
    });
  }

  function transitionActions(fromActions, toActions, fadeDuration = 0.18) {
    toActions.forEach((toAct) => {
      toAct.enabled = true;
      toAct.paused = false;
      toAct.setEffectiveWeight(1.0);
      if (!toAct.isRunning()) {
        toAct.reset().fadeIn(fadeDuration).play();
      }
    });

    fromActions.forEach((fromAct) => {
      if (toActions.includes(fromAct) || magunIdleActions.includes(fromAct)) return;
      if (fromAct.isRunning()) {
        fromAct.fadeOut(fadeDuration);
      }
    });

    keepMagunIdleLocked();
  }

  function applyRoleAnimations(active) {
    if (active) {
      if (villagerLaughActions.length > 0) {
        transitionActions(villagerIdleActions, villagerLaughActions, 0.15);
      }
      if (dogSwimActions.length > 0) {
        transitionActions(dogIdleActions, dogSwimActions, 0.15);
      }
    } else {
      if (villagerIdleActions.length > 0) {
        transitionActions(villagerLaughActions, villagerIdleActions, 0.22);
      }
      if (dogIdleActions.length > 0) {
        transitionActions(dogSwimActions, dogIdleActions, 0.22);
      }
    }
    keepMagunIdleLocked();
  }

  function matchesKeywords(clipName, keywords) {
    const normClip = normalizeName(clipName);
    return keywords.map(normalizeName).filter(Boolean).some((kw) => normClip.includes(kw));
  }

  function prepareSwimClip(clip) {
    if (!stripSwimRootPosition) return clip;
    const cloned = clip.clone();
    cloned.tracks = cloned.tracks.filter((t) => !t.name.endsWith('.position'));
    return cloned;
  }

  function setupAnimations(animRoot, clips) {
    villagerIdleActions.length = 0;
    villagerLaughActions.length = 0;
    dogIdleActions.length = 0;
    dogSwimActions.length = 0;
    magunIdleActions.length = 0;
    magunMixer = null;
    dogMixer = null;

    if (!clips || clips.length === 0) {
      mixer = null;
      return;
    }

    mixer = new THREE.AnimationMixer(animRoot);

    const foundIdle = clips.filter((c) => matchesKeywords(c.name, idleKeywords));
    const foundLaugh = clips.filter((c) => matchesKeywords(c.name, laughKeywords));
    const foundSwim = clips.filter((c) => matchesKeywords(c.name, swimKeywords));

    console.log('[Scene4] All clips:', clips.map((c) => c.name));
    console.log('[Scene4] Matched idle:', foundIdle.map((c) => c.name));
    console.log('[Scene4] Matched laugh:', foundLaugh.map((c) => c.name));
    console.log('[Scene4] Matched swim:', foundSwim.map((c) => c.name));

    const fallbackIdle = foundIdle.length > 0 ? foundIdle : [clips[0]];

    fallbackIdle.forEach((clip) => {
      const act = mixer.clipAction(clip);
      act.setLoop(THREE.LoopRepeat, Infinity);
      villagerIdleActions.push(act);
    });
    foundLaugh.forEach((clip) => {
      const act = mixer.clipAction(clip);
      act.setLoop(THREE.LoopRepeat, Infinity);
      villagerLaughActions.push(act);
    });

    const primaryDogRoot = dogRoots[0] || null;
    const targetDogMixer = primaryDogRoot ? new THREE.AnimationMixer(primaryDogRoot) : mixer;
    if (primaryDogRoot) dogMixer = targetDogMixer;

    const dogScopedIdle = foundIdle.filter((c) => hasNameKeyword({ name: c.name }, dogKeywords));
    const dogIdleSource = dogScopedIdle.length > 0 ? dogScopedIdle : fallbackIdle;

    dogIdleSource.forEach((clip) => {
      const act = targetDogMixer.clipAction(clip);
      act.setLoop(THREE.LoopRepeat, Infinity);
      act.setEffectiveTimeScale(1.0);
      dogIdleActions.push(act);
    });

    const dogSpecificSwim = foundSwim.filter((c) => hasNameKeyword({ name: c.name }, dogKeywords));
    const swimSource = dogSpecificSwim.length > 0 ? dogSpecificSwim : foundSwim;

    swimSource.forEach((clip) => {
      const act = targetDogMixer.clipAction(prepareSwimClip(clip));
      act.setLoop(THREE.LoopRepeat, Infinity);
      act.setEffectiveTimeScale(dogSwimTimeScale);
      dogSwimActions.push(act);
    });

    const targetMagunMixer = magunRoot ? new THREE.AnimationMixer(magunRoot) : mixer;
    if (magunRoot) magunMixer = targetMagunMixer;

    fallbackIdle.forEach((clip) => {
      const act = targetMagunMixer.clipAction(clip);
      act.enabled = true;
      act.paused = false;
      act.setEffectiveWeight(1.0);
      act.setLoop(THREE.LoopRepeat, Infinity);
      act.reset().play();
      magunIdleActions.push(act);
    });
  }

  function updateWoodAnchor() {
    sceneHolder.updateMatrixWorld(true);

    if (woodMeshes.length > 0) {
      woodBox.makeEmpty();
      woodMeshes.forEach((m) => {
        if (m.visible) woodBox.expandByObject(m);
      });

      if (!woodBox.isEmpty()) {
        tmpMin.copy(woodBox.min);
        tmpMax.copy(woodBox.max);
        sceneHolder.worldToLocal(tmpMin);
        sceneHolder.worldToLocal(tmpMax);
        woodCenterLocal.set(
          (tmpMin.x + tmpMax.x) * 0.5,
          Math.max(tmpMin.y, tmpMax.y) + 0.015,
          (tmpMin.z + tmpMax.z) * 0.5
        );
        return;
      }
    }

    if (dogRoots.length > 0) {
      const box = new THREE.Box3().setFromObject(dogRoots[0]);
      if (!box.isEmpty()) {
        const center = sceneHolder.worldToLocal(box.getCenter(new THREE.Vector3()));
        const top = sceneHolder.worldToLocal(box.max.clone());
        woodCenterLocal.set(center.x, top.y + 0.01, center.z);
      }
    }
  }

  function updateAnchorsFromModels() {
    sceneHolder.updateMatrixWorld(true);

    if (villagerRoots.length > 0) {
      const box = new THREE.Box3().setFromObject(villagerRoots[0]);
      if (!box.isEmpty()) {
        const center = sceneHolder.worldToLocal(box.getCenter(new THREE.Vector3()));
        const top = sceneHolder.worldToLocal(box.max.clone());
        laughSprite.position.set(center.x, top.y + 0.14, center.z);
      }
    }

    if (dogRoots.length > 0) {
      const box = new THREE.Box3().setFromObject(dogRoots[0]);
      if (!box.isEmpty()) {
        const center = sceneHolder.worldToLocal(box.getCenter(new THREE.Vector3()));
        const min = sceneHolder.worldToLocal(box.min.clone());
        const max = sceneHolder.worldToLocal(box.max.clone());
        dogSprite.position.set(center.x, max.y + 0.14, center.z);
        ripples.forEach((r) => {
          r.mesh.position.set(center.x, min.y + 0.015, center.z);
        });
        hintRingAnchor.set(center.x, max.y + 0.08, center.z);
        hintRingSprite.position.copy(hintRingAnchor);
      }
    }

    updateWoodAnchor();
  }

  function collectCharacters(root) {
    villagerTapTargets.length = 0;
    dogTapTargets.length = 0;
    magunTapTargets.length = 0;
    woodMeshes.length = 0;
    villagerRoots.length = 0;
    dogRoots.length = 0;
    magunRoot = null;

    const seenRoots = new Set();

    root.traverse((obj) => {
      if (!obj.isMesh && !obj.isSkinnedMesh) return;

      const charRoot = getCharacterRoot(obj, root);
      const role = classifyRole(obj, charRoot);

      if (isWoodObject(obj)) {
        woodMeshes.push(obj);
        dogTapTargets.push(obj);
      } else if (role === 'dog') {
        dogTapTargets.push(obj);
      } else if (role === 'magun') {
        magunTapTargets.push(obj);
      } else {
        villagerTapTargets.push(obj);
      }

      if (charRoot && !seenRoots.has(charRoot.uuid)) {
        seenRoots.add(charRoot.uuid);
        if (role === 'dog') dogRoots.push(charRoot);
        else if (role === 'magun') magunRoot = charRoot;
        else if (role === 'villager') villagerRoots.push(charRoot);
      }
    });
  }

  function collectAvoidPoints() {
    const pts = [];
    const allRoots = [...dogRoots, ...villagerRoots, ...(magunRoot ? [magunRoot] : [])];
    allRoots.forEach((r) => {
      const p = sceneHolder.worldToLocal(r.getWorldPosition(new THREE.Vector3()));
      pts.push([p.x, p.z]);
    });
    if (woodMeshes.length > 0 && !woodBox.isEmpty()) {
      const wc = sceneHolder.worldToLocal(woodBox.getCenter(new THREE.Vector3()));
      pts.push([wc.x, wc.z]);
    }
    return pts;
  }

  const audioFiles = {
    murut: encodeURI('./assets/audio/murut/AR page 4 murut.mpeg'),
    bm: encodeURI('./assets/audio/malay/AR page 4 malay.mp3'),
    eng: encodeURI('./assets/audio/eng/AR page 4 eng.mp3')
  };

  let currentLang = audioFiles[initialLang] ? initialLang : 'murut';
  const narrationAudio = new Audio(audioFiles[currentLang]);
  narrationAudio.preload = 'auto';
  renderHint(currentLang);

  function triggerScene4Action(forceState = null) {
    if (disposed) return;
    const nextState = typeof forceState === 'boolean' ? forceState : !isActionActive;

    dismissHints(currentLang);
    isActionActive = nextState;
    actionTimer = 0;

    laughSprite.visible = isActionActive;
    dogSprite.visible = isActionActive;
    ripples.forEach((r) => {
      r.mesh.visible = isActionActive;
      if (!isActionActive) r.mat.opacity = 0;
    });

    applyRoleAnimations(isActionActive);

    if (isActionActive) {
      playSfxSequence();
    } else {
      stopSfx();
    }

    if (typeof onScene4Triggered === 'function') {
      onScene4Triggered(isActionActive);
    }
  }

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

      sceneHolder.add(gltf.scene);
      sceneHolder.updateMatrixWorld(true);

      collectCharacters(gltf.scene);
      setupAnimations(gltf.scene, gltf.animations || []);
      updateAnchorsFromModels();

      if (dioramaExtras) {
        dioramaExtras.dispose();
        dioramaExtras = null;
      }
      dioramaExtras = attachScene4DioramaExtras(sceneHolder, gltf.scene, {
        seed: 4,
        riverEdge: 'bottom',
        avoidPoints: collectAvoidPoints(),
        ...dioramaExtrasOptions
      });

      isActionActive = false;
      applyRoleAnimations(false);

      console.log(`${modelPath} loaded successfully!`);
    },
    undefined,
    (error) => {
      console.error(`Error loading ${modelPath}:`, error);
    }
  );

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  function handleTap(clientX, clientY, camera, domElement) {
    if (!camera || !domElement) return 'none';

    const rect = domElement.getBoundingClientRect();
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNdc, camera);

    if (dogTapTargets.length > 0 && raycaster.intersectObjects(dogTapTargets, true).length > 0) {
      triggerScene4Action(true);
      return 'dog';
    }

    if (villagerTapTargets.length > 0 && raycaster.intersectObjects(villagerTapTargets, true).length > 0) {
      triggerScene4Action(true);
      return 'villager';
    }

    if (magunTapTargets.length > 0 && raycaster.intersectObjects(magunTapTargets, true).length > 0) {
      triggerScene4Action(true);
      return 'magun';
    }

    return 'none';
  }

  function notifyAudioState(state) {
    if (typeof onAudioStateChange === 'function') {
      onAudioStateChange({ lang: currentLang, state });
    }
  }

  narrationAudio.addEventListener('play', () => notifyAudioState('playing'));
  narrationAudio.addEventListener('pause', () => notifyAudioState('paused'));
  narrationAudio.addEventListener('ended', () => notifyAudioState('ended'));
  narrationAudio.addEventListener('error', () => {
    if (disposed) return;
    console.warn('Could not load narration audio:', narrationAudio.src);
    notifyAudioState('error');
  });

  function setLanguage(lang, autoPlay = true) {
    if (!audioFiles[lang]) return;
    const wasPlaying = !narrationAudio.paused;
    currentLang = lang;
    renderHint(currentLang);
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

  function stopAllAudio() {
    stopNarration();
    stopSfx();
  }

  let prevElapsed = 0;
  function update(elapsedTime) {
    if (disposed) return;
    const delta = Math.min(Math.max(0, elapsedTime - prevElapsed), 0.05);
    prevElapsed = elapsedTime;

    renderHint(currentLang);

    if (mixer) {
      mixer.update(delta);
    }
    if (dogMixer) {
      dogMixer.update(delta);
    }
    if (magunMixer) {
      keepMagunIdleLocked();
      magunMixer.update(delta);
    }

    if (dioramaExtras) {
      dioramaExtras.update(elapsedTime, delta);
    }

    hintRingSprite.visible = circleHintVisible && !isActionActive;
    if (hintRingSprite.visible) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedTime * 3);
      const s = 0.14 * (0.85 + 0.25 * pulse);
      hintRingSprite.scale.set(s, s, 1);
      hintRingSprite.position.copy(hintRingAnchor);
      hintRingMat.opacity = 0.55 + 0.4 * pulse;
    }

    if (hintRippleTimer >= 0) {
      hintRippleTimer += delta;
      const p = Math.min(1, hintRippleTimer / 0.6);
      const s = 0.14 * (0.8 + 1.8 * p);
      hintRippleSprite.scale.set(s, s, 1);
      hintRippleSprite.position.copy(hintRingAnchor);
      hintRippleMat.opacity = (1 - p) * 0.85;
      if (p >= 1) {
        hintRippleTimer = -1;
        hintRippleSprite.visible = false;
      }
    }

    if (isActionActive) {
      actionTimer += delta;

      laughSprite.scale.set(
        0.36 + Math.sin(elapsedTime * 10) * 0.015,
        0.13 + Math.sin(elapsedTime * 10) * 0.006,
        1
      );

      ripples.forEach((r) => {
        const t = (elapsedTime * 0.9 + r.phase) % 1;
        const s = 0.55 + t * 1.45;
        r.mesh.scale.set(s, s, 1);
        r.mat.opacity = (1 - t) * 0.72;
      });

      if (actionTimer >= actionDuration) {
        triggerScene4Action(false);
      }
    }

    const showFire = fireAlwaysOn || isActionActive;
    fireGroup.visible = showFire;

    if (showFire) {
      updateWoodAnchor();
      const intensityBoost = isActionActive ? 1.35 : 1.0;

      fireLight.position.set(woodCenterLocal.x, woodCenterLocal.y + 0.06, woodCenterLocal.z);
      fireLight.intensity = (0.95 + Math.sin(elapsedTime * 14) * 0.25) * intensityBoost;

      flames.forEach((f) => {
        const flicker = Math.sin(elapsedTime * f.speed + f.phase);
        const rise = ((elapsedTime * 0.25 + f.phase * 0.15) % 1) * 0.045 * fireScale;
        f.sprite.position.set(
          woodCenterLocal.x + f.offsetX + Math.cos(elapsedTime * 9 + f.phase) * 0.008 * fireScale,
          woodCenterLocal.y + rise + Math.abs(flicker) * 0.012 * fireScale,
          woodCenterLocal.z + f.offsetZ
        );
        const w = f.baseSize * (0.85 + flicker * 0.22) * intensityBoost;
        const h =
          f.baseSize * 1.25 * (0.88 + Math.cos(elapsedTime * (f.speed * 1.1) + f.phase) * 0.25) * intensityBoost;
        f.sprite.scale.set(w, h, 1);
        f.mat.opacity = Math.min(1, (0.72 + flicker * 0.18) * (isActionActive ? 1.0 : 0.85));
      });

      for (let i = 0; i < emberCount; i++) {
        const p = (elapsedTime * emberSpeeds[i] * 0.7 + emberPhases[i]) % 1;
        emberPositions[i * 3] =
          woodCenterLocal.x + ((i % 5) - 2) * 0.016 * fireScale + Math.sin(elapsedTime * 6 + i) * 0.015 * p;
        emberPositions[i * 3 + 1] = woodCenterLocal.y + p * 0.16 * fireScale;
        emberPositions[i * 3 + 2] =
          woodCenterLocal.z + Math.cos(elapsedTime * 5 + i * 1.7) * 0.015 * p;
      }
      emberPosAttr.needsUpdate = true;
      emberMat.opacity = (1 - ((elapsedTime * 0.6) % 1) * 0.3) * (isActionActive ? 0.95 : 0.75);
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopAllAudio();

    if (dioramaExtras) {
      dioramaExtras.dispose();
      dioramaExtras = null;
    }

    if (hintEl && hintEl.parentNode) {
      hintEl.parentNode.removeChild(hintEl);
      hintEl = null;
    }
    hintShown = false;

    sceneHolder.remove(hintRingSprite);
    sceneHolder.remove(hintRippleSprite);
    hintRingTex.dispose();
    hintRingMat.dispose();
    hintRippleMat.dispose();

    if (dogMixer) {
      dogMixer.stopAllAction();
      if (dogRoots[0]) dogMixer.uncacheRoot(dogRoots[0]);
    }
    if (magunMixer) {
      magunMixer.stopAllAction();
      if (magunRoot) magunMixer.uncacheRoot(magunRoot);
    }

    rippleTex.dispose();
    flameTex.dispose();
    emberGeo.dispose();
    emberMat.dispose();
    [laughSprite, dogSprite].forEach((sp) => {
      if (sp.material.map) sp.material.map.dispose();
      sp.material.dispose();
    });

    group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m && m.dispose && m.dispose());
      }
    });
  }

  return {
    group,
    update,
    triggerScene4Action,
    handleTap,
    stopAllAudio,
    dispose,
    audioController: {
      setLanguage,
      playNarration,
      pauseNarration,
      stopNarration,
      getLanguage: () => currentLang
    }
  };
}
