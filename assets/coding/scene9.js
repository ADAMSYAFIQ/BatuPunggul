import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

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

function createAudio(url, { volume = 0.7, loop = false } = {}) {
  if (!url) return null;
  const audio = new Audio(encodeURI(url));
  audio.volume = volume;
  audio.loop = loop;
  audio.preload = 'auto';
  audio.addEventListener('error', () => {
    console.warn('[Scene9] Audio failed to load:', audio.src);
  });
  return audio;
}

function createTapHintUI(hintStyle = {}) {
  const existing = document.getElementById('scene9-tap-hint');
  if (existing) existing.remove();

  const host =
    document.getElementById('ar-container') ||
    document.getElementById('viewer-3d-stage') ||
    document.body;

  const hint = document.createElement('div');
  hint.id = 'scene9-tap-hint';
  hint.className = 'scene9-tap-hint';
  hint.textContent = 'Klik / ketik pada watak untuk berlari!';

  Object.assign(
    hint.style,
    {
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
      opacity: '1',
      transition: 'opacity 0.3s ease',
      pointerEvents: 'none',
      boxShadow: '0 6px 20px rgba(0, 0, 0, 0.35)'
    },
    hintStyle
  );

  host.appendChild(hint);
  return hint;
}

// Instanced low-poly trees adapted from Scene 8 (AR-friendly materials)
function createScene9TreeSet(entries, scale = 1) {
  const trunkGeo = new THREE.CylinderGeometry(0.015, 0.024, 0.095, 6);
  trunkGeo.translate(0, 0.0475, 0);

  const lowGeo = new THREE.ConeGeometry(0.105, 0.145, 7);
  lowGeo.translate(0, 0.15, 0);

  const topGeo = new THREE.ConeGeometry(0.078, 0.12, 7);
  topGeo.translate(0, 0.225, 0);

  const trunkMat = new THREE.MeshLambertMaterial({
    color: 0x6b4423,
    side: THREE.DoubleSide
  });

  const leafMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide
  });

  const count = entries.length;
  const trunk = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  const low = new THREE.InstancedMesh(lowGeo, leafMat, count);
  const top = new THREE.InstancedMesh(topGeo, leafMat, count);
  [trunk, low, top].forEach((m) => {
    m.frustumCulled = false;
    m.renderOrder = 5;
  });

  const palette = ['#388e54', '#43a047', '#2e7d32', '#66bb6a'].map((c) => new THREE.Color(c));
  const data = entries.map(({ x, y, z, s = 1 }, i) => {
    const c = palette[i % palette.length];
    low.setColorAt(i, c);
    top.setColorAt(i, c.clone().offsetHSL(0, 0.04, 0.06));
    return {
      x,
      y,
      z,
      s,
      rotY: i * 1.7,
      phase: i * 0.9,
      speed: 0.8 + (i % 3) * 0.25
    };
  });

  if (low.instanceColor) low.instanceColor.needsUpdate = true;
  if (top.instanceColor) top.instanceColor.needsUpdate = true;

  const dummy = new THREE.Object3D();
  function apply(t = 0) {
    data.forEach((tr, i) => {
      dummy.position.set(tr.x, tr.y, tr.z);
      dummy.rotation.set(
        Math.cos(t * tr.speed * 0.7 + tr.phase) * 0.015,
        tr.rotY,
        Math.sin(t * tr.speed + tr.phase) * 0.025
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

  apply(0);

  const treeGroup = new THREE.Group();
  treeGroup.name = 'Scene9Trees';
  treeGroup.add(trunk, low, top);

  return {
    group: treeGroup,
    apply,
    dispose() {
      trunkGeo.dispose();
      lowGeo.dispose();
      topGeo.dispose();
      trunkMat.dispose();
      leafMat.dispose();
    }
  };
}

export function setupScene9(options = {}) {
  const {
    modelPath = './assets/models/scene9.glb',
    groundY = 0,
    runDirection = [1, 0, 0],
    dogChickenSpeed = 0.85,
    runAnimTimeScale = 1.85,
    maxTravelDistance = null,
    runKeywords = [
      'canine_000002',
      'bird_000005',
      'run',
      'running',
      'gallop',
      'sprint',
      'trot',
      'dash',
      'hop',
      'flap',
      'flee',
      'escape',
      'walk',
      'chase',
      'scurry'
    ],
    idleKeywords = ['dle', 'idle', 'sit', 'stand', 'rest', 'sleep'],
    dogChickenKeywords = [
      'dog',
      'puppy',
      'hound',
      'anjing',
      'canine',
      'armature003',
      'armature002',
      'chicken',
      'hen',
      'rooster',
      'chick',
      'ayam',
      'bird'
    ],
    showHint = true,
    hintColor = 0xffc857,
    hintSize = 0.14,
    hintHeight = 0.04,
    rainCount = 260,
    rainHeightOffset = 0.02,
    rainExtraHeight = 0.85,
    treeCount = 5,
    treeScale = 1.2,
    rainAudioPath = './assets/audio/rain.mp3',
    rainVolume = 0.45,
    runAudioPath = './assets/audio/run.mp3',
    runVolume = 0.75,
    hintStyle = {},
    initialLang = 'murut',
    onRunToggle = null,
    onAudioStateChange = null
  } = options;

  let disposed = false;
  let isRunning = false;
  let mixer = null;
  let loopDistance = typeof maxTravelDistance === 'number' ? maxTravelDistance : 0.6;
  let surfaceY = groundY;
  let treeSet = null;

  const group = new THREE.Group();
  const contentRoot = new THREE.Group();
  group.add(contentRoot);

  const hintEl = createTapHintUI(hintStyle);

  function updateHintVisibility() {
    if (!hintEl || disposed) return;
    hintEl.style.opacity = isRunning ? '0' : '1';
  }

  const moveDir = new THREE.Vector3(...runDirection);
  if (moveDir.lengthSq() === 0) moveDir.set(1, 0, 0);
  moveDir.normalize();

  const runActions = [];
  const idleActions = [];
  const hitMeshes = [];
  const dogChickenEntries = [];

  const ringAnchor = new THREE.Vector3(0, groundY + hintHeight, 0);
  let hintVisible = !!showHint;
  let rippleT = -1;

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
  hintSprite.visible = hintVisible;
  hintSprite.position.copy(ringAnchor);
  contentRoot.add(hintSprite);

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
  rippleSprite.position.copy(ringAnchor);
  contentRoot.add(rippleSprite);

  function triggerRipple() {
    if (!showHint) return;
    rippleT = 0;
    rippleSprite.position.copy(ringAnchor);
    rippleSprite.visible = true;
  }

  const bounds = {
    minX: -0.45,
    maxX: 0.45,
    minZ: -0.45,
    maxZ: 0.45,
    minY: groundY + rainHeightOffset,
    maxY: groundY + rainHeightOffset + 0.9
  };

  /* ---------- Rain (Scene 8 LineSegments style, clamped to terrain) ---------- */
  const rainHeads = new Float32Array(rainCount * 3);
  const rainSpeeds = new Float32Array(rainCount);
  const rainPositions = new Float32Array(rainCount * 6);

  const rainVx = -0.14;
  const rainVy = -1.65;
  const rainVz = 0.06;

  function spawnDrop(i, randomHeight = false) {
    rainHeads[i * 3] = bounds.minX + Math.random() * (bounds.maxX - bounds.minX);
    rainHeads[i * 3 + 1] = randomHeight
      ? bounds.minY + Math.random() * (bounds.maxY - bounds.minY)
      : bounds.maxY;
    rainHeads[i * 3 + 2] = bounds.minZ + Math.random() * (bounds.maxZ - bounds.minZ);
  }

  function resetRain() {
    for (let i = 0; i < rainCount; i++) {
      spawnDrop(i, true);
      rainSpeeds[i] = 0.85 + Math.random() * 0.35;
    }
  }
  resetRain();

  const rainGeo = new THREE.BufferGeometry();
  const rainPosAttr = new THREE.BufferAttribute(rainPositions, 3);
  rainGeo.setAttribute('position', rainPosAttr);

  const rainMat = new THREE.LineBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.72,
    depthWrite: false
  });

  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  rainLines.renderOrder = 15;
  contentRoot.add(rainLines);

  /* ---------- Ground Raycast Tree Placement with Guaranteed Fallback ---------- */
  const groundRay = new THREE.Raycaster();
  const rayOrigin = new THREE.Vector3();
  const rayDown = new THREE.Vector3(0, -1, 0);

  function isCharacterMesh(obj) {
    let cur = obj;
    while (cur) {
      const name = (cur.name || '').toLowerCase();
      if (
        name.includes('char') ||
        name.includes('person') ||
        name.includes('man') ||
        name.includes('woman') ||
        name.includes('human') ||
        name.includes('armature') ||
        dogChickenKeywords.some((k) => name.includes(k))
      ) {
        return true;
      }
      cur = cur.parent;
    }
    return false;
  }

  function buildTreesForModel(root) {
    if (treeSet) {
      contentRoot.remove(treeSet.group);
      treeSet.dispose();
      treeSet = null;
    }

    contentRoot.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    if (box.isEmpty()) return;

    const min = contentRoot.worldToLocal(box.min.clone());
    const max = contentRoot.worldToLocal(box.max.clone());
    const w = max.x - min.x;
    const d = max.z - min.z;
    if (!(w > 0) || !(d > 0)) return;

    const groundCandidates = [];
    root.traverse((obj) => {
      if (obj.isMesh && !isCharacterMesh(obj)) {
        groundCandidates.push(obj);
      }
    });
    const rayTargets = groundCandidates.length > 0 ? groundCandidates : [root];

    const topY = max.y + 5;
    function castGroundY(x, z) {
      rayOrigin.set(x, topY, z);
      contentRoot.localToWorld(rayOrigin);
      groundRay.set(rayOrigin, rayDown);
      const hits = groundRay.intersectObjects(rayTargets, true);
      if (!hits.length) return null;
      return contentRoot.worldToLocal(hits[0].point.clone()).y;
    }

    const insetX = w * 0.14;
    const insetZ = d * 0.14;
    const x0 = min.x + insetX;
    const x1 = max.x - insetX;
    const z0 = min.z + insetZ;
    const z1 = max.z - insetZ;
    const rw = Math.max(0.05, x1 - x0);
    const rd = Math.max(0.05, z1 - z0);
    const perimeter = 2 * (rw + rd);
    const count = Math.max(1, treeCount);
    const spacing = perimeter / count;

    const ringPoint = (dist) => {
      const t = ((dist % perimeter) + perimeter) % perimeter;
      if (t < rw) return [x0 + t, z0];
      if (t < rw + rd) return [x1, z0 + (t - rw)];
      if (t < 2 * rw + rd) return [x1 - (t - rw - rd), z1];
      return [x0, z1 - (t - 2 * rw - rd)];
    };

    const rawPoints = [];
    const hitHeights = [];
    for (let i = 0; i < count; i++) {
      const [px, pz] = ringPoint((i + 0.5) * spacing);
      const hitY = castGroundY(px, pz);
      if (typeof hitY === 'number') hitHeights.push(hitY);
      rawPoints.push({
        x: px,
        z: pz,
        hitY,
        s: 0.9 + ((i * 7) % 4) * 0.08
      });
    }

    const fallbackY =
      hitHeights.length > 0
        ? hitHeights.reduce((a, b) => a + b, 0) / hitHeights.length
        : Math.max(min.y, groundY);

    const entries = rawPoints.map((pt) => ({
      x: pt.x,
      y: (typeof pt.hitY === 'number' ? pt.hitY : fallbackY) + 0.002,
      z: pt.z,
      s: pt.s
    }));

    if (entries.length > 0) {
      const unitScale = Math.max(0.65, Math.min(w, d) / 1.05) * treeScale;
      treeSet = createScene9TreeSet(entries, unitScale);
      contentRoot.add(treeSet.group);
      console.log('[Scene9] Trees placed:', entries.length, 'fallbackY:', fallbackY);
    }
  }

  function fitBoundsAndTravelLimit(obj) {
    contentRoot.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return;

    const min = contentRoot.worldToLocal(box.min.clone());
    const max = contentRoot.worldToLocal(box.max.clone());
    const size = new THREE.Vector3(
      Math.max(0.1, max.x - min.x),
      Math.max(0.1, max.y - min.y),
      Math.max(0.1, max.z - min.z)
    );

    surfaceY = min.y;
    buildTreesForModel(obj);

    if (dogChickenEntries.length > 0) {
      const avg = new THREE.Vector3();
      for (const entry of dogChickenEntries) {
        const localPos = contentRoot.worldToLocal(
          entry.obj.getWorldPosition(new THREE.Vector3())
        );
        avg.add(localPos);
      }
      avg.divideScalar(dogChickenEntries.length);
      ringAnchor.set(avg.x, avg.y + hintHeight, avg.z);
    } else {
      ringAnchor.set((min.x + max.x) * 0.5, max.y * 0.1 + hintHeight, (min.z + max.z) * 0.5);
    }
    hintSprite.position.copy(ringAnchor);
    rippleSprite.position.copy(ringAnchor);

    if (typeof maxTravelDistance !== 'number') {
      const spanAlongDir =
        Math.abs(moveDir.x) * size.x + Math.abs(moveDir.z) * size.z;
      loopDistance = Math.max(0.25, spanAlongDir * 0.45);
    }

    const cx = (min.x + max.x) * 0.5;
    const cz = (min.z + max.z) * 0.5;
    const w = Math.max(0.35, size.x * 0.92);
    const d = Math.max(0.35, size.z * 0.92);
    const h = Math.max(0.65, size.y * 1.15 + rainExtraHeight);

    bounds.minX = cx - w * 0.5;
    bounds.maxX = cx + w * 0.5;
    bounds.minZ = cz - d * 0.5;
    bounds.maxZ = cz + d * 0.5;
    bounds.minY = Math.min(surfaceY, groundY) + rainHeightOffset;
    bounds.maxY = bounds.minY + h;

    resetRain();
  }

  /* ---------- Audio ---------- */
  const rainAudio = createAudio(rainAudioPath, { volume: rainVolume, loop: true });
  const runAudio = createAudio(runAudioPath, { volume: runVolume, loop: true });

  const narrationMap = {
    murut: './assets/audio/murut/AR page 9 murut.mpeg',
    bm: './assets/audio/malay/AR page 9 malay.mp3',
    eng: './assets/audio/eng/AR page 9 eng.mp3'
  };
  let currentLang = narrationMap[initialLang] ? initialLang : 'murut';
  const narrationAudio = createAudio(narrationMap[currentLang], { volume: 0.9, loop: false });

  function notifyAudio(state) {
    if (typeof onAudioStateChange === 'function') {
      onAudioStateChange({ lang: currentLang, state });
    }
  }

  if (narrationAudio) {
    narrationAudio.addEventListener('play', () => notifyAudio('playing'));
    narrationAudio.addEventListener('pause', () => notifyAudio('paused'));
    narrationAudio.addEventListener('ended', () => notifyAudio('ended'));
  }

  function playRainAudio() {
    if (rainAudio && !disposed && rainAudio.paused) {
      rainAudio.play().catch(() => {});
    }
  }

  function playRunAudio() {
    if (!runAudio || disposed) return;
    runAudio.currentTime = 0;
    runAudio.play().catch(() => {});
  }

  function stopRunAudio() {
    if (!runAudio) return;
    runAudio.pause();
    runAudio.currentTime = 0;
  }

  function stopAllAudio() {
    stopRunAudio();
    if (rainAudio) {
      rainAudio.pause();
      rainAudio.currentTime = 0;
    }
    if (narrationAudio) {
      narrationAudio.pause();
      narrationAudio.currentTime = 0;
    }
    notifyAudio('stopped');
  }

  /* ---------- Animations & Dog/Chicken Detection ---------- */
  function setActionActive(action, active, timeScale = 1) {
    if (active) {
      action.enabled = true;
      action.setEffectiveWeight(1);
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.clampWhenFinished = false;
      action.paused = false;
      action.timeScale = timeScale;
      if (!action.isRunning()) {
        action.reset().play();
      }
    } else {
      action.stop();
      action.setEffectiveWeight(0);
      action.enabled = false;
    }
  }

  function syncAnimations() {
    if (!mixer) return;
    if (isRunning && runActions.length > 0) {
      idleActions.forEach((a) => setActionActive(a, false));
      runActions.forEach((a) => setActionActive(a, true, runAnimTimeScale));
    } else {
      runActions.forEach((a) => setActionActive(a, false));
      idleActions.forEach((a) => setActionActive(a, true, 1.0));
    }
  }

  function isDogOrChicken(obj) {
    let cur = obj;
    while (cur) {
      const name = (cur.name || '').toLowerCase();
      if (dogChickenKeywords.some((k) => name.includes(k))) return true;
      cur = cur.parent;
    }
    return false;
  }

  function resetDogChickenToStart() {
    for (const entry of dogChickenEntries) {
      entry.obj.position.copy(entry.startPos);
      entry.distance = 0;
    }
  }

  function collectTargets(root) {
    hitMeshes.length = 0;
    dogChickenEntries.length = 0;
    const seenRoots = new Set();

    root.traverse((obj) => {
      if (obj.isMesh || obj.isSkinnedMesh) {
        hitMeshes.push(obj);
      }
      if (isDogOrChicken(obj)) {
        let top = obj;
        while (top.parent && top.parent !== root) {
          top = top.parent;
        }
        if (!seenRoots.has(top.uuid)) {
          seenRoots.add(top.uuid);
          dogChickenEntries.push({
            obj: top,
            startPos: top.position.clone(),
            distance: 0
          });
        }
      }
    });
  }

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.load(
    modelPath,
    (gltf) => {
      if (disposed) return;

      contentRoot.add(gltf.scene);
      group.updateMatrixWorld(true);
      collectTargets(gltf.scene);
      fitBoundsAndTravelLimit(gltf.scene);

      runActions.length = 0;
      idleActions.length = 0;

      const clips = gltf.animations || [];
      if (clips.length > 0) {
        mixer = new THREE.AnimationMixer(gltf.scene);

        clips.forEach((clip) => {
          const name = (clip.name || '').toLowerCase();
          const action = mixer.clipAction(clip);

          if (runKeywords.some((k) => name.includes(k.toLowerCase()))) {
            runActions.push(action);
          } else if (idleKeywords.some((k) => name.includes(k.toLowerCase()))) {
            idleActions.push(action);
          }
        });

        isRunning = false;
        syncAnimations();
        updateHintVisibility();
        mixer.update(0);
      }

      console.log('[Scene9] Clips:', clips.map((c) => c.name || '(unnamed)'));
      console.log(
        '[Scene9] Dog/Chicken roots:',
        dogChickenEntries.map((e) => e.obj.name || '(unnamed)')
      );
      console.log('[Scene9] Loop distance:', loopDistance);
    },
    undefined,
    (err) => console.error('[Scene9] GLB load error:', err)
  );

  function toggleRun(force = null) {
    if (disposed) return;
    isRunning = typeof force === 'boolean' ? force : !isRunning;
    hintVisible = showHint && !isRunning;
    triggerRipple();
    playRainAudio();

    if (isRunning) {
      playRunAudio();
    } else {
      stopRunAudio();
    }

    syncAnimations();
    updateHintVisibility();
    if (typeof onRunToggle === 'function') {
      onRunToggle(isRunning);
    }
  }

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  function handleTap(clientX, clientY, camera, domElement) {
    if (!camera || !domElement || hitMeshes.length === 0) return 'none';
    const rect = domElement.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(hitMeshes, true);
    if (hits.length > 0) {
      toggleRun();
      return 'character';
    }
    return 'none';
  }

  let lastTime = 0;
  function update(elapsedTime = 0) {
    if (disposed) return;
    const dt = Math.min(Math.max(elapsedTime - lastTime, 0), 0.05);
    lastTime = elapsedTime;

    if (mixer) {
      mixer.update(dt);
    }

    if (treeSet) {
      treeSet.apply(elapsedTime);
    }

    hintSprite.visible = hintVisible;
    if (hintVisible) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedTime * 3);
      const s = hintSize * (0.85 + 0.25 * pulse);
      hintSprite.scale.set(s, s, 1);
      hintSprite.position.copy(ringAnchor);
      hintMat.opacity = 0.5 + 0.4 * pulse;
    }

    if (rippleT >= 0) {
      rippleT += dt;
      const p = Math.min(1, rippleT / 0.6);
      const s = hintSize * (0.8 + 1.8 * p);
      rippleSprite.scale.set(s, s, 1);
      rippleSprite.position.copy(ringAnchor);
      rippleMat.opacity = (1 - p) * 0.8;
      if (p >= 1) {
        rippleT = -1;
        rippleSprite.visible = false;
      }
    }

    for (let i = 0; i < rainCount; i++) {
      const k = i * 3;
      const spd = rainSpeeds[i];
      let x = rainHeads[k] + rainVx * spd * dt;
      let y = rainHeads[k + 1] + rainVy * spd * dt;
      let z = rainHeads[k + 2] + rainVz * spd * dt;

      if (y < bounds.minY || x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) {
        spawnDrop(i, false);
        x = rainHeads[k];
        y = rainHeads[k + 1];
        z = rainHeads[k + 2];
      } else {
        rainHeads[k] = x;
        rainHeads[k + 1] = y;
        rainHeads[k + 2] = z;
      }

      const j = i * 6;
      rainPositions[j] = x;
      rainPositions[j + 1] = y;
      rainPositions[j + 2] = z;
      rainPositions[j + 3] = x - rainVx * 0.04;
      rainPositions[j + 4] = y - rainVy * 0.04;
      rainPositions[j + 5] = z - rainVz * 0.04;
    }
    rainPosAttr.needsUpdate = true;

    if (isRunning && dogChickenSpeed > 0 && loopDistance > 0) {
      for (const entry of dogChickenEntries) {
        const step = dogChickenSpeed * dt;
        entry.distance += step;

        if (entry.distance >= loopDistance) {
          entry.obj.position.copy(entry.startPos);
          entry.distance = 0;
        } else {
          entry.obj.position.x += moveDir.x * step;
          entry.obj.position.z += moveDir.z * step;
        }
      }
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopAllAudio();

    if (hintEl && hintEl.parentNode) {
      hintEl.parentNode.removeChild(hintEl);
    }

    if (treeSet) {
      contentRoot.remove(treeSet.group);
      treeSet.dispose();
      treeSet = null;
    }

    contentRoot.remove(hintSprite, rippleSprite);
    hintMat.dispose();
    rippleMat.dispose();
    ringTex.dispose();

    contentRoot.remove(rainLines);
    rainGeo.dispose();
    rainMat.dispose();

    contentRoot.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      mats.forEach((m) => m && m.dispose && m.dispose());
    });
  }

  return {
    group,
    update,
    toggleRun,
    resetDogChickenToStart,
    handleTap,
    stopAllAudio,
    dispose,
    audioController: {
      setLanguage(lang, autoPlay = false) {
        if (!narrationMap[lang] || !narrationAudio) return;
        currentLang = lang;
        narrationAudio.pause();
        narrationAudio.src = encodeURI(narrationMap[currentLang]);
        narrationAudio.currentTime = 0;
        notifyAudio('ready');
        if (autoPlay) narrationAudio.play().catch(() => {});
      },
      playNarration: () => narrationAudio?.play().catch(() => {}),
      pauseNarration: () => narrationAudio?.pause(),
      stopNarration: () => {
        if (!narrationAudio) return;
        narrationAudio.pause();
        narrationAudio.currentTime = 0;
        notifyAudio('stopped');
      },
      getLanguage: () => currentLang
    }
  };
}
