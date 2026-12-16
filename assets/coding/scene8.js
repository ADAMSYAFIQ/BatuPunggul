import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// White ring used for the "tap here" hint and the tap ripple (same as Scenes 1 to 3)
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

function loadSoundFile(url, { volume = 0.25, loop = false, preload = 'auto', onError = null } = {}) {
  if (!url) return null;
  const audio = new Audio(encodeURI(url));
  audio.volume = volume;
  audio.loop = loop;
  audio.preload = preload;
  audio.addEventListener('error', () => {
    if (typeof onError === 'function') {
      onError(audio);
    } else {
      console.warn('Could not load audio file:', audio.src);
    }
  });
  return audio;
}

// Text of the "tap here" message. Murut is left for you to add (until then BM is shown):
// setupScene8({ hintText: { murut: '...' } })
const DEFAULT_HINT_TEXT = {
  eng: 'Click to summon lightning!',
  bm: 'Klik untuk memanggil petir!'
};

// Low-poly storm cloud (same style as the clouds in Scene 1)
function createStormCloud(scaleFactor = 1, color = 0x4c3a73) {
  const cluster = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.95,
    flatShading: true,
    emissive: 0xc084fc,
    emissiveIntensity: 0
  });

  const puffs = [
    { scale: [1.3, 0.65, 1.0], pos: [0, 0, 0], radius: 0.16 },
    { scale: [1.0, 0.55, 0.9], pos: [-0.14, -0.02, 0.03], radius: 0.12 },
    { scale: [1.1, 0.5, 0.95], pos: [0.15, -0.02, -0.02], radius: 0.13 }
  ];

  puffs.forEach(({ scale, pos, radius }) => {
    const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(radius, 1), mat);
    puff.scale.set(...scale);
    puff.position.set(...pos);
    cluster.add(puff);
  });

  cluster.scale.setScalar(scaleFactor);
  cluster.userData.material = mat;
  return cluster;
}

// Little low-poly trees: three InstancedMeshes in total (trunk + 2 cones),
// so all the trees cost only three draw calls.
function createTreeSet(positions, baseY, scale) {
  const trunkGeo = new THREE.CylinderGeometry(0.011, 0.016, 0.07, 6);
  trunkGeo.translate(0, 0.035, 0);
  const lowGeo = new THREE.ConeGeometry(0.06, 0.11, 7);
  lowGeo.translate(0, 0.115, 0);
  const topGeo = new THREE.ConeGeometry(0.044, 0.09, 7);
  topGeo.translate(0, 0.17, 0);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3f27, roughness: 1, flatShading: true });
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.95,
    flatShading: true,
    emissive: 0xa78bfa,
    emissiveIntensity: 0
  });

  const count = positions.length;
  const trunk = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  const low = new THREE.InstancedMesh(lowGeo, leafMat, count);
  const top = new THREE.InstancedMesh(topGeo, leafMat, count);
  [trunk, low, top].forEach((m) => { m.frustumCulled = false; });

  const palette = ['#2f5d3a', '#376b43', '#2b5233', '#3d6b4b'].map((c) => new THREE.Color(c));
  const data = positions.map(([x, z, s = 1], i) => {
    const c = palette[i % palette.length];
    low.setColorAt(i, c);
    top.setColorAt(i, c.clone().offsetHSL(0, 0, 0.04));
    return { x, z, y: baseY, s, rotY: i * 1.7, phase: i * 0.9, speed: 0.8 + (i % 3) * 0.25 };
  });

  const dummy = new THREE.Object3D();
  function apply(t, wind = 1) {
    data.forEach((tr, i) => {
      dummy.position.set(tr.x, tr.y, tr.z);
      dummy.rotation.set(
        Math.cos(t * tr.speed * 0.7 + tr.phase) * 0.02 * wind,
        tr.rotY,
        Math.sin(t * tr.speed + tr.phase) * 0.035 * wind
      );
      dummy.scale.setScalar(tr.s * scale);
      dummy.updateMatrix();
      trunk.setMatrixAt(i, dummy.matrix);
      low.setMatrixAt(i, dummy.matrix);
      top.setMatrixAt(i, dummy.matrix);
    });
    trunk.instanceMatrix.needsUpdate = true;
    low.instanceMatrix.needsUpdate = true;
    top.instanceMatrix.needsUpdate = true;
  }

  const group = new THREE.Group();
  group.add(trunk, low, top);
  apply(0);
  return { group, data, apply, leafMat };
}

