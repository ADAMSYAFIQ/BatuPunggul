import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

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
    emissive: 0xa78bfa, // lights up purple during lightning
    emissiveIntensity: 0
  });

  const count = positions.length;
  const trunk = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  const low = new THREE.InstancedMesh(lowGeo, leafMat, count);
  const top = new THREE.InstancedMesh(topGeo, leafMat, count);
  [trunk, low, top].forEach((m) => { m.frustumCulled = false; });

  // Darker greens than Scene 1 to suit the storm
  const palette = ['#2f5d3a', '#376b43', '#2b5233', '#3d6b4b'].map((c) => new THREE.Color(c));
  const data = positions.map(([x, z, s = 1], i) => {
    const c = palette[i % palette.length];
    low.setColorAt(i, c);
    top.setColorAt(i, c.clone().offsetHSL(0, 0, 0.04));
    return { x, z, y: baseY, s, rotY: i * 1.7, phase: i * 0.9, speed: 0.8 + (i % 3) * 0.25 };
  });

  const dummy = new THREE.Object3D();
  // `wind` is how strongly the trees sway (1 = gentle, higher = stormy)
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
    rainCount = 600,
    // Trees along the edge of the plane (same numbers as Scene 1 = same arrangement)
    treeCount = 14,
    treePositions = null, // optional manual list of [x, z, scale]; null = automatic edge placement
    treeEdgeMargin = 0.08, // distance from the edge, as a fraction of the plane size
    treeClearance = 0.1, // keep trees this far from houses and other objects
    treeSeed = 7,
    treeBaseY = 0.3, // fallback height if the ground cannot be found
    treeScale = 1,
    isRiverColor = null, // (r, g, b) => true for river pixels; the default knows blue and red water
    flashIntensity = 1, // 0 to 1: lower it for gentler lightning
    onAudioStateChange = null,
    onLightningFlash = null
  } = options;

  let disposed = false;

  const group = new THREE.Group();
  // Everything lives inside `world` so the shake never moves the position
  // that your page gave to `group`.
  const world = new THREE.Group();
  group.add(world);

  // Area covered by rain, clouds and bolts (fitted to the model once it loads)
  const area = { minX: -0.75, maxX: 0.75, minZ: -0.75, maxZ: 0.75, minY: 0.05, maxY: 1.9 };
  const emissiveMats = []; // model materials that get brighter during a flash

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

      // Models exported from Blender often use only an emissive texture, which
      // lights do not affect, so the flash brightens those materials directly.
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
  const rainPositions = new Float32Array(rainCount * 6); // head + tail per drop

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
  rain.frustumCulled = false; // positions change every frame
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

  // Fit rain, clouds and bolts to the size of the loaded model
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
    flashPointLight.position.set(
      (area.minX + area.maxX) / 2,
      area.maxY - 0.3,
      (area.minZ + area.maxZ) / 2
    );
    resetRain();
    placeClouds();
  }
  placeClouds();

  /* ---------- Trees (placed along the edge of the plane) ---------- */

  let treeSet = null;

  const groundRay = new THREE.Raycaster();
  const rayOrigin = new THREE.Vector3();
  const rayDown = new THREE.Vector3(0, -1, 0);

  const pixelCanvas = document.createElement('canvas');
  pixelCanvas.width = 1;
  pixelCanvas.height = 1;
  const pixelCtx = pixelCanvas.getContext('2d', { willReadFrequently: true });

  function defaultRiverColor(r, g, b) {
    const blue = b > r + 30 && b >= g - 5;
    const red = r > 90 && r > g * 1.6 && r > b * 1.4; // the cursed red river
    return blue || red;
  }
  const riverTest = isRiverColor || defaultRiverColor;

  // True when the surface at a ray hit is the river
  function isWaterHit(hit) {
    const obj = hit.object;
    const name = (obj.name || '').toLowerCase();
    if (name.includes('river') || name.includes('water')) return true;

    let mat = obj.material;
    if (Array.isArray(mat)) mat = mat[0];
    if (!mat) return false;

    // Models exported from Blender often keep the picture in the emissive slot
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

  // Same arrangement every time for the same seed
  function seededRandom(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  // World box -> the scene's own coordinates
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

  // Splits the model into the ground (largest footprint), water objects, and
  // everything else standing on it (houses, props)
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
      if (name.includes('river') || name.includes('water')) {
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

  // Runs once after the model has loaded
  function buildTrees(parts) {
    if (disposed || treeSet) return;

    const ground = parts.ground;
    const gl = parts.groundLocal;
    const waterObjs = parts.waterObjs;
    const w = gl.maxX - gl.minX;
    const d = gl.maxZ - gl.minZ;
    if (!(w > 0) || !(d > 0)) return;

    const rects = parts.obstacles.map((o) => o.local);
    const topY = gl.maxY + 1;

    function castAt(x, z) {
      rayOrigin.set(x, topY, z);
      world.localToWorld(rayOrigin);
      groundRay.set(rayOrigin, rayDown);
      const hit = groundRay.intersectObject(ground, true)[0];
      const onWater = waterObjs.length > 0 && groundRay.intersectObjects(waterObjs, true).length > 0;
      return { hit, onWater };
    }

    // Typical ground height, so a lowered river bed or bank can be spotted
    const heights = [];
    for (let i = 0; i < 12; i++) {
      for (let j = 0; j < 12; j++) {
        const c = castAt(
          gl.minX + (w * (i + 0.5)) / 12,
          gl.minZ + (d * (j + 0.5)) / 12
        );
        if (c.hit && !c.onWater) heights.push(world.worldToLocal(c.hit.point.clone()).y);
      }
    }
    heights.sort((a, b) => a - b);
    const groundRef = heights.length ? heights[Math.floor(heights.length / 2)] : treeBaseY;
    const dip = 0.011 * Math.max(w, d);

    // River, river bank, or nothing under this point
    function isBad(c) {
      if (!c.hit || c.onWater || isWaterHit(c.hit)) return true;
      return world.worldToLocal(c.hit.point.clone()).y < groundRef - dip;
    }

    // Returns the ground height if a tree fits here, otherwise null
    function spotHeight(x, z) {
      for (const r of rects) {
        if (
          x >= r.minX - treeClearance &&
          x <= r.maxX + treeClearance &&
          z >= r.minZ - treeClearance &&
          z <= r.maxZ + treeClearance
        ) {
          return null; // too close to a house or prop
        }
      }
      const centre = castAt(x, z);
      if (isBad(centre)) return null;

      // Also check around the tree so it does not hang over the river bank
      const radius = 0.06 * treeScale;
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        if (isBad(castAt(x + Math.cos(a) * radius, z + Math.sin(a) * radius))) return null;
      }
      return world.worldToLocal(centre.hit.point.clone()).y;
    }

    const rand = seededRandom(treeSeed);
    const spots = [];

    if (Array.isArray(treePositions)) {
      // Manual positions [x, z, scale]
      treePositions.forEach(([x, z, s = 1]) => {
        const c = castAt(x, z);
        const y = c.hit ? world.worldToLocal(c.hit.point.clone()).y : treeBaseY;
        spots.push({ x, z, s, y });
      });
    } else {
      // Walk around a rectangle just inside the edge of the plane
      const inset = Math.min(w, d) * treeEdgeMargin;
      const x0 = gl.minX + inset;
      const x1 = gl.maxX - inset;
      const z0 = gl.minZ + inset;
      const z1 = gl.maxZ - inset;
      const rw = x1 - x0;
      const rd = z1 - z0;
      const perimeter = 2 * (rw + rd);
      const spacing = perimeter / treeCount;

      const ringPoint = (dist) => {
        const t = ((dist % perimeter) + perimeter) % perimeter;
        if (t < rw) return [x0 + t, z0];
        if (t < rw + rd) return [x1, z0 + (t - rw)];
        if (t < 2 * rw + rd) return [x1 - (t - rw - rd), z1];
        return [x0, z1 - (t - 2 * rw - rd)];
      };

      // If a spot is blocked (river, house), slide along the edge to find a free one
      const offsets = [0, 0.35, -0.35, 0.7, -0.7];
      for (let i = 0; i < treeCount; i++) {
        const s = 0.8 + rand() * 0.45;
        for (const o of offsets) {
          const [x, z] = ringPoint((i + 0.5) * spacing + o * spacing);
          const y = spotHeight(x, z);
          if (y === null) continue;
          if (spots.some((k) => Math.hypot(x - k.x, z - k.z) < spacing * 0.5)) continue;
          spots.push({ x, z, s, y });
          break;
        }
      }
    }

    if (!spots.length) {
      console.info('No suitable tree spots found on the edge of the plane.');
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

  // Three slightly offset copies look thicker than one 1-pixel line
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

  /* ---------- 6. Thunder sound ---------- */

  let audioCtx = null;
  let thunderFileData = null; // bytes of thunder.mp3, if the file exists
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

  // Must be called from a tap so the browser allows sound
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

  // Used when thunder.mp3 is missing: a short crack followed by a low rumble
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
    src.playbackRate.value = 0.92 + Math.random() * 0.16; // each rumble sounds a little different
    const gain = ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(ctx.currentTime + delaySec);
  }

  /* ---------- 7. Lightning, shake and storm state ---------- */

  // Two quick peaks, then a fade. It never flickers faster than that, and a
  // new flash is not allowed for 1.2 s, so there are never more than 3 flashes
  // per second (the safe limit for people sensitive to flashing light).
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
    const now = performance.now();
    const flashAllowed = now - lastFlashMs > flashCooldownMs;

    if (flashAllowed) {
      lastFlashMs = now;
      flashT = 0;
      stormBoostTimer = 0.65;
      shakeT = 0;
      generateBolt();
    }

    // The rumble arrives a moment after the flash, like real thunder
    playThunder(0.2 + Math.random() * 0.2, flashAllowed ? thunderVolume : thunderVolume * 0.5);
  }

  // Call this from your tap handler (tapping anywhere starts the thunderstorm)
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

  /* ---------- 9. Frame-by-frame update ---------- */

  let prevElapsed = 0;
  function update(elapsedTime) {
    if (disposed) return;
    const delta = Math.min(Math.max(elapsedTime - prevElapsed, 0), 0.05);
    prevElapsed = elapsedTime;

    if (stormBoostTimer > 0) {
      stormBoostTimer = Math.max(0, stormBoostTimer - delta);
    }
    const gust = stormBoostTimer > 0 ? 1.55 : 1.0;

    // Rain streaks, pushed by a slight storm wind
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

    // Storm clouds drift and bob slowly
    clouds.forEach((c) => {
      c.mesh.position.x = c.baseX + Math.sin(elapsedTime * 0.15 + c.phase) * 0.12;
      c.mesh.position.y = c.baseY + Math.sin(elapsedTime * 0.6 + c.phase) * 0.012;
    });

    // Lightning flash
    if (flashT >= 0) {
      flashT += delta;
      if (flashT >= flashDuration) {
        flashT = -1;
        applyFlash(0);
      } else {
        applyFlash(flashEnvelope(flashT));
      }
    }

    // Trees bend in the wind, more during a gust
    if (treeSet) treeSet.apply(elapsedTime, stormBoostTimer > 0 ? 2.6 : 1.4);

    // Light shake of the whole scene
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

    narrationAudio.pause();
    narrationAudio.removeAttribute('src');
    narrationAudio.load();
    if (audioCtx && audioCtx.close) audioCtx.close().catch(() => {});

    // Put the model's materials back the way they were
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
    dispose,
    stopAllAudio: stopNarration,
    audioController: {
      setLanguage,
      playNarration,
      pauseNarration,
      stopNarration,
      getLanguage: () => currentLang
    }
  };
}