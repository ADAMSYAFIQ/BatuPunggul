import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function rgb(hex) {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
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

// White ring used for the "tap here" circle hint and the tap ripple
function createRingTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.beginPath();
  ctx.arc(64, 64, 50, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 10;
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

const TAP_HINT_TEXT = {
  murut: 'Ketuk Aki atau Batu Punggul!',
  bm: 'Ketuk Aki atau Batu Punggul!',
  eng: 'Tap Aki or Batu Punggul!'
};

const MORAL_LINES = {
  murut: {
    aki: 'Dengari nasihat & hormati alam sekitar.',
    monument: 'Jangan menyakiti haiwan, hormatilah alam!'
  },
  bm: {
    aki: 'Dengar nasihat & berfikir sebelum bertindak.',
    monument: 'Jangan menyakiti haiwan, hormatilah alam!'
  },
  eng: {
    aki: 'Listen to wise advice & think before acting.',
    monument: 'Do not harm animals; respect nature!'
  }
};

export function setupScene12(options = {}) {
  const {
    modelPath = './assets/models/scene12.glb',
    forestAudioPath = './assets/audio/forest.mp3',
    forestVolume = 0.25,
    autoPlayForest = true,
    cacheBust = false,
    monumentKeyword = 'monument',
    monumentPos = [0, 0.03, 0],
    akiKeywords = ['aki', 'solongan'],
    dogKeywords = ['dog', 'canine', 'hound', 'puppy'],
    dogSitKeywords = ['sit'],
    dogSitClipName = null,
    akiIdleClipName = null,
    akiTalkClipName = null,
    idleClipNames = [],
    initialLang = 'murut',
    showHint = true,
    hintColor = 0xffc857,
    showMoralOnTap = true,
    moralDurationMs = 3500,
    mistCount = 140,
    mistSize = 0.26,
    mistColorHex = 0xd3d6e6,
    mistOpacity = 1,
    birdCount = 4,
    monumentHighlight = 0.3,
    onAudioStateChange = null,
    onInteractionToggle = null,
    onAkiTalkToggle = null
  } = options;

  let disposed = false;

  const group = new THREE.Group();
  const sceneHolder = new THREE.Group();
  group.add(sceneHolder);

  let mixer = null;
  let sceneRoot = null;
  const dogSitActions = [];
  const otherIdleActions = [];
  const akiIdleActions = [];
  const akiTalkActions = [];

  let isAkiTalking = false;
  let monumentPulseTimer = 0;
  let monumentPulseTotal = 1;
  let scatterTimer = 0;

  const centerPos = new THREE.Vector3(...monumentPos);
  const monumentSpot = new THREE.Vector3(0, 1, 0);
  let monumentTarget = null;
  const monumentMats = [];
  const akiTargets = [];
  const allInteractiveMeshes = [];
  const characterRoots = [];

  const area = { minX: -0.9, maxX: 0.9, minZ: -0.9, maxZ: 0.9, minY: 0.33, maxY: 1.6, size: 1.8 };

  /* ---------- Top-center hint & moral message pill ---------- */

  let badgeEl = null;
  let moralHideTimer = null;
  let showingMoral = false;
  let lastMoralKind = 'monument';

  function ensureBadgeEl() {
    if (!showHint || typeof document === 'undefined') return null;
    if (badgeEl) return badgeEl;
    const host =
      document.getElementById('ar-container') ||
      document.getElementById('viewer-3d-stage') ||
      document.body;
    badgeEl = document.createElement('div');
    badgeEl.className = 'scene12-hint-badge';
    Object.assign(badgeEl.style, {
      position: 'fixed',
      top: '76px',
      left: '50%',
      transform: 'translateX(-50%)',
      maxWidth: 'min(90vw, 420px)',
      padding: '8px 16px',
      borderRadius: '999px',
      background: 'rgba(20, 28, 24, 0.92)',
      border: '1.5px solid #ffc857',
      color: '#f7fee7',
      fontFamily: 'sans-serif',
      fontSize: '13px',
      fontWeight: '700',
      lineHeight: '1.3',
      textAlign: 'center',
      zIndex: '35',
      pointerEvents: 'none',
      opacity: '1',
      display: 'block',
      transition: 'opacity 0.25s ease, border-color 0.25s ease',
      boxShadow: '0 6px 18px rgba(0, 0, 0, 0.35)'
    });
    host.appendChild(badgeEl);
    return badgeEl;
  }

  function getTapHintText(lang) {
    return TAP_HINT_TEXT[lang] || TAP_HINT_TEXT.bm || TAP_HINT_TEXT.eng;
  }

  function getMoralText(kind, lang) {
    const bucket = MORAL_LINES[lang] || MORAL_LINES.bm || MORAL_LINES.eng;
    return bucket[kind] || bucket.monument;
  }

  function refreshBadgeText() {
    const el = ensureBadgeEl();
    if (!el || disposed) return;
    if (showingMoral && showMoralOnTap) {
      el.textContent = getMoralText(lastMoralKind, currentLang);
      el.style.borderColor = 'rgba(190, 242, 100, 0.85)';
    } else {
      el.textContent = getTapHintText(currentLang);
      el.style.borderColor = '#ffc857';
    }
    el.style.display = 'block';
    el.style.opacity = '1';
  }

  function triggerMoralMessage(kind = lastMoralKind) {
    if (disposed) return;
    lastMoralKind = kind;
    if (!showMoralOnTap) {
      const el = ensureBadgeEl();
      if (el) el.style.display = 'none';
      return;
    }
    showingMoral = true;
    refreshBadgeText();
    if (moralHideTimer) clearTimeout(moralHideTimer);
    moralHideTimer = setTimeout(() => {
      if (disposed) return;
      showingMoral = false;
      const el = ensureBadgeEl();
      if (el) el.style.display = 'none';
    }, moralDurationMs);
  }

  /* ---------- 3D circle hint rings & tap ripple ---------- */

  const ringTex = createRingTexture();
  const hintRings = [];
  let circleHintVisible = !!showHint;

  function clearCircleHintRings() {
    hintRings.forEach((h) => {
      group.remove(h.sprite);
      group.remove(h.ripple);
      h.mat.dispose();
      h.rippleMat.dispose();
    });
    hintRings.length = 0;
  }

  function addHintRingAt(x, y, z, idx) {
    const color = new THREE.Color(hintColor);

    const mat = new THREE.SpriteMaterial({
      map: ringTex,
      color,
      transparent: true,
      depthTest: false,
      depthWrite: false
    });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 10;
    sprite.visible = circleHintVisible;
    group.add(sprite);

    const rippleMat = new THREE.SpriteMaterial({
      map: ringTex,
      color,
      transparent: true,
      depthTest: false,
      depthWrite: false
    });
    const ripple = new THREE.Sprite(rippleMat);
    ripple.renderOrder = 11;
    ripple.visible = false;
    group.add(ripple);

    hintRings.push({
      sprite,
      mat,
      ripple,
      rippleMat,
      rippleT: -1,
      x,
      y,
      z,
      phase: idx * 0.9
    });
  }

  function buildCircleHintRings() {
    clearCircleHintRings();
    if (!showHint) return;
    group.updateMatrixWorld(true);
    let idx = 0;

    if (akiTargets.length > 0) {
      const akiBox = new THREE.Box3();
      akiTargets.forEach((m) => akiBox.expandByObject(m));
      if (!akiBox.isEmpty()) {
        const c = akiBox.getCenter(new THREE.Vector3());
        const top = new THREE.Vector3(c.x, akiBox.max.y, c.z);
        group.worldToLocal(top);
        addHintRingAt(top.x, top.y + 0.08, top.z, idx++);
      }
    }

    if (monumentTarget) {
      addHintRingAt(monumentSpot.x, monumentSpot.y + 0.08, monumentSpot.z, idx++);
    }

    if (hintRings.length === 0) {
      addHintRingAt(centerPos.x, centerPos.y + 0.25, centerPos.z, 0);
    }
  }

  function triggerCircleRipple() {
    circleHintVisible = false;
    hintRings.forEach((h) => {
      h.sprite.visible = false;
      h.rippleT = 0;
      h.ripple.visible = true;
    });
  }

  /* ---------- Morning mist ---------- */

  const fogTexture = createFogTexture();
  const mistCol = rgb(mistColorHex);
  const mistPositions = new Float32Array(mistCount * 3);
  const mistColors = new Float32Array(mistCount * 4);
  const mistSeeds = new Float32Array(mistCount);
  const mistH = new Float32Array(mistCount);
  for (let i = 0; i < mistCount; i++) {
    mistSeeds[i] = Math.random() * Math.PI * 2;
    mistH[i] = Math.pow(Math.random(), 1.6);
    mistColors[i * 4] = mistCol[0];
    mistColors[i * 4 + 1] = mistCol[1];
    mistColors[i * 4 + 2] = mistCol[2];
    mistColors[i * 4 + 3] = 0;
  }

  function placeMist() {
    for (let i = 0; i < mistCount; i++) {
      mistPositions[i * 3] = area.minX + Math.random() * (area.maxX - area.minX);
      mistPositions[i * 3 + 2] = area.minZ + Math.random() * (area.maxZ - area.minZ);
      mistPositions[i * 3 + 1] = area.minY + mistH[i] * 0.3 * (area.maxY - area.minY);
    }
  }
  placeMist();

  const mistGeo = new THREE.BufferGeometry();
  const mistPosAttr = new THREE.BufferAttribute(mistPositions, 3);
  const mistColAttr = new THREE.BufferAttribute(mistColors, 4);
  mistGeo.setAttribute('position', mistPosAttr);
  mistGeo.setAttribute('color', mistColAttr);
  const mistMat = new THREE.PointsMaterial({
    map: fogTexture,
    size: mistSize * area.size,
    sizeAttenuation: true,
    transparent: true,
    vertexColors: true,
    depthWrite: false
  });
  mistMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <logdepthbuf_vertex>',
      'gl_PointSize = min(gl_PointSize, 256.0);\n#include <logdepthbuf_vertex>'
    );
  };
  const mistPoints = new THREE.Points(mistGeo, mistMat);
  mistPoints.frustumCulled = false;
  group.add(mistPoints);

  /* ---------- Birds circling above the monument ---------- */

  const birds = [];
  for (let i = 0; i < birdCount; i++) {
    const bird = createBird();
    group.add(bird);
    birds.push({
      bird,
      angle: (i / Math.max(1, birdCount)) * Math.PI * 2,
      speed: 0.3 + i * 0.05,
      radius: 0.3 + (i % 3) * 0.1,
      height: 0.15 + i * 0.05,
      flap: 8 + i,
      phase: i * 1.3
    });
  }

  function fitToModel(root) {
    group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    if (box.isEmpty()) return;
    const a = group.worldToLocal(box.min.clone());
    const b = group.worldToLocal(box.max.clone());
    area.minX = Math.min(a.x, b.x);
    area.maxX = Math.max(a.x, b.x);
    area.minZ = Math.min(a.z, b.z);
    area.maxZ = Math.max(a.z, b.z);
    area.minY = Math.min(a.y, b.y) + 0.02;
    area.maxY = Math.max(a.y, b.y);
    area.size = Math.max(area.maxX - area.minX, area.maxZ - area.minZ);
    mistMat.size = mistSize * area.size;
    birds.forEach((bd) => bd.bird.scale.setScalar(area.size / 1.8));
    placeMist();
  }

  /* ---------- Animation ---------- */

  function activateLoop(act, timeScale = 1.0) {
    act.enabled = true;
    act.setEffectiveWeight(1);
    act.setLoop(THREE.LoopRepeat, Infinity);
    act.clampWhenFinished = false;
    act.paused = false;
    act.timeScale = timeScale;
    act.reset().play();
  }

  function activateSit(act) {
    act.enabled = true;
    act.setEffectiveWeight(1);
    act.setLoop(THREE.LoopRepeat, Infinity);
    act.clampWhenFinished = false;
    act.paused = false;
    act.timeScale = 1.0;
    act.reset().play();
  }

  function deactivateAction(act) {
    act.stop();
    act.setEffectiveWeight(0);
    act.enabled = false;
  }

  function applyPoseState() {
    if (!mixer) return;

    dogSitActions.forEach((act) => activateSit(act));
    otherIdleActions.forEach((act) => activateLoop(act, 1.0));

    if (isAkiTalking && akiTalkActions.length > 0) {
      akiIdleActions.forEach((act) => deactivateAction(act));
      akiTalkActions.forEach((act) => activateLoop(act, 1.0));
    } else {
      akiTalkActions.forEach((act) => deactivateAction(act));
      akiIdleActions.forEach((act) => activateLoop(act, 1.0));
    }
  }

  const normalizedAkiKeywords = (akiKeywords || []).map((k) => k.toLowerCase());
  const normalizedDogKeywords = (dogKeywords || []).map((k) => k.toLowerCase());
  const normalizedSitKeywords = (dogSitKeywords || ['sit']).map((k) => k.toLowerCase());
  const nonDogCharacterKeywords = ['villager', 'boy', 'girl', 'magun', 'chicken', 'bird'];

  function isAkiObject(obj) {
    let curr = obj;
    while (curr) {
      const n = (curr.name || '').toLowerCase();
      if (normalizedAkiKeywords.some((kw) => n.includes(kw))) {
        return true;
      }
      curr = curr.parent;
    }
    return false;
  }

  function findTallestObject(root) {
    let kids = root.children.slice();
    while (kids.length === 1 && kids[0].children.length) kids = kids[0].children.slice();
    let best = null;
    let bestHeight = 0;
    kids.forEach((k) => {
      let hasSkin = false;
      let hasMesh = false;
      k.traverse((o) => {
        if (o.isSkinnedMesh) hasSkin = true;
        if (o.isMesh) hasMesh = true;
      });
      if (hasSkin || !hasMesh) return;
      const box = new THREE.Box3().setFromObject(k);
      if (box.isEmpty()) return;
      const size = box.getSize(new THREE.Vector3());
      const flat = size.y < 0.4 * Math.max(size.x, size.z);
      if (!flat && size.y > bestHeight) {
        bestHeight = size.y;
        best = k;
      }
    });
    return best;
  }

  function collectTargets(root) {
    akiTargets.length = 0;
    allInteractiveMeshes.length = 0;
    characterRoots.length = 0;
    monumentTarget = null;

    const seenRoots = new Set();
    const namedNodes = [];

    root.traverse((obj) => {
      const name = (obj.name || '').toLowerCase();
      if (obj.name) {
        namedNodes.push(obj.name);
      }

      if (
        !monumentTarget &&
        (name.includes(monumentKeyword.toLowerCase()) ||
          name.includes('batu') ||
          name.includes('punggul') ||
          name.includes('rock') ||
          name.includes('stone'))
      ) {
        monumentTarget = obj;
      }

      if (obj.isMesh || obj.isSkinnedMesh) {
        allInteractiveMeshes.push(obj);
        if (isAkiObject(obj)) {
          akiTargets.push(obj);
        }
      }

      if (obj.isSkinnedMesh) {
        const charRoot = obj.skeleton?.bones?.[0]?.parent || obj.parent || obj;
        if (charRoot && !seenRoots.has(charRoot.uuid)) {
          seenRoots.add(charRoot.uuid);
          characterRoots.push({
            obj: charRoot,
            basePos: charRoot.position.clone(),
            baseRot: charRoot.rotation.clone(),
            phase: characterRoots.length * 1.3
          });
        }
      }
    });

    if (!monumentTarget) {
      monumentTarget = findTallestObject(root);
      if (monumentTarget) {
        console.log('[Scene12] Monument found by size:', monumentTarget.name || '(unnamed)');
      }
    }

    monumentMats.length = 0;
    if (monumentTarget) {
      const box = new THREE.Box3().setFromObject(monumentTarget);
      if (!box.isEmpty()) {
        box.getCenter(centerPos);
        monumentSpot.set(centerPos.x, box.max.y, centerPos.z);
        group.updateMatrixWorld(true);
        group.worldToLocal(centerPos);
        group.worldToLocal(monumentSpot);
      }
      monumentTarget.traverse((o) => {
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        mats.forEach((m) => {
          if (m && m.emissiveMap) monumentMats.push({ mat: m, base: m.emissiveIntensity });
        });
      });
    }

    if (akiTargets.length === 0) {
      console.warn('[Scene12] No Aki meshes matched keywords:', akiKeywords);
      console.log('[Scene12] Named nodes in GLB:', namedNodes.slice(0, 40));
    }
  }

  function inspectClipTracks(clip) {
    const targets = new Set();
    (clip.tracks || []).forEach((tr) => {
      const nodeName = (tr.name || '').split('.')[0];
      if (nodeName) targets.add(nodeName);
    });
    return Array.from(targets).slice(0, 10);
  }

  function clipHasTrackPrefix(clip, keywords) {
    return (clip.tracks || []).some((tr) => {
      const nodeName = (tr.name || '').split('.')[0].toLowerCase();
      return keywords.some((kw) => nodeName.includes(kw));
    });
  }

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  const resolvedModelPath = cacheBust
    ? `${modelPath}${modelPath.includes('?') ? '&' : '?'}v=${Date.now()}`
    : modelPath;

  loader.load(
    resolvedModelPath,
    (gltf) => {
      if (disposed) {
        gltf.scene.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
        });
        return;
      }
      sceneRoot = gltf.scene;
      sceneHolder.add(gltf.scene);
      sceneHolder.updateMatrixWorld(true);

      collectTargets(gltf.scene);
      fitToModel(gltf.scene);
      buildCircleHintRings();

      console.log(
        '[Scene12] Animations in GLB:',
        (gltf.animations || []).map((c) => c.name || '(unnamed)')
      );
      console.log(
        '[Scene12] Clip track targets:',
        (gltf.animations || []).map((c) => ({
          clip: c.name || '(unnamed)',
          tracksSample: inspectClipTracks(c)
        }))
      );
      console.log(
        '[Scene12] Aki raycast targets count:',
        akiTargets.length,
        akiTargets.map((o) => o.name)
      );

      dogSitActions.length = 0;
      otherIdleActions.length = 0;
      akiIdleActions.length = 0;
      akiTalkActions.length = 0;

      if (gltf.animations && gltf.animations.length > 0) {
        mixer = new THREE.AnimationMixer(gltf.scene);
        mixer.stopAllAction();

        const explicitIdleSet = new Set(
          (idleClipNames || []).map((s) => s.toLowerCase())
        );

        gltf.animations.forEach((clip) => {
          const rawName = clip.name || '';
          const lower = rawName.toLowerCase();
          const action = mixer.clipAction(clip);

          const isExplicitDogSit =
            dogSitClipName && lower === dogSitClipName.toLowerCase();
          const isExplicitAkiIdle =
            akiIdleClipName && lower === akiIdleClipName.toLowerCase();
          const isExplicitAkiTalk =
            akiTalkClipName && lower === akiTalkClipName.toLowerCase();

          if (isExplicitDogSit) {
            dogSitActions.push(action);
            return;
          }
          if (isExplicitAkiIdle) {
            akiIdleActions.push(action);
            return;
          }
          if (isExplicitAkiTalk) {
            akiTalkActions.push(action);
            return;
          }

          const mentionsAki =
            normalizedAkiKeywords.some((kw) => lower.includes(kw)) ||
            clipHasTrackPrefix(clip, normalizedAkiKeywords);
          const mentionsDog =
            normalizedDogKeywords.some((kw) => lower.includes(kw)) ||
            clipHasTrackPrefix(clip, normalizedDogKeywords);
          const mentionsOtherChar =
            nonDogCharacterKeywords.some((kw) => lower.includes(kw)) ||
            clipHasTrackPrefix(clip, nonDogCharacterKeywords);

          const isSitClip = normalizedSitKeywords.some((kw) => lower.includes(kw));
          const isTalk =
            lower.includes('talk') ||
            lower.includes('speak') ||
            lower.includes('chat');
          const isIdle = lower.includes('idle') || lower.includes('dle');

          if (isSitClip && !mentionsAki && !mentionsOtherChar) {
            dogSitActions.push(action);
          } else if (mentionsDog && !isIdle) {
            dogSitActions.push(action);
          } else if (mentionsAki && isTalk) {
            akiTalkActions.push(action);
          } else if (mentionsAki && isIdle) {
            akiIdleActions.push(action);
          } else if (!mentionsAki && isTalk) {
            akiTalkActions.push(action);
          } else if (!mentionsAki && !mentionsDog) {
            if (explicitIdleSet.size > 0) {
              if (explicitIdleSet.has(lower)) {
                otherIdleActions.push(action);
              }
            } else if (isIdle) {
              otherIdleActions.push(action);
            }
          }
        });

        console.log('[Scene12] Mapped actions:', {
          dogSit: dogSitActions.length,
          akiIdle: akiIdleActions.length,
          akiTalk: akiTalkActions.length,
          otherIdle: otherIdleActions.length
        });

        isAkiTalking = false;
        applyPoseState();
      }
    },
    undefined,
    (err) => console.error(`Error loading ${resolvedModelPath}:`, err)
  );

  function setAkiTalking(forceState = null) {
    isAkiTalking = typeof forceState === 'boolean' ? forceState : !isAkiTalking;
    applyPoseState();
    triggerCircleRipple();
    triggerMoralMessage('aki');

    if (typeof onAkiTalkToggle === 'function') {
      onAkiTalkToggle(isAkiTalking);
    }
    if (typeof onInteractionToggle === 'function') {
      onInteractionToggle(isAkiTalking);
    }
  }

  function toggleSceneInteraction(forceState = null) {
    setAkiTalking(forceState);
    return isAkiTalking;
  }

  function pulseMonument(duration = 1.1) {
    monumentPulseTotal = Math.max(0.5, duration);
    monumentPulseTimer = Math.max(monumentPulseTimer, monumentPulseTotal);
    scatterTimer = Math.max(scatterTimer, 3);
    triggerCircleRipple();
    triggerMoralMessage('monument');
  }

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  function handleTap(clientX, clientY, camera, domElement) {
    if (!camera || !domElement) return 'none';

    if (autoPlayForest && forestAudio.paused) playAmbient();

    const rect = domElement.getBoundingClientRect();
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNdc, camera);

    if (akiTargets.length > 0) {
      const akiHits = raycaster.intersectObjects(akiTargets, true);
      if (akiHits.length > 0) {
        setAkiTalking();
        return 'aki';
      }
    } else if (allInteractiveMeshes.length > 0) {
      const anyHits = raycaster.intersectObjects(allInteractiveMeshes, true);
      if (anyHits.length > 0) {
        setAkiTalking();
        return 'aki';
      }
    }

    if (monumentTarget) {
      const monHits = raycaster.intersectObject(monumentTarget, true);
      if (monHits.length > 0) {
        pulseMonument(1.2);
        return 'monument';
      }
    }

    const distToCenter = raycaster.ray.distanceToPoint(
      centerPos.clone().add(new THREE.Vector3(0, 0.05, 0))
    );
    if (distToCenter < 0.065) {
      pulseMonument(1.2);
      return 'monument';
    }

    return 'none';
  }

  // Ambient forest audio
  const forestAudio = new Audio(encodeURI(forestAudioPath));
  forestAudio.loop = true;
  forestAudio.volume = Math.max(0, Math.min(1, forestVolume));

  function playAmbient() {
    return forestAudio.play().catch(() => {});
  }

  function pauseAmbient() {
    forestAudio.pause();
  }

  function stopAmbient() {
    forestAudio.pause();
    forestAudio.currentTime = 0;
  }

  if (autoPlayForest) {
    playAmbient();
  }

  // Narration audio (Scene 12)
  const audioFiles = {
    murut: encodeURI('./assets/audio/murut/AR page 12 murut.mpeg'),
    bm: encodeURI('./assets/audio/malay/AR page 12 malay.mp3'),
    eng: encodeURI('./assets/audio/eng/AR page 12 eng.mp3')
  };

  let currentLang = audioFiles[initialLang] ? initialLang : 'murut';
  const narrationAudio = new Audio(audioFiles[currentLang]);
  refreshBadgeText();

  function notifyAudio(state) {
    if (typeof onAudioStateChange === 'function') {
      onAudioStateChange({ lang: currentLang, state });
    }
  }

  narrationAudio.addEventListener('play', () => notifyAudio('playing'));
  narrationAudio.addEventListener('pause', () => notifyAudio('paused'));
  narrationAudio.addEventListener('ended', () => notifyAudio('ended'));
  narrationAudio.addEventListener('error', () => notifyAudio('error'));

  function setLanguage(lang, autoPlay = true) {
    if (!audioFiles[lang]) return;
    currentLang = lang;
    refreshBadgeText();
    narrationAudio.pause();
    narrationAudio.src = audioFiles[currentLang];
    narrationAudio.currentTime = 0;
    notifyAudio('ready');
    if (autoPlay) {
      narrationAudio.play().catch(() => {});
    }
  }

  function playNarration() {
    return narrationAudio.play().catch(() => {});
  }

  function pauseNarration() {
    narrationAudio.pause();
  }

  function stopNarration() {
    narrationAudio.pause();
    narrationAudio.currentTime = 0;
    notifyAudio('stopped');
  }

  function stopAllAudio() {
    stopNarration();
    stopAmbient();
    if (isAkiTalking) {
      isAkiTalking = false;
      applyPoseState();
      if (typeof onAkiTalkToggle === 'function') {
        onAkiTalkToggle(false);
      }
      if (typeof onInteractionToggle === 'function') {
        onInteractionToggle(false);
      }
    }
  }

  /* ---------- Frame-by-frame update ---------- */

  let prevTime = 0;
  function update(elapsedTime) {
    if (disposed) return;
    const delta = Math.min(Math.max(elapsedTime - prevTime, 0), 0.05);
    prevTime = elapsedTime;
    const unit = area.size / 1.8;

    if (mixer) {
      mixer.update(delta);
    }

    if (monumentPulseTimer > 0) {
      monumentPulseTimer = Math.max(0, monumentPulseTimer - delta);
      const p = 1 - monumentPulseTimer / monumentPulseTotal;
      const k = 1 + monumentHighlight * Math.sin(Math.min(1, p) * Math.PI);
      monumentMats.forEach((m) => {
        m.mat.emissiveIntensity = m.base * k;
      });
      if (monumentPulseTimer === 0) {
        monumentMats.forEach((m) => {
          m.mat.emissiveIntensity = m.base;
        });
      }
    }
    if (scatterTimer > 0) scatterTimer = Math.max(0, scatterTimer - delta);

    for (let i = 0; i < hintRings.length; i++) {
      const h = hintRings[i];
      h.sprite.visible = circleHintVisible;
      if (circleHintVisible) {
        const pulse = 0.5 + 0.5 * Math.sin(elapsedTime * 3 + h.phase);
        const s = Math.max(0.14, 0.14 * area.size * (0.85 + 0.25 * pulse));
        h.sprite.scale.set(s, s, 1);
        h.sprite.position.set(h.x, h.y, h.z);
        h.mat.opacity = 0.55 + 0.4 * pulse;
      }
      if (h.rippleT >= 0) {
        h.rippleT += delta;
        const p = Math.min(1, h.rippleT / 0.6);
        const s = Math.max(0.14, 0.14 * area.size * (0.8 + 1.8 * p));
        h.ripple.scale.set(s, s, 1);
        h.ripple.position.set(h.x, h.y, h.z);
        h.rippleMat.opacity = (1 - p) * 0.85;
        if (p >= 1) {
          h.rippleT = -1;
          h.ripple.visible = false;
        }
      }
    }

    const width = area.maxX - area.minX;
    const depth = area.maxZ - area.minZ;
    for (let i = 0; i < mistCount; i++) {
      const k = i * 3;
      const seed = mistSeeds[i];
      let x = mistPositions[k];
      let z = mistPositions[k + 2];
      x += (Math.cos(elapsedTime * 0.18 + seed) * 0.03 + 0.02) * unit * delta;
      z += Math.sin(elapsedTime * 0.15 + seed * 1.7) * 0.03 * unit * delta;
      if (x > area.maxX) x -= width;
      else if (x < area.minX) x += width;
      if (z > area.maxZ) z -= depth;
      else if (z < area.minZ) z += depth;
      mistPositions[k] = x;
      mistPositions[k + 1] =
        area.minY + mistH[i] * 0.3 * (area.maxY - area.minY) + Math.sin(elapsedTime * 0.35 + seed) * 0.015 * unit;
      mistPositions[k + 2] = z;

      const edge =
        smoothstep(0, 0.1 * width, Math.min(x - area.minX, area.maxX - x)) *
        smoothstep(0, 0.1 * depth, Math.min(z - area.minZ, area.maxZ - z));
      mistColors[i * 4 + 3] = 0.4 * 0.45 * mistOpacity * edge * (1 - 0.5 * mistH[i]);
    }
    mistPosAttr.needsUpdate = true;
    mistColAttr.needsUpdate = true;

    const scattering = scatterTimer > 0;
    birds.forEach((bd) => {
      bd.angle += bd.speed * (scattering ? 2.2 : 1) * delta;
      const r = bd.radius * area.size;
      bd.bird.position.set(
        monumentSpot.x + Math.cos(bd.angle) * r,
        monumentSpot.y + (bd.height + (scattering ? 0.15 : 0)) * area.size + Math.sin(elapsedTime * 1.3 + bd.phase) * 0.02,
        monumentSpot.z + Math.sin(bd.angle) * r
      );
      bd.bird.rotation.y = Math.atan2(-Math.cos(bd.angle), -Math.sin(bd.angle));
      const flap = Math.sin(elapsedTime * bd.flap * (scattering ? 1.4 : 1) + bd.phase) * 0.7;
      bd.bird.userData.right.rotation.x = flap;
      bd.bird.userData.left.rotation.x = -flap;
    });
  }

  /* ---------- Clean-up (call when leaving this scene) ---------- */

  function dispose() {
    if (disposed) return;
    disposed = true;

    if (moralHideTimer) {
      clearTimeout(moralHideTimer);
      moralHideTimer = null;
    }
    if (badgeEl && badgeEl.parentNode) {
      badgeEl.parentNode.removeChild(badgeEl);
      badgeEl = null;
    }

    clearCircleHintRings();
    ringTex.dispose();

    narrationAudio.pause();
    narrationAudio.removeAttribute('src');
    narrationAudio.load();
    forestAudio.pause();
    forestAudio.removeAttribute('src');
    forestAudio.load();

    monumentMats.forEach((m) => {
      m.mat.emissiveIntensity = m.base;
    });

    if (mixer) {
      mixer.stopAllAction();
      if (sceneRoot) mixer.uncacheRoot(sceneRoot);
    }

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
    setAkiTalking,
    toggleSceneInteraction,
    pulseMonument,
    handleTap,
    playAmbient,
    pauseAmbient,
    stopAmbient,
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