export function setupScene8(options = {}) {
  const {
    modelPath = './assets/models/scene8.glb',
    initialLang = 'murut',
    thunderAudioPath = './assets/audio/thunder.mp3',
    thunderVolume = 0.8,
    riverAudioPath = './assets/audio/river_cursed.mp3',
    riverVolume = 0.28,
    duckFactor = 0.4,
    rainCount = 600,
    treeCount = 16,
    treePositions = null,
    treeEdgeMargin = 0.06,
    treeClearance = 0.14,
    treeSeed = 7,
    treeBaseY = 0.3,
    treeScale = 1,
    isRiverColor = null,
    flashIntensity = 1,
    showHint = true,
    hintColor = 0xe9d5ff,
    hintSize = 0.6,
    hintReappearAfter = 0,
    showHintMessage = true,
    hintText = {},
    onAudioStateChange = null,
    onLightningFlash = null
  } = options;

  let disposed = false;

  const group = new THREE.Group();
  const world = new THREE.Group();
  group.add(world);

  const area = { minX: -0.75, maxX: 0.75, minZ: -0.75, maxZ: 0.75, minY: 0.05, maxY: 1.9, size: 1.5 };
  const emissiveMats = [];

  /* ---------- 1. Load the Scene 8 environment ---------- */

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
      world.add(gltf.scene);
      fitToModel(gltf.scene);
      buildTrees(analyseModel(gltf.scene));

      const seen = new Set();
      gltf.scene.traverse((o) => {
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        mats.forEach((m) => {
          if (m.emissiveMap && !seen.has(m)) {
            seen.add(m);
            emissiveMats.push({ mat: m, intensity: m.emissiveIntensity, color: m.emissive.clone() });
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

  /* ---------- 2. Lights for lit (non-emissive) materials ---------- */

  const flashLight = new THREE.DirectionalLight(0xc084fc, 0);
  flashLight.position.set(1.5, 4.5, 1.5);
  world.add(flashLight);

  const flashPointLight = new THREE.PointLight(0xa855f7, 0, 8);
  flashPointLight.position.set(0, 1.8, 0);
  world.add(flashPointLight);

  /* ---------- 3. Rain streaks ---------- */

  const heads = new Float32Array(rainCount * 3);
  const speeds = new Float32Array(rainCount);
  const rainPositions = new Float32Array(rainCount * 6);

  function spawnDrop(i, randomHeight) {
    heads[i * 3] = area.minX + Math.random() * (area.maxX - area.minX);
    heads[i * 3 + 1] = randomHeight
      ? area.minY + Math.random() * (area.maxY - area.minY)
      : area.maxY;
    heads[i * 3 + 2] = area.minZ + Math.random() * (area.maxZ - area.minZ);
  }

  function resetRain() {
    for (let i = 0; i < rainCount; i++) {
      spawnDrop(i, true);
      speeds[i] = 0.85 + Math.random() * 0.3;
    }
  }
  resetRain();

  const rainGeo = new THREE.BufferGeometry();
  const rainAttr = new THREE.BufferAttribute(rainPositions, 3);
  rainGeo.setAttribute('position', rainAttr);

  const rainMat = new THREE.LineBasicMaterial({
    color: 0xe9d5ff,
    transparent: true,
    opacity: 0.55
  });

  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  world.add(rain);

  /* ---------- 4. Dark storm clouds ---------- */

  const clouds = [
    { mesh: createStormCloud(1.2, 0x4c3a73), fx: 0.25, fz: 0.3, phase: 0 },
    { mesh: createStormCloud(0.95, 0x3f2f62), fx: 0.65, fz: 0.65, phase: 1.7 },
    { mesh: createStormCloud(1.05, 0x55427d), fx: 0.45, fz: 0.5, phase: 3.1 }
  ];
  clouds.forEach((c) => {
    c.material = c.mesh.userData.material;
    world.add(c.mesh);
  });

  function placeClouds() {
    clouds.forEach((c) => {
      c.baseX = area.minX + (area.maxX - area.minX) * c.fx;
      c.baseZ = area.minZ + (area.maxZ - area.minZ) * c.fz;
      c.baseY = area.maxY + 0.05;
      c.mesh.position.set(c.baseX, c.baseY, c.baseZ);
    });
  }

  function fitToModel(root) {
    group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    if (box.isEmpty()) return;
    const min = group.worldToLocal(box.min.clone());
    const max = group.worldToLocal(box.max.clone());
    area.minX = Math.min(min.x, max.x);
    area.maxX = Math.max(min.x, max.x);
    area.minZ = Math.min(min.z, max.z);
    area.maxZ = Math.max(min.z, max.z);
    area.minY = Math.min(min.y, max.y) + 0.05;
    area.maxY = Math.max(min.y, max.y) + 0.9;
    area.size = Math.max(0.2, Math.max(area.maxX - area.minX, area.maxZ - area.minZ));
    flashPointLight.position.set(
      (area.minX + area.maxX) / 2,
      area.maxY - 0.3,
      (area.minZ + area.maxZ) / 2
    );
    resetRain();
    placeClouds();
  }
  placeClouds();

  /* ---------- "Tap" hint: a ring around the middle storm cloud, and a message ---------- */

  const ringTex = createRingTexture();
  const hintMat = new THREE.SpriteMaterial({
    map: ringTex,
    color: new THREE.Color(hintColor),
    transparent: true,
    depthTest: false,
    depthWrite: false
  });
  const hintSprite = new THREE.Sprite(hintMat);
  hintSprite.renderOrder = 10;
  hintSprite.visible = showHint;
  world.add(hintSprite);

  const rippleMat = new THREE.SpriteMaterial({
    map: ringTex,
    color: new THREE.Color(hintColor),
    transparent: true,
    depthTest: false,
    depthWrite: false
  });
  const rippleSprite = new THREE.Sprite(rippleMat);
  rippleSprite.renderOrder = 11;
  rippleSprite.visible = false;
  world.add(rippleSprite);

  const hintCloud = clouds[2].mesh;
  let hintVisible = showHint;
  let rippleT = -1;
  let lastTapAt = 0;
  let nowTime = 0;

  function markInteracted() {
    hintVisible = false;
    lastTapAt = nowTime;
    if (showHint) {
      rippleT = 0;
      rippleSprite.visible = true;
    }
  }

  const hintMessages = { ...DEFAULT_HINT_TEXT, ...hintText };
  let hintBox = null;
  let hintBoxShown = false;
  let hintBoxLang = '';

  function ensureHintBox() {
    if (!showHintMessage || typeof document === 'undefined') return null;
    if (hintBox) return hintBox;
    const host =
      document.getElementById('ar-container') ||
      document.getElementById('viewer-3d-stage') ||
      document.body;
    hintBox = document.createElement('div');
    Object.assign(hintBox.style, {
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
      fontSize: '15px',
      fontWeight: 'bold',
      lineHeight: '1.3',
      textAlign: 'center',
      zIndex: '35',
      display: 'none',
      opacity: '0',
      transition: 'opacity 0.3s',
      pointerEvents: 'none',
      boxShadow: '0 6px 20px rgba(0, 0, 0, 0.35)'
    });
    host.appendChild(hintBox);
    return hintBox;
  }

  function renderHint() {
    const box = ensureHintBox();
    if (!box) return;
    const lang = typeof currentLang === 'string' ? currentLang : initialLang;
    if (hintVisible !== hintBoxShown || lang !== hintBoxLang) {
      hintBoxShown = hintVisible;
      hintBoxLang = lang;
      box.textContent = hintMessages[lang] || hintMessages.bm || hintMessages.eng || '';
      if (hintVisible) {
        box.style.display = 'block';
        setTimeout(() => {
          if (hintBox && hintBoxShown) hintBox.style.opacity = '1';
        }, 20);
      } else {
        box.style.opacity = '0';
        setTimeout(() => {
          if (hintBox && !hintBoxShown) hintBox.style.display = 'none';
        }, 320);
      }
    }
  }

  function setHintVisible(visible = true) {
    hintVisible = !!visible;
    hintSprite.visible = hintVisible;
    renderHint();
  }

  /* ---------- Trees (Scene 1 style organic riverbank clusters) ---------- */

  let treeSet = null;

  const groundRay = new THREE.Raycaster();
  const rayOrigin = new THREE.Vector3();

  const pixelCanvas = document.createElement('canvas');
  pixelCanvas.width = 1;
  pixelCanvas.height = 1;
  const pixelCtx = pixelCanvas.getContext('2d', { willReadFrequently: true });

  function defaultRiverColor(r, g, b) {
    const blue = b > r + 25 && b >= g - 5;
    const red = r > 90 && r > g * 1.6 && r > b * 1.4;
    return blue || red;
  }
  const riverTest = isRiverColor || defaultRiverColor;

  function isWaterHit(hit) {
    const obj = hit.object;
    const name = (obj.name || '').toLowerCase();
    if (name.includes('river') || name.includes('water') || name.includes('sungai')) return true;

    let mat = obj.material;
    if (Array.isArray(mat)) mat = mat[0];
    if (!mat) return false;

    const map = mat.map || mat.emissiveMap;
    if (map && map.image && hit.uv && pixelCtx) {
      try {
        const img = map.image;
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) return false;
        const px = Math.min(w - 1, Math.max(0, Math.floor(hit.uv.x * w)));
        const v = map.flipY ? 1 - hit.uv.y : hit.uv.y;
        const py = Math.min(h - 1, Math.max(0, Math.floor(v * h)));
        pixelCtx.clearRect(0, 0, 1, 1);
        pixelCtx.drawImage(img, px, py, 1, 1, 0, 0, 1, 1);
        const [r, g, b] = pixelCtx.getImageData(0, 0, 1, 1).data;
        return riverTest(r, g, b);
      } catch (e) {
        return false;
      }
    }
    if (!map && mat.color) {
      return riverTest(mat.color.r * 255, mat.color.g * 255, mat.color.b * 255);
    }
    return false;
  }

  function seededRandom(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function toLocalBox(box) {
    const a = world.worldToLocal(box.min.clone());
    const b = world.worldToLocal(box.max.clone());
    return {
      minX: Math.min(a.x, b.x),
      maxX: Math.max(a.x, b.x),
      minY: Math.min(a.y, b.y),
      maxY: Math.max(a.y, b.y),
      minZ: Math.min(a.z, b.z),
      maxZ: Math.max(a.z, b.z)
    };
  }

  function analyseModel(root) {
    world.updateMatrixWorld(true);
    let children = root.children.slice();
    while (children.length === 1 && children[0].children.length) {
      children = children[0].children.slice();
    }
    const items = [];
    const waterObjs = [];
    children.forEach((obj) => {
      const name = (obj.name || '').toLowerCase();
      if (name.includes('sky') || name.includes('cloud')) return;
      if (name.includes('river') || name.includes('water') || name.includes('sungai')) {
        waterObjs.push(obj);
        return;
      }
      const box = new THREE.Box3().setFromObject(obj);
      if (box.isEmpty()) return;
      const local = toLocalBox(box);
      items.push({
        obj,
        local,
        area: (local.maxX - local.minX) * (local.maxZ - local.minZ)
      });
    });
    if (items.length < 2) {
      const local = toLocalBox(new THREE.Box3().setFromObject(root));
      return { ground: root, groundLocal: local, obstacles: [], waterObjs };
    }
    items.sort((a, b) => b.area - a.area);
    return { ground: items[0].obj, groundLocal: items[0].local, obstacles: items.slice(1), waterObjs };
  }

  function buildTrees(parts) {
    if (disposed || treeSet) return;

    world.updateMatrixWorld(true);

    const ground = parts.ground;
    const gl = parts.groundLocal;
    const waterObjs = parts.waterObjs;
    const w = gl.maxX - gl.minX;
    const d = gl.maxZ - gl.minZ;
    if (!(w > 0) || !(d > 0)) return;

    const rects = parts.obstacles.map((o) => o.local);
    const topY = gl.maxY + 1;
    const localDown = new THREE.Vector3(0, -1, 0).transformDirection(world.matrixWorld).normalize();
    const riverHalfWidth = Math.max(0.12, w * 0.14);

    function groundHit(x, z) {
      rayOrigin.set(x, topY, z);
      world.localToWorld(rayOrigin);
      groundRay.set(rayOrigin, localDown);
      const hit = groundRay.intersectObject(ground, true)[0];
      const onWater = waterObjs.length > 0 && groundRay.intersectObjects(waterObjs, true).length > 0;
      return { hit, onWater };
    }

    function isOnRiver(x, z, c) {
      if (Math.abs(x) < riverHalfWidth) return true;
      if (!c.hit || c.onWater || isWaterHit(c.hit)) return true;
      return false;
    }

    function spotHeight(x, z) {
      for (const r of rects) {
        if (
          x >= r.minX - treeClearance &&
          x <= r.maxX + treeClearance &&
          z >= r.minZ - treeClearance &&
          z <= r.maxZ + treeClearance
        ) {
          return null;
        }
      }

      const centre = groundHit(x, z);
      if (isOnRiver(x, z, centre)) return null;

      const radius = 0.05 * treeScale;
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        const nx = x + Math.cos(a) * radius;
        const nz = z + Math.sin(a) * radius;
        const c = groundHit(nx, nz);
        if (isOnRiver(nx, nz, c)) return null;
      }

      return world.worldToLocal(centre.hit.point.clone()).y;
    }

    const rand = seededRandom(treeSeed);
    const spots = [];

    if (Array.isArray(treePositions)) {
      treePositions.forEach(([x, z, s = 1]) => {
        const c = groundHit(x, z);
        const y = c.hit ? world.worldToLocal(c.hit.point.clone()).y : treeBaseY;
        spots.push({ x, z, s, y });
      });
    } else {
      const inset = Math.min(w, d) * treeEdgeMargin;
      const x0 = gl.minX + inset;
      const x1 = gl.maxX - inset;
      const z0 = gl.minZ + inset;
      const z1 = gl.maxZ - inset;

      // Build organic clusters on left & right banks (same as Scene 1)
      const clusterCount = 5;
      const anchors = [];
      for (let c = 0; c < clusterCount; c++) {
        const side = c % 2 === 0 ? -1 : 1;
        const ax = side < 0
          ? x0 + rand() * Math.max(0.05, -riverHalfWidth - x0)
          : riverHalfWidth + rand() * Math.max(0.05, x1 - riverHalfWidth);
        const az = z0 + rand() * (z1 - z0);
        anchors.push([ax, az]);
      }

      const maxAttempts = Math.max(250, treeCount * 40);
      for (let attempt = 0; attempt < maxAttempts && spots.length < treeCount; attempt++) {
        const [ax, az] = anchors[attempt % anchors.length];
        const angle = rand() * Math.PI * 2;
        const dist = 0.03 + rand() * 0.22;
        const x = ax + Math.cos(angle) * dist;
        const z = az + Math.sin(angle) * dist;

        if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        if (spots.some((sp) => Math.hypot(x - sp.x, z - sp.z) < 0.09)) continue;

        const y = spotHeight(x, z);
        if (y === null) continue;

        const s = 0.75 + rand() * 0.5;
        spots.push({ x, z, s, y });
      }
    }

    if (!spots.length) {
      console.info('No suitable tree spots found on the edge of the diorama.');
      return;
    }

    treeSet = createTreeSet(spots.map((sp) => [sp.x, sp.z, sp.s]), treeBaseY, treeScale);
    treeSet.data.forEach((tr, i) => {
      tr.y = spots[i].y;
    });
    treeSet.apply(0);
    world.add(treeSet.group);
  }

  /* ---------- 5. Lightning bolt (a jagged line from the clouds down) ---------- */

  const boltPoints = 14;
  const boltPos = new Float32Array(boltPoints * 3);
  const boltGeo = new THREE.BufferGeometry();
  boltGeo.setAttribute('position', new THREE.BufferAttribute(boltPos, 3));
  const boltMat = new THREE.LineBasicMaterial({
    color: 0xf3e8ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });

  const boltGroup = new THREE.Group();
  [[0, 0], [0.004, 0], [0, 0.004]].forEach(([ox, oz]) => {
    const line = new THREE.Line(boltGeo, boltMat);
    line.position.set(ox, 0, oz);
    line.frustumCulled = false;
    boltGroup.add(line);
  });
  boltGroup.visible = false;
  world.add(boltGroup);

  function generateBolt() {
    let x = area.minX + (area.maxX - area.minX) * (0.2 + Math.random() * 0.6);
    let z = area.minZ + (area.maxZ - area.minZ) * (0.2 + Math.random() * 0.6);
    for (let i = 0; i < boltPoints; i++) {
      const t = i / (boltPoints - 1);
      boltPos[i * 3] = x;
      boltPos[i * 3 + 1] = area.maxY + (area.minY - area.maxY) * t;
      boltPos[i * 3 + 2] = z;
      x += (Math.random() - 0.5) * 0.09;
      z += (Math.random() - 0.5) * 0.09;
    }
    boltGeo.attributes.position.needsUpdate = true;
  }

  /* ---------- 6. Thunder & cursed river ambient sound ---------- */

  let backgroundMuted = false;

  const riverAudio = loadSoundFile(riverAudioPath, {
    volume: riverVolume,
    loop: true,
    onError: (el) => {
      if (!disposed) console.warn('Could not load cursed river audio:', el.src);
    }
  });

  function startAmbientRiver() {
    if (backgroundMuted || !riverAudio || disposed) return;
    if (riverAudio.paused) {
      riverAudio.play().catch(() => {});
    }
  }

  startAmbientRiver();

  function ensureBackgroundSound() {
    startAmbientRiver();
  }

  function setBackgroundMuted(muted) {
    backgroundMuted = muted;
    if (!riverAudio) return;
    if (muted) {
      riverAudio.pause();
    } else {
      startAmbientRiver();
    }
  }

  function stopBackgroundSound() {
    backgroundMuted = true;
    if (!riverAudio) return;
    riverAudio.pause();
    riverAudio.currentTime = 0;
  }

  function duckAmbient(on) {
    if (!riverAudio) return;
    riverAudio.volume = on ? riverVolume * duckFactor : riverVolume;
  }

  let audioCtx = null;
  let thunderFileData = null;
  let thunderBuffer = null;
  let thunderBufferPromise = null;
  let synthBuffer = null;

  if (thunderAudioPath) {
    fetch(encodeURI(thunderAudioPath))
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((buf) => {
        thunderFileData = buf;
      })
      .catch(() => {});
  }

  function getAudioContext() {
    if (disposed) return null;
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  async function ensureThunderBuffer(ctx) {
    if (thunderBuffer || !thunderFileData) return thunderBuffer;
    if (!thunderBufferPromise) {
      thunderBufferPromise = new Promise((resolve) => {
        ctx.decodeAudioData(
          thunderFileData.slice(0),
          (buf) => resolve(buf),
          () => resolve(null)
        );
      });
    }
    thunderBuffer = await thunderBufferPromise;
    return thunderBuffer;
  }

  function createSyntheticThunder(ctx) {
    const seconds = 3;
    const rate = ctx.sampleRate;
    const buf = ctx.createBuffer(1, Math.floor(seconds * rate), rate);
    const data = buf.getChannelData(0);
    let low = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / rate;
      const white = Math.random() * 2 - 1;
      low += (white - low) * 0.02;
      const crack = Math.exp(-t * 28) * white;
      const rumble = low * 9 * Math.exp(-t * 1.1) * (0.6 + 0.4 * Math.sin(t * 9));
      data[i] = Math.max(-1, Math.min(1, crack * 0.5 + rumble));
    }
    return buf;
  }

  async function playThunder(delaySec, volume) {
    const ctx = getAudioContext();
    if (!ctx) return;
    let buffer = await ensureThunderBuffer(ctx);
    if (!buffer) {
      synthBuffer = synthBuffer || createSyntheticThunder(ctx);
      buffer = synthBuffer;
    }
    if (disposed) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = 0.92 + Math.random() * 0.16;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(ctx.currentTime + delaySec);
  }

  /* ---------- 7. Lightning, shake and storm state ---------- */

  const flashDuration = 0.9;
  const flashCooldownMs = 1200;
  const flashTint = new THREE.Color(0xe9d5ff);
  let flashT = -1;
  let lastFlashMs = -Infinity;
  let stormBoostTimer = 0;
  let shakeT = -1;
  const shakeDuration = 0.6;

  function flashEnvelope(t) {
    const first = 0.6 * Math.exp(-t * 14);
    const second = t > 0.12 ? Math.exp(-(t - 0.12) * 5) : 0;
    return Math.min(1, Math.max(first, second));
  }

  function applyFlash(env) {
    const e = env * flashIntensity;
    flashLight.intensity = 5 * e;
    flashPointLight.intensity = 3.5 * e;
    emissiveMats.forEach((em) => {
      em.mat.emissiveIntensity = em.intensity + 1.2 * e;
      em.mat.emissive.copy(em.color).lerp(flashTint, 0.35 * e);
    });
    clouds.forEach((c) => {
      c.material.emissiveIntensity = 0.9 * e;
    });
    if (treeSet) treeSet.leafMat.emissiveIntensity = 0.45 * e;
    boltMat.opacity = Math.min(1, e);
    boltGroup.visible = e > 0.02;
    if (typeof onLightningFlash === 'function') {
      onLightningFlash(env);
    }
  }

  function triggerThunderstorm() {
    if (disposed) return;
    ensureBackgroundSound();
    markInteracted();
    const now = performance.now();
    const flashAllowed = now - lastFlashMs > flashCooldownMs;

    if (flashAllowed) {
      lastFlashMs = now;
      flashT = 0;
      stormBoostTimer = 0.65;
      shakeT = 0;
      generateBolt();
    }

    playThunder(0.2 + Math.random() * 0.2, flashAllowed ? thunderVolume : thunderVolume * 0.5);
  }

  function handlePointerTap() {
    triggerThunderstorm();
    return true;
  }

  /* ---------- 8. Narration audio (Murut / BM / Eng) ---------- */

  const audioFiles = {
    murut: encodeURI('./assets/audio/murut/AR page 8 murut.mpeg'),
    bm: encodeURI('./assets/audio/malay/AR page 8 malay.mp3'),
    eng: encodeURI('./assets/audio/eng/AR page 8 eng.mp3')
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
    duckAmbient(true);
    notifyAudioState('playing');
  });
  narrationAudio.addEventListener('pause', () => {
    duckAmbient(false);
    notifyAudioState('paused');
  });
  narrationAudio.addEventListener('ended', () => {
    duckAmbient(false);
    notifyAudioState('ended');
  });
  narrationAudio.addEventListener('error', () => {
    if (disposed) return;
    duckAmbient(false);
    console.warn('Could not load narration audio:', narrationAudio.src);
    notifyState('error');
  });

  function setLanguage(lang, autoPlay = true) {
    if (!audioFiles[lang]) return;
    ensureBackgroundSound();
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
    ensureBackgroundSound();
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
    stopBackgroundSound();
    setHintVisible(false);
  }

  /* ---------- 9. Frame-by-frame update ---------- */

  let prevElapsed = 0;
  function update(elapsedTime) {
    if (disposed) return;
    const delta = Math.min(Math.max(elapsedTime - prevElapsed, 0), 0.05);
    prevElapsed = elapsedTime;

    nowTime = elapsedTime;
    const unit = area.size / 1.8;

    if (stormBoostTimer > 0) {
      stormBoostTimer = Math.max(0, stormBoostTimer - delta);
    }
    const gust = stormBoostTimer > 0 ? 1.55 : 1.0;

    const vx = -0.16 * gust;
    const vy = -1.75 * gust;
    const vz = 0.07 * gust;
    for (let i = 0; i < rainCount; i++) {
      const k = i * 3;
      const s = speeds[i];
      let x = heads[k] + vx * s * delta;
      let y = heads[k + 1] + vy * s * delta;
      let z = heads[k + 2] + vz * s * delta;
      if (y < area.minY) {
        spawnDrop(i, false);
        x = heads[k];
        y = heads[k + 1];
        z = heads[k + 2];
      } else {
        heads[k] = x;
        heads[k + 1] = y;
        heads[k + 2] = z;
      }
      const j = i * 6;
      rainPositions[j] = x;
      rainPositions[j + 1] = y;
      rainPositions[j + 2] = z;
      rainPositions[j + 3] = x - vx * 0.03;
      rainPositions[j + 4] = y - vy * 0.03;
      rainPositions[j + 5] = z - vz * 0.03;
    }
    rainAttr.needsUpdate = true;

    clouds.forEach((c) => {
      c.mesh.position.x = c.baseX + Math.sin(elapsedTime * 0.15 + c.phase) * 0.12;
      c.mesh.position.y = c.baseY + Math.sin(elapsedTime * 0.6 + c.phase) * 0.012;
    });

    if (
      hintReappearAfter > 0 &&
      !hintVisible &&
      flashT < 0 &&
      lastTapAt > 0 &&
      elapsedTime - lastTapAt > hintReappearAfter
    ) {
      hintVisible = true;
    }
    hintSprite.visible = hintVisible;
    renderHint();
    if (hintVisible) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedTime * 3);
      const sz = hintSize * unit * (0.85 + 0.25 * pulse);
      hintSprite.scale.set(sz, sz, 1);
      hintSprite.position.copy(hintCloud.position);
      hintMat.opacity = 0.5 + 0.4 * pulse;
    }
    if (rippleT >= 0) {
      rippleT += delta;
      const p = Math.min(1, rippleT / 0.6);
      const sz = hintSize * unit * (0.8 + 1.8 * p);
      rippleSprite.scale.set(sz, sz, 1);
      rippleSprite.position.copy(hintCloud.position);
      rippleMat.opacity = (1 - p) * 0.8;
      if (p >= 1) {
        rippleT = -1;
        rippleSprite.visible = false;
      }
    }

    if (flashT >= 0) {
      flashT += delta;
      if (flashT >= flashDuration) {
        flashT = -1;
        applyFlash(0);
      } else {
        applyFlash(flashEnvelope(flashT));
      }
    }

    if (treeSet) treeSet.apply(elapsedTime, stormBoostTimer > 0 ? 2.6 : 1.4);

    if (shakeT >= 0) {
      shakeT += delta;
      const p = shakeT / shakeDuration;
      if (p >= 1) {
        shakeT = -1;
        world.position.set(0, 0, 0);
      } else {
        const amp = 0.012 * (1 - p) * (1 - p);
        world.position.set(
          (Math.random() - 0.5) * 2 * amp,
          (Math.random() - 0.5) * amp,
          (Math.random() - 0.5) * 2 * amp
        );
      }
    }
  }

  /* ---------- Clean-up (call when leaving this scene) ---------- */

  function dispose() {
    if (disposed) return;
    disposed = true;

    stopBackgroundSound();

    if (hintBox) {
      hintBox.remove();
      hintBox = null;
    }
    hintBoxShown = false;

    narrationAudio.pause();
    narrationAudio.removeAttribute('src');
    narrationAudio.load();
    if (audioCtx && audioCtx.close) audioCtx.close().catch(() => {});

    emissiveMats.forEach((em) => {
      em.mat.emissiveIntensity = em.intensity;
      em.mat.emissive.copy(em.color);
    });

    group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.isInstancedMesh) obj.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      mats.forEach((m) => {
        Object.keys(m).forEach((k) => {
          const v = m[k];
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
    triggerThunderstorm,
    handlePointerTap,
    handleTap: handlePointerTap,
    dispose,
    setHintVisible,
    stopAllAudio,
    setBackgroundMuted,
    ensureBackgroundSound,
    audioController: {
      setLanguage,
      playNarration,
      pauseNarration,
      stopNarration,
      getLanguage: () => currentLang
    }
  };
}
