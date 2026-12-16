import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/* ------------------------------------------------------------------ */
/*  Defaults (all can be overridden through setupScene1 options)       */
/* ------------------------------------------------------------------ */

const DEFAULT_HOUSE_INFO = {
  punggul: {
    title: 'Rumah Punggul',
    eng: 'A Murut longhouse beside the Sepulut River. Its people were enjoying the lively Tinauh festival when the story begins.',
    bm: 'Rumah panjang Murut di tepi Sungai Sepulut. Penghuninya sedang meraikan perayaan Tinauh yang meriah apabila cerita ini bermula.'
  },
  tinagas: {
    title: 'Rumah Tinagas',
    eng: 'The neighbouring Murut longhouse across the river. The people of Punggul called out to it for help in the middle of the night.',
    bm: 'Rumah panjang Murut jiran di seberang sungai. Penduduk Rumah Punggul memanggilnya untuk meminta bantuan pada tengah malam.'
  }
};

const DEFAULT_HINT_TEXT = {
  murut: 'Ketuk rumah panjang untuk melihat maklumat!',
  bm: 'Ketuk rumah panjang untuk melihat maklumat!',
  eng: 'Tap a longhouse to view details!'
};

const HOUSE_COLORS = { punggul: '#fbbf24', tinagas: '#38bdf8' };

/* ------------------------------------------------------------------ */
/*  Small helpers                                                      */
/* ------------------------------------------------------------------ */

function roundedRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function easeOutBack(p) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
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

function createCloudCluster(scaleFactor = 1, color = 0xffffff) {
  const cluster = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.95,
    flatShading: true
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
  return cluster;
}

function createLabelSprite(text, bgColor = 'rgba(15, 23, 42, 0.9)', borderColor = '#fbbf24') {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 140;
  const ctx = canvas.getContext('2d');

  const r = 28;
  const pad = 12;
  const w = canvas.width - pad * 2;
  const h = canvas.height - pad * 2;

  ctx.fillStyle = bgColor;
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 6;

  roundedRectPath(ctx, pad, pad, w, h, r);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 42px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false
  });

  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.64, 0.18, 1);
  sprite.visible = false;
  return sprite;
}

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

function createSmokeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function createTreeSet(positions, baseY, scale) {
  const trunkGeo = new THREE.CylinderGeometry(0.011, 0.016, 0.07, 6);
  trunkGeo.translate(0, 0.035, 0);
  const lowGeo = new THREE.ConeGeometry(0.06, 0.11, 7);
  lowGeo.translate(0, 0.115, 0);
  const topGeo = new THREE.ConeGeometry(0.044, 0.09, 7);
  topGeo.translate(0, 0.17, 0);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5230, roughness: 1, flatShading: true });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });

  const count = positions.length;
  const trunk = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  const low = new THREE.InstancedMesh(lowGeo, leafMat, count);
  const top = new THREE.InstancedMesh(topGeo, leafMat, count);
  [trunk, low, top].forEach((m) => { m.frustumCulled = false; });

  const palette = ['#4f9d4a', '#5fae4e', '#468a45', '#6bb552'].map((c) => new THREE.Color(c));
  const data = positions.map(([x, z, s = 1], i) => {
    const c = palette[i % palette.length];
    low.setColorAt(i, c);
    top.setColorAt(i, c.clone().offsetHSL(0, 0, 0.04));
    return {
      x,
      z,
      y: baseY,
      s,
      rotY: i * 1.7,
      phase: i * 0.9,
      speed: 0.8 + (i % 3) * 0.25
    };
  });

  const dummy = new THREE.Object3D();
  function apply(t) {
    data.forEach((tr, i) => {
      dummy.position.set(tr.x, tr.y, tr.z);
      dummy.rotation.set(0, tr.rotY, Math.sin(t * tr.speed + tr.phase) * 0.035);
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
  return { group, data, apply };
}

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

/* ------------------------------------------------------------------ */
/*  Scene                                                              */
/* ------------------------------------------------------------------ */

export function setupScene1(options = {}) {
  const {
    initialLang = 'murut',
    showHintMessage = true,
    hintText = {},
    forestAudioPath = './assets/audio/forest.mp3',
    forestVolume = 0.25,
    riverAudioPath = './assets/audio/river.mp3',
    riverVolume = 0.22,
    duckFactor = 0.4,
    onAudioStateChange = null,
    onHouseSelected = null,
    rumahPunggulPos = [-0.42, 0.55, -0.25],
    rumahTinagasPos = [0.42, 0.55, 0.15],
    punggulMeshName = 'Rumah_Punggul',
    tinagasMeshName = 'Rumah_Tinagas',
    houseInfo = {},
    enableInfoCard = true,
    enableTapSound = true,
    treePositions = null,
    treeCount = 16,
    treeEdgeMargin = 0.06,
    treeClearance = 0.14,
    riverCorridorHalfWidth = 0.16,
    minTreeSpacing = 0.11,
    autoDetectHouses = true,
    treeSeed = 7,
    treeBaseY = 0.3,
    treeScale = 1,
    debugTaps = false,
    smokeOffset = [0, 0.14, 0]
  } = options;

  let disposed = false;

  const group = new THREE.Group();
  const modelGroup = new THREE.Group();
  group.add(modelGroup);

  const labelsGroup = new THREE.Group();
  group.add(labelsGroup);

  const housePos = { punggul: rumahPunggulPos, tinagas: rumahTinagasPos };
  const info = {
    punggul: { ...DEFAULT_HOUSE_INFO.punggul, ...(houseInfo.punggul || {}) },
    tinagas: { ...DEFAULT_HOUSE_INFO.tinagas, ...(houseInfo.tinagas || {}) }
  };

  let punggulBaseY = rumahPunggulPos[1] + 0.24;
  let tinagasBaseY = rumahTinagasPos[1] + 0.24;

  const punggulLabel = createLabelSprite('Rumah Punggul', 'rgba(15, 23, 42, 0.92)', HOUSE_COLORS.punggul);
  punggulLabel.position.set(rumahPunggulPos[0], punggulBaseY, rumahPunggulPos[2]);
  labelsGroup.add(punggulLabel);

  const tinagasLabel = createLabelSprite('Rumah Tinagas', 'rgba(15, 23, 42, 0.92)', HOUSE_COLORS.tinagas);
  tinagasLabel.position.set(rumahTinagasPos[0], tinagasBaseY, rumahTinagasPos[2]);
  labelsGroup.add(tinagasLabel);

  let activeHouse = null;
  let currentLang = 'murut';

  /* ---------- Floating message hint ---------- */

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
    hintEl.className = 'scene1-hint-badge';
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

  function dismissHint() {
    hintDismissed = true;
    renderHint(currentLang);
  }

  /* ---------- "Tap me" hints, tap ripples, label pop ---------- */

  const ringTexture = createRingTexture();
  const hints = {};
  const ripples = {};
  const popT = { punggul: -1, tinagas: -1 };

  ['punggul', 'tinagas'].forEach((key, idx) => {
    const pos = housePos[key];
    const color = new THREE.Color(HOUSE_COLORS[key]);

    const hint = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: ringTexture, color, transparent: true, depthTest: false, depthWrite: false })
    );
    hint.position.set(pos[0], pos[1] + 0.1, pos[2]);
    hint.renderOrder = 10;
    labelsGroup.add(hint);
    hints[key] = { sprite: hint, visible: true, phase: idx * 1.3 };

    const ripple = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: ringTexture, color, transparent: true, depthTest: false, depthWrite: false })
    );
    ripple.position.set(pos[0], pos[1] + 0.1, pos[2]);
    ripple.renderOrder = 11;
    ripple.visible = false;
    labelsGroup.add(ripple);
    ripples[key] = { sprite: ripple, t: -1 };
  });

  /* ---------- Info card ---------- */

  let infoCard = null;

  function ensureInfoCard() {
    if (!enableInfoCard || typeof document === 'undefined') return null;
    if (infoCard) return infoCard;
    infoCard = document.createElement('div');
    Object.assign(infoCard.style, {
      position: 'fixed',
      left: '50%',
      bottom: '18px',
      transform: 'translateX(-50%)',
      maxWidth: 'min(92vw, 420px)',
      background: 'rgba(15, 23, 42, 0.94)',
      color: '#ffffff',
      padding: '12px 16px',
      borderRadius: '14px',
      border: '2px solid #fbbf24',
      fontFamily: 'sans-serif',
      fontSize: '14px',
      lineHeight: '1.4',
      zIndex: '30',
      display: 'none',
      pointerEvents: 'none',
      boxShadow: '0 6px 20px rgba(0, 0, 0, 0.35)'
    });
    document.body.appendChild(infoCard);
    return infoCard;
  }

  function renderInfoCard() {
    const card = ensureInfoCard();
    if (!card) return;
    if (!activeHouse) {
      card.style.display = 'none';
      return;
    }
    const entry = info[activeHouse];
    const text = entry[currentLang] || entry.bm || entry.eng || '';
    card.style.borderColor = HOUSE_COLORS[activeHouse];
    card.textContent = '';
    const title = document.createElement('div');
    title.style.fontWeight = 'bold';
    title.style.marginBottom = '4px';
    title.textContent = entry.title;
    const body = document.createElement('div');
    body.textContent = text;
    card.append(title, body);
    card.style.display = 'block';
  }

  function setActiveHouse(houseKey) {
    dismissHint();
    const becomingActive = activeHouse !== houseKey;
    activeHouse = becomingActive ? houseKey : null;
    punggulLabel.visible = activeHouse === 'punggul';
    tinagasLabel.visible = activeHouse === 'tinagas';

    if (activeHouse) {
      hints[activeHouse].visible = false;
      popT[activeHouse] = 0;
      ripples[activeHouse].t = 0;
      ripples[activeHouse].sprite.visible = true;
    }

    renderInfoCard();

    if (typeof onHouseSelected === 'function') {
      onHouseSelected(activeHouse);
    }
  }

  /* ---------- Tap sound ---------- */

  let popCtx = null;
  function playPopSound() {
    if (!enableTapSound || disposed) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      popCtx = popCtx || new AC();
      if (popCtx.state === 'suspended') popCtx.resume();
      const t0 = popCtx.currentTime;
      const osc = popCtx.createOscillator();
      const gain = popCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, t0);
      osc.frequency.exponentialRampToValueAtTime(880, t0 + 0.08);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.12, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
      osc.connect(gain);
      gain.connect(popCtx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.16);
    } catch (e) {
      // Ignore tap audio errors
    }
  }

  /* ---------- Tap targets ---------- */

  const hitGeo = new THREE.SphereGeometry(0.24, 12, 12);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });

  const punggulHit = new THREE.Mesh(hitGeo, hitMat);
  punggulHit.position.set(...rumahPunggulPos);
  punggulHit.userData.houseKey = 'punggul';
  group.add(punggulHit);

  const tinagasHit = new THREE.Mesh(hitGeo, hitMat);
  tinagasHit.position.set(...rumahTinagasPos);
  tinagasHit.userData.houseKey = 'tinagas';
  group.add(tinagasHit);

  const hitSpheres = { punggul: punggulHit, tinagas: tinagasHit };
  const meshTargets = { punggul: [], tinagas: [] };

  function resolveHouseKey(obj) {
    let o = obj;
    while (o) {
      if (o.userData && o.userData.houseKey) return o.userData.houseKey;
      o = o.parent;
    }
    return null;
  }

  function getHitTargets() {
    const targets = [];
    ['punggul', 'tinagas'].forEach((key) => {
      if (meshTargets[key].length) targets.push(...meshTargets[key]);
      else targets.push(hitSpheres[key]);
    });
    return targets;
  }

  const tapRaycaster = new THREE.Raycaster();

  function handlePointerTap(pointerNDC, camera) {
    if (!camera) return false;
    group.updateMatrixWorld(true);
    tapRaycaster.setFromCamera(pointerNDC, camera);

    if (debugTaps) {
      const m = tapRaycaster.intersectObject(modelGroup, true)[0];
      if (m) {
        const p = group.worldToLocal(m.point.clone());
        console.log(`Tap point: [${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}]`);
      }
    }
    const hits = tapRaycaster.intersectObjects(getHitTargets(), true);
    for (const hit of hits) {
      const houseKey = resolveHouseKey(hit.object);
      if (houseKey) {
        playPopSound();
        setActiveHouse(houseKey);
        return true;
      }
    }
    return false;
  }

  function handleTap(clientX, clientY, camera, domElement) {
    if (!camera || !domElement) return false;
    const rect = domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;

    const pointerNDC = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    return handlePointerTap(pointerNDC, camera);
  }

  /* ---------- Trees ---------- */

  let treeSet = null;

  const groundRay = new THREE.Raycaster();
  const rayOrigin = new THREE.Vector3();

  const pixelCanvas = document.createElement('canvas');
  pixelCanvas.width = 1;
  pixelCanvas.height = 1;
  const pixelCtx = pixelCanvas.getContext('2d', { willReadFrequently: true });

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
        return b > r + 25 && b >= g - 5;
      } catch (e) {
        return false;
      }
    }
    if (!map && mat.color) {
      const c = mat.color;
      return c.b > c.r + 0.1 && c.b >= c.g * 0.95;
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
    const a = group.worldToLocal(box.min.clone());
    const b = group.worldToLocal(box.max.clone());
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
    group.updateMatrixWorld(true);
    let children = root.children.slice();
    while (children.length === 1 && children[0].children.length) {
      children = children[0].children.slice();
    }
    const items = [];
    children.forEach((obj) => {
      const box = new THREE.Box3().setFromObject(obj);
      if (box.isEmpty()) return;
      const local = toLocalBox(box);
      const sx = local.maxX - local.minX;
      const sy = local.maxY - local.minY;
      const sz = local.maxZ - local.minZ;
      items.push({
        obj,
        local,
        area: sx * sz,
        volume: sx * sy * sz,
        centerX: (local.minX + local.maxX) / 2
      });
    });
    if (items.length < 2) {
      const local = toLocalBox(new THREE.Box3().setFromObject(modelGroup));
      return { ground: modelGroup, groundLocal: local, obstacles: [] };
    }
    items.sort((a, b) => b.area - a.area);
    return { ground: items[0].obj, groundLocal: items[0].local, obstacles: items.slice(1) };
  }

  function relocateHouse(key, local) {
    const cx = (local.minX + local.maxX) / 2;
    const cy = (local.minY + local.maxY) / 2;
    const cz = (local.minZ + local.maxZ) / 2;
    housePos[key] = [cx, cy, cz];

    const label = key === 'punggul' ? punggulLabel : tinagasLabel;
    const baseY = cy + 0.24;
    if (key === 'punggul') punggulBaseY = baseY;
    else tinagasBaseY = baseY;
    label.position.set(cx, baseY, cz);

    hints[key].sprite.position.set(cx, cy + 0.1, cz);
    ripples[key].sprite.position.set(cx, cy + 0.1, cz);
    hitSpheres[key].position.set(cx, cy, cz);
    smokePuffs.forEach((sp) => {
      if (sp.key === key) {
        sp.origin = [cx + smokeOffset[0], local.maxY + 0.02, cz + smokeOffset[2]];
      }
    });
  }

  function isInRiverCorridor(x, z) {
    const p1x = housePos.punggul[0];
    const p1z = housePos.punggul[2];
    const p2x = housePos.tinagas[0];
    const p2z = housePos.tinagas[2];

    const dx = p2x - p1x;
    const dz = p2z - p1z;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-6) return false;

    const t = Math.max(-0.4, Math.min(1.4, ((x - p1x) * dx + (z - p1z) * dz) / lenSq));
    const projX = p1x + t * dx;
    const projZ = p1z + t * dz;
    const distToRiverLine = Math.hypot(x - projX, z - projZ);

    return distToRiverLine < riverCorridorHalfWidth;
  }

  function buildTrees(parts) {
    if (disposed || treeSet) return;

    group.updateMatrixWorld(true);

    const ground = parts.ground;
    const gl = parts.groundLocal;
    const w = gl.maxX - gl.minX;
    const d = gl.maxZ - gl.minZ;
    if (!(w > 0) || !(d > 0)) return;

    const rects = parts.obstacles.map((o) => o.local);
    const topY = gl.maxY + 1;
    const localDown = new THREE.Vector3(0, -1, 0).transformDirection(group.matrixWorld).normalize();
    const riverHalfWidth = Math.max(0.12, w * 0.14);

    function groundHit(x, z) {
      rayOrigin.set(x, topY, z);
      group.localToWorld(rayOrigin);
      groundRay.set(rayOrigin, localDown);
      return groundRay.intersectObject(ground, true)[0];
    }

    function isOnRiver(x, z, hit) {
      if (Math.abs(x) < riverHalfWidth || isInRiverCorridor(x, z)) return true;
      if (hit && isWaterHit(hit)) return true;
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

      for (const key of ['punggul', 'tinagas']) {
        const [hx, , hz] = housePos[key];
        if (Math.hypot(x - hx, z - hz) < treeClearance + 0.14) return null;
      }

      const centre = groundHit(x, z);
      if (!centre || isOnRiver(x, z, centre)) return null;

      const radius = 0.05 * treeScale;
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        const nx = x + Math.cos(a) * radius;
        const nz = z + Math.sin(a) * radius;
        const hit = groundHit(nx, nz);
        if (!hit || isOnRiver(nx, nz, hit)) return null;
      }

      return group.worldToLocal(centre.point.clone()).y;
    }

    const rand = seededRandom(treeSeed);
    const spots = [];

    if (Array.isArray(treePositions)) {
      treePositions.forEach(([x, z, s = 1]) => {
        const hit = groundHit(x, z);
        const y = hit ? group.worldToLocal(hit.point.clone()).y : treeBaseY;
        spots.push({ x, z, s, y });
      });
    } else {
      const inset = Math.min(w, d) * treeEdgeMargin;
      const x0 = gl.minX + inset;
      const x1 = gl.maxX - inset;
      const z0 = gl.minZ + inset;
      const z1 = gl.maxZ - inset;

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

      const spacing = Math.max(0.08, minTreeSpacing);
      const maxAttempts = Math.max(250, treeCount * 40);
      for (let attempt = 0; attempt < maxAttempts && spots.length < treeCount; attempt++) {
        const [ax, az] = anchors[attempt % anchors.length];
        const angle = rand() * Math.PI * 2;
        const dist = 0.03 + rand() * 0.22;
        const x = ax + Math.cos(angle) * dist;
        const z = az + Math.sin(angle) * dist;

        if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        if (spots.some((sp) => Math.hypot(x - sp.x, z - sp.z) < spacing)) continue;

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
    group.add(treeSet.group);
  }

  /* ---------- 1. Load the Blender diorama base ---------- */

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.load(
    './assets/models/scene1.glb',
    (gltf) => {
      if (disposed) {
        gltf.scene.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
        });
        return;
      }
      modelGroup.add(gltf.scene);

      const pName = punggulMeshName.toLowerCase();
      const tName = tinagasMeshName.toLowerCase();
      gltf.scene.traverse((o) => {
        if (!o.name) return;
        if (o.parent && resolveHouseKey(o.parent)) return;
        const n = o.name.toLowerCase();
        if (n.includes(pName)) {
          o.userData.houseKey = 'punggul';
          meshTargets.punggul.push(o);
        } else if (n.includes(tName)) {
          o.userData.houseKey = 'tinagas';
          meshTargets.tinagas.push(o);
        }
      });
      const named = meshTargets.punggul.length > 0 && meshTargets.tinagas.length > 0;

      const parts = analyseModel(gltf.scene);

      if (!named && autoDetectHouses && parts.obstacles.length >= 2) {
        const pair = parts.obstacles
          .slice()
          .sort((a, b) => b.volume - a.volume)
          .slice(0, 2)
          .sort((a, b) => a.centerX - b.centerX);
        ['punggul', 'tinagas'].forEach((key, i) => {
          meshTargets[key] = [pair[i].obj];
          pair[i].obj.userData.houseKey = key;
          relocateHouse(key, pair[i].local);
        });
      } else if (!named) {
        console.info(
          `Tip: name the house objects "${punggulMeshName}" and "${tinagasMeshName}" in Blender so taps match the real house shape. Using tap spheres for now.`
        );
      }

      buildTrees(parts);
      console.log('scene1.glb loaded successfully!');
    },
    undefined,
    (error) => {
      console.error('Error loading scene1.glb:', error);
    }
  );

  /* ---------- 2. Drifting low-poly clouds ---------- */

  const clouds = [
    {
      mesh: createCloudCluster(1.0, 0xffffff),
      startX: -0.85,
      endX: 1.05,
      baseY: 1.15,
      z: -0.15,
      speed: 0.0022,
      bobSpeed: 0.9,
      bobAmp: 0.015
    },
    {
      mesh: createCloudCluster(0.75, 0xf7fbff),
      startX: -1.0,
      endX: 1.0,
      baseY: 1.32,
      z: -0.45,
      speed: 0.0015,
      bobSpeed: 0.7,
      bobAmp: 0.012
    },
    {
      mesh: createCloudCluster(0.85, 0xfffaf2),
      startX: -0.9,
      endX: 1.1,
      baseY: 1.02,
      z: 0.25,
      speed: 0.0018,
      bobSpeed: 1.1,
      bobAmp: 0.014
    }
  ];

  clouds.forEach((c) => {
    c.mesh.position.set(c.startX, c.baseY, c.z);
    group.add(c.mesh);
  });

  /* ---------- Chimney smoke ---------- */

  const smokeTexture = createSmokeTexture();
  const puffsPerHouse = 5;
  const smokePuffs = [];
  ['punggul', 'tinagas'].forEach((key, h) => {
    const pos = housePos[key];
    for (let i = 0; i < puffsPerHouse; i++) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: smokeTexture,
          color: 0xdadfe6,
          transparent: true,
          opacity: 0,
          depthWrite: false
        })
      );
      group.add(sprite);
      smokePuffs.push({
        sprite,
        key,
        origin: [pos[0] + smokeOffset[0], pos[1] + smokeOffset[1], pos[2] + smokeOffset[2]],
        life: 5,
        t: (i / puffsPerHouse) * 5,
        drift: 0.02 + h * 0.005,
        phase: i * 1.1 + h
      });
    }
  });

  /* ---------- Birds crossing the sky ---------- */

  const birds = [
    { bird: createBird(), x: -0.9, endX: 1.1, startX: -1.0, y: 1.5, z: -0.3, speed: 0.12, flap: 9, phase: 0 },
    { bird: createBird(), x: -0.2, endX: 1.1, startX: -1.0, y: 1.62, z: -0.1, speed: 0.1, flap: 8, phase: 1.5 },
    { bird: createBird(), x: 0.5, endX: 1.1, startX: -1.0, y: 1.42, z: 0.15, speed: 0.14, flap: 10, phase: 3 }
  ];
  birds.forEach((b) => {
    b.bird.position.set(b.x, b.y, b.z);
    b.bird.rotation.y = 0;
    group.add(b.bird);
  });

  /* ---------- 3. Background forest & river sounds ---------- */

  let backgroundMuted = false;

  const forestAudio = loadSoundFile(forestAudioPath, {
    volume: forestVolume,
    loop: true,
    onError: (el) => {
      if (!disposed) console.warn('Could not load background forest sound:', el.src);
    }
  });

  const riverAudio = loadSoundFile(riverAudioPath, {
    volume: riverVolume,
    loop: true,
    onError: (el) => {
      if (!disposed) console.warn('Could not load background river sound:', el.src);
    }
  });

  const ambientTracks = [
    { audio: forestAudio, baseVolume: forestVolume },
    { audio: riverAudio, baseVolume: riverVolume }
  ].filter((item) => item.audio !== null);

  function startAmbientTracks() {
    if (backgroundMuted) return;
    ambientTracks.forEach(({ audio: track }) => {
      if (track.paused) {
        track.play().catch(() => {});
      }
    });
  }

  startAmbientTracks();

  function ensureBackgroundSound() {
    startAmbientTracks();
  }

  function setBackgroundMuted(muted) {
    backgroundMuted = muted;
    if (muted) {
      ambientTracks.forEach(({ audio: track }) => track.pause());
    } else {
      startAmbientTracks();
    }
  }

  function stopBackgroundSound() {
    backgroundMuted = true;
    ambientTracks.forEach(({ audio: track }) => {
      track.pause();
      track.currentTime = 0;
    });
  }

  function duckAmbient(on) {
    ambientTracks.forEach(({ audio: track, baseVolume }) => {
      track.volume = on ? baseVolume * duckFactor : baseVolume;
    });
  }

  /* ---------- 4. Narration audio (Murut / BM / Eng) ---------- */

  const audioFiles = {
    murut: encodeURI('./assets/audio/murut/AR page 1 murut.mpeg'),
    bm: encodeURI('./assets/audio/malay/AR page 1 malay.mp3'),
    eng: encodeURI('./assets/audio/eng/AR page 1 eng.mp3')
  };

  currentLang = audioFiles[initialLang] ? initialLang : 'murut';
  const audio = new Audio(audioFiles[currentLang]);
  audio.preload = 'auto';
  renderHint(currentLang);

  function notifyState(state) {
    if (typeof onAudioStateChange === 'function') {
      onAudioStateChange({ lang: currentLang, state });
    }
  }

  audio.addEventListener('play', () => {
    duckAmbient(true);
    notifyState('playing');
  });
  audio.addEventListener('pause', () => {
    duckAmbient(false);
    notifyState('paused');
  });
  audio.addEventListener('ended', () => {
    duckAmbient(false);
    notifyState('ended');
  });
  audio.addEventListener('error', () => {
    if (disposed) return;
    duckAmbient(false);
    console.warn('Could not load narration audio:', audio.src);
    notifyState('error');
  });

  function setLanguage(lang, autoPlay = true) {
    if (!audioFiles[lang]) return;
    ensureBackgroundSound();
    const wasPlaying = !audio.paused;
    currentLang = lang;
    renderHint(currentLang);
    audio.pause();
    audio.src = audioFiles[currentLang];
    audio.currentTime = 0;
    notifyState('ready');
    renderInfoCard();

    if (autoPlay || wasPlaying) {
      audio.play().catch((err) => {
        console.warn('Audio playback blocked until user interaction:', err);
      });
    }
  }

  function playNarration() {
    ensureBackgroundSound();
    if (!audio.src) {
      audio.src = audioFiles[currentLang];
    }
    return audio.play().catch((err) => {
      console.warn('Audio playback blocked until user interaction:', err);
    });
  }

  function pauseNarration() {
    audio.pause();
  }

  function stopNarration() {
    audio.pause();
    audio.currentTime = 0;
    notifyState('stopped');
  }

  function stopAllAudio() {
    stopNarration();
    stopBackgroundSound();
  }

  /* ---------- 5. Frame-by-frame update ---------- */

  let prevElapsed = 0;
  function update(elapsedTime) {
    if (disposed) return;
    const delta = Math.min(Math.max(0, elapsedTime - prevElapsed), 0.05);
    prevElapsed = elapsedTime;

    renderHint(currentLang);

    clouds.forEach((c) => {
      c.mesh.position.x += c.speed;
      if (c.mesh.position.x > c.endX) {
        c.mesh.position.x = c.startX;
      }
      c.mesh.position.y = c.baseY + Math.sin(elapsedTime * c.bobSpeed) * c.bobAmp;
    });

    birds.forEach((b) => {
      b.x += b.speed * delta;
      if (b.x > b.endX) b.x = b.startX;
      b.bird.position.x = b.x;
      b.bird.position.y = b.y + Math.sin(elapsedTime * 2.5 + b.phase) * 0.02;
      const wingAngle = Math.sin(elapsedTime * b.flap + b.phase) * 0.55;
      b.bird.userData.right.rotation.z = wingAngle;
      b.bird.userData.left.rotation.z = -wingAngle;
    });

    smokePuffs.forEach((sp) => {
      sp.t = (sp.t + delta) % sp.life;
      const p = sp.t / sp.life;
      sp.sprite.position.set(
        sp.origin[0] + Math.sin(elapsedTime * 1.4 + sp.phase) * sp.drift + p * 0.03,
        sp.origin[1] + p * 0.24,
        sp.origin[2] + Math.cos(elapsedTime * 1.1 + sp.phase) * sp.drift
      );
      const s = 0.04 + p * 0.09;
      sp.sprite.scale.set(s, s, 1);
      sp.sprite.material.opacity = Math.sin(p * Math.PI) * 0.35;
    });

    ['punggul', 'tinagas'].forEach((key) => {
      const h = hints[key];
      if (h.visible) {
        h.sprite.visible = true;
        const pulse = 1 + Math.sin(elapsedTime * 4 + h.phase) * 0.14;
        h.sprite.scale.set(0.11 * pulse, 0.11 * pulse, 1);
        h.sprite.material.opacity = 0.65 + Math.sin(elapsedTime * 4 + h.phase) * 0.25;
      } else {
        h.sprite.visible = false;
      }

      const r = ripples[key];
      if (r.t >= 0) {
        r.t += delta;
        const prog = Math.min(1, r.t / 0.55);
        const s = 0.1 + prog * 0.26;
        r.sprite.scale.set(s, s, 1);
        r.sprite.material.opacity = (1 - prog) * 0.85;
        if (r.t >= 0.55) {
          r.t = -1;
          r.sprite.visible = false;
        }
      }

      if (popT[key] >= 0) {
        popT[key] += delta;
        const prog = Math.min(1, popT[key] / 0.35);
        const label = key === 'punggul' ? punggulLabel : tinagasLabel;
        const baseY = key === 'punggul' ? punggulBaseY : tinagasBaseY;
        const ease = easeOutBack(prog);
        label.scale.set(0.64 * ease, 0.18 * ease, 1);
        label.position.y = baseY + (1 - prog) * -0.03;
        if (prog >= 1) {
          popT[key] = -1;
          label.scale.set(0.64, 0.18, 1);
          label.position.y = baseY;
        }
      }
    });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopAllAudio();
    ringTexture.dispose();
    smokeTexture.dispose();
    hitGeo.dispose();
    hitMat.dispose();
    if (hintEl && hintEl.parentNode) {
      hintEl.parentNode.removeChild(hintEl);
      hintEl = null;
    }
    hintShown = false;
    if (infoCard && infoCard.parentNode) {
      infoCard.parentNode.removeChild(infoCard);
      infoCard = null;
    }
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
    handleTap,
    handlePointerTap,
    setLanguage,
    playNarration,
    pauseNarration,
    stopNarration,
    stopAllAudio,
    setBackgroundMuted,
    ensureBackgroundSound,
    setActiveHouse,
    dispose
  };
}
