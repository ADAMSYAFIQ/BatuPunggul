import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

function createDustTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(220, 205, 180, 0.42)');
  grad.addColorStop(0.55, 'rgba(190, 175, 155, 0.2)');
  grad.addColorStop(1, 'rgba(170, 155, 135, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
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

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function loadSoundFile(url, { volume = 0.75, loop = false, preload = 'auto' } = {}) {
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

const DEFAULT_HINT_TEXT = {
  murut: 'Ketuk watak untuk melihat mereka berlari!',
  bm: 'Ketuk watak untuk melihat mereka berlari!',
  eng: 'Tap the characters to make them run!'
};

export function setupScene9(options = {}) {
  const {
    modelPath = './assets/models/scene9.glb',
    groundY = 0,
    footOffsetY = 0,
    escapeCenter = [0, 0.02, 0],
    runDirection = [0, 0, 1],
    runSpeed = 0.08,
    dogChickenForwardSpeed = 0.12,
    maxRunDistance = null,
    resetOnStop = false,
    runKeywords = [
      'run',
      'running',
      'gallop',
      'sprint',
      'trot',
      'trotting',
      'dash',
      'hop',
      'flap',
      'flee',
      'escape'
    ],
    idleKeywords = ['idle', 'dle', 'sit', 'stand'],
    dogChickenKeywords = [
      'dog',
      'puppy',
      'hound',
      'anjing',
      'canine',
      'chicken',
      'hen',
      'rooster',
      'chick',
      'ayam',
      'bird'
    ],
    rainCount = 900,
    rainColor = 0xdbeafe,
    rainOpacity = 0.85,
    rainStreakLength = 0.12,
    rainAudioPath = './assets/audio/rain.mp3',
    rainVolume = 0.45,
    runAudioPath = './assets/audio/run.mp3',
    runVolume = 0.75,
    showHint = true,
    hintColor = 0xffc857,
    showHintMessage = true,
    hintText = {},
    initialLang = 'murut',
    onAudioStateChange = null,
    onRunToggle = null
  } = options;

  let disposed = false;

  const group = new THREE.Group();
  const sceneHolder = new THREE.Group();
  const runnerWrapper = new THREE.Group();
  sceneHolder.add(runnerWrapper);
  group.add(sceneHolder);

  const basePos = new THREE.Vector3(...escapeCenter);

  const area = {
    minX: basePos.x - 0.8,
    maxX: basePos.x + 0.8,
    minZ: basePos.z - 0.8,
    maxZ: basePos.z + 0.8,
    minY: groundY,
    maxY: groundY + 1.2,
    size: 1.6
  };

  let mixer = null;
  const runActions = [];
  const idleActions = [];
  let isRunningEscape = false;
  let boostTimer = 0;
  let traveledDistance = 0;
  let groundedOffsetY = 0;

  const moveDir = new THREE.Vector3(...runDirection);
  if (moveDir.lengthSq() === 0) {
    moveDir.set(0, 0, 1);
  } else {
    moveDir.normalize();
  }

  const characterTargets = [];
  const characterRoots = [];
  const dogChickenRoots = [];

  /* ---------- Rain & Run SFX ---------- */

  const rainAudio = loadSoundFile(rainAudioPath, { volume: rainVolume, loop: true });
  const runAudio = loadSoundFile(runAudioPath, { volume: runVolume, loop: true });

  function startRainSfx() {
    if (!rainAudio || disposed) return;
    rainAudio.play().catch((err) => {
      console.warn('Rain audio blocked until user interaction:', err);
    });
  }

  function startRunSfx() {
    if (!runAudio || disposed) return;
    runAudio.currentTime = 0;
    runAudio.play().catch((err) => {
      console.warn('Run audio blocked until user interaction:', err);
    });
  }

  function stopRunSfx() {
    if (!runAudio) return;
    runAudio.pause();
    runAudio.currentTime = 0;
  }

  function stopSfx() {
    stopRunSfx();
    if (rainAudio) {
      rainAudio.pause();
      rainAudio.currentTime = 0;
    }
  }

  /* ---------- Rain streaks (Scene 8 style) ---------- */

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
    color: rainColor,
    transparent: true,
    opacity: rainOpacity,
    depthTest: false,
    depthWrite: false
  });

  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.renderOrder = 20;
  rain.frustumCulled = false;
  sceneHolder.add(rain);

  function fitRainToModel(root) {
    sceneHolder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    if (box.isEmpty()) {
      resetRain();
      return;
    }
    const min = sceneHolder.worldToLocal(box.min.clone());
    const max = sceneHolder.worldToLocal(box.max.clone());
    const spanX = Math.max(1.0, (max.x - min.x) * 1.3);
    const spanZ = Math.max(1.0, (max.z - min.z) * 1.3);
    const spanY = Math.max(0.8, (max.y - min.y) * 1.2);
    const cx = (min.x + max.x) * 0.5;
    const cz = (min.z + max.z) * 0.5;

    area.minX = cx - spanX * 0.5;
    area.maxX = cx + spanX * 0.5;
    area.minZ = cz - spanZ * 0.5;
    area.maxZ = cz + spanZ * 0.5;
    area.minY = Math.min(min.y, max.y, groundY);
    area.maxY = area.minY + spanY;
    area.size = Math.max(0.4, Math.max(spanX, spanZ));
    console.log('[Scene9] Rain bounds:', area);
    resetRain();
  }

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
    hintEl.className = 'scene9-hint-badge';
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
  hintRingSprite.position.set(basePos.x, basePos.y + 0.16, basePos.z);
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
  hintRippleSprite.position.set(basePos.x, basePos.y + 0.16, basePos.z);
  sceneHolder.add(hintRippleSprite);

  let circleHintVisible = !!showHint;
  let hintRippleTimer = -1;
  const hintRingAnchor = new THREE.Vector3(basePos.x, basePos.y + 0.16, basePos.z);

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

  // Subtle kicked-up dust puffs along the escape ground
  const dustTex = createDustTexture();
  const dustCount = 12;
  const dusts = [];

  function resetDustPuff(puff, randomProgress = false) {
    puff.progress = randomProgress ? Math.random() : 0;
    puff.offsetX = (Math.random() - 0.5) * 0.14;
    puff.offsetZ = (Math.random() - 0.5) * 0.12;
    puff.driftX = (Math.random() - 0.5) * 0.04;
    puff.speed = 0.75 + Math.random() * 0.45;
    puff.baseSize = 0.022 + Math.random() * 0.014;
    puff.maxOpacity = 0.16 + Math.random() * 0.08;
  }

  for (let i = 0; i < dustCount; i++) {
    const mat = new THREE.SpriteMaterial({
      map: dustTex,
      transparent: true,
      opacity: 0,
      depthWrite: false
    });
    const sprite = new THREE.Sprite(mat);
    group.add(sprite);

    const puff = {
      sprite,
      mat,
      progress: 0,
      offsetX: 0,
      offsetZ: 0,
      driftX: 0,
      speed: 0.9,
      baseSize: 0.025,
      maxOpacity: 0.18
    };
    resetDustPuff(puff, true);
    dusts.push(puff);
  }

  function snapWrapperToGround() {
    runnerWrapper.position.y = 0;
    sceneHolder.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(runnerWrapper);
    if (!box.isEmpty()) {
      const minPoint = new THREE.Vector3(0, box.min.y, 0);
      sceneHolder.worldToLocal(minPoint);
      groundedOffsetY = groundY - minPoint.y + footOffsetY;
      runnerWrapper.position.y = groundedOffsetY;
      sceneHolder.updateMatrixWorld(true);
    }

    if (dogChickenRoots.length > 0) {
      const dcBox = new THREE.Box3().setFromObject(dogChickenRoots[0].obj);
      if (!dcBox.isEmpty()) {
        const center = sceneHolder.worldToLocal(dcBox.getCenter(new THREE.Vector3()));
        const top = sceneHolder.worldToLocal(dcBox.max.clone());
        hintRingAnchor.set(center.x, top.y + 0.08, center.z);
        hintRingSprite.position.copy(hintRingAnchor);
      }
    }
  }

  function stopAction(act) {
    act.stop();
    act.setEffectiveWeight(0);
    act.enabled = false;
  }

  function playLoopAction(act, timeScale = 1.0) {
    act.enabled = true;
    act.setEffectiveWeight(1);
    act.setLoop(THREE.LoopRepeat, Infinity);
    act.clampWhenFinished = false;
    act.paused = false;
    act.timeScale = timeScale;
    if (!act.isRunning()) {
      act.reset().play();
    }
  }

  function resetPositionsToBase() {
    runnerWrapper.position.set(0, groundedOffsetY, 0);
    dogChickenRoots.forEach((entry) => {
      entry.obj.position.copy(entry.basePos);
      entry.obj.rotation.copy(entry.baseRot);
    });
    traveledDistance = 0;
  }

  function applyEscapeState() {
    if (!mixer) return;

    if (isRunningEscape && runActions.length > 0) {
      idleActions.forEach((act) => stopAction(act));
      const speedScale = boostTimer > 0 ? 1.45 : 1.15;
      runActions.forEach((act) => {
        act.timeScale = speedScale;
        playLoopAction(act, speedScale);
      });
    } else {
      runActions.forEach((act) => stopAction(act));
      idleActions.forEach((act) => playLoopAction(act, 1.0));
      if (resetOnStop) {
        resetPositionsToBase();
      }
    }
  }

  function matchesDogOrChicken(obj) {
    let curr = obj;
    while (curr) {
      const n = (curr.name || '').toLowerCase();
      if (dogChickenKeywords.some((kw) => n.includes(kw))) {
        return true;
      }
      curr = curr.parent;
    }
    return false;
  }

  function getTopCharacterRoot(obj, sceneRoot) {
    let curr = obj;
    while (curr.parent && curr.parent !== sceneRoot) {
      curr = curr.parent;
    }
    return curr || obj;
  }

  function collectCharacters(root) {
    characterTargets.length = 0;
    characterRoots.length = 0;
    dogChickenRoots.length = 0;
    const seenRoots = new Set();
    const seenDogChicken = new Set();

    root.traverse((obj) => {
      if (obj.isSkinnedMesh || obj.isMesh) {
        let curr = obj;
        while (curr) {
          const n = (curr.name || '').toLowerCase();
          if (
            obj.isSkinnedMesh ||
            n.includes('armature') ||
            n.includes('magun') ||
            n.includes('aki') ||
            n.includes('dog') ||
            n.includes('chicken') ||
            n.includes('bird') ||
            n.includes('villager') ||
            n.includes('char')
          ) {
            characterTargets.push(obj);
            break;
          }
          curr = curr.parent;
        }
      }

      if (obj.isSkinnedMesh || matchesDogOrChicken(obj)) {
        const charRoot = getTopCharacterRoot(obj, root);
        if (charRoot && !seenRoots.has(charRoot.uuid)) {
          seenRoots.add(charRoot.uuid);
          const entry = {
            obj: charRoot,
            basePos: charRoot.position.clone(),
            baseRot: charRoot.rotation.clone(),
            phase: characterRoots.length * 1.2
          };
          characterRoots.push(entry);

          if (matchesDogOrChicken(charRoot) && !seenDogChicken.has(charRoot.uuid)) {
            seenDogChicken.add(charRoot.uuid);
            dogChickenRoots.push(entry);
          }
        }
      }
    });
  }

  const audioFiles = {
    murut: encodeURI('./assets/audio/murut/AR page 9 murut.mpeg'),
    bm: encodeURI('./assets/audio/malay/AR page 9 malay.mp3'),
    eng: encodeURI('./assets/audio/eng/AR page 9 eng.mp3')
  };

  let currentLang = audioFiles[initialLang] ? initialLang : 'murut';
  const narrationAudio = new Audio(audioFiles[currentLang]);
  renderHint(currentLang);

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

      runnerWrapper.add(gltf.scene);
      sceneHolder.updateMatrixWorld(true);

      collectCharacters(gltf.scene);

      console.log(
        '[Scene9] Animations in GLB:',
        (gltf.animations || []).map((c) => c.name || '(unnamed)')
      );
      console.log(
        '[Scene9] Character roots found:',
        characterRoots.map((c) => c.obj.name || '(unnamed)')
      );
      console.log(
        '[Scene9] Dog & chicken roots found:',
        dogChickenRoots.map((c) => c.obj.name || '(unnamed)')
      );

      runActions.length = 0;
      idleActions.length = 0;

      if (gltf.animations && gltf.animations.length > 0) {
        mixer = new THREE.AnimationMixer(gltf.scene);
        mixer.stopAllAction();

        gltf.animations.forEach((clip) => {
          const lower = (clip.name || '').toLowerCase();
          const action = mixer.clipAction(clip);

          if (runKeywords.some((kw) => lower.includes(kw.toLowerCase()))) {
            runActions.push(action);
          } else if (idleKeywords.some((kw) => lower.includes(kw.toLowerCase()))) {
            idleActions.push(action);
          } else if (idleActions.length === 0) {
            idleActions.push(action);
          }
        });

        console.log('[Scene9] Mapped actions:', {
          run: runActions.length,
          idle: idleActions.length
        });

        isRunningEscape = false;
        applyEscapeState();
        mixer.update(0);
      }

      snapWrapperToGround();
      fitRainToModel(gltf.scene);
    },
    undefined,
    (err) => console.error(`Error loading ${modelPath}:`, err)
  );

  function toggleRun(forceState = null) {
    if (disposed) return;
    const prevRunning = isRunningEscape;
    isRunningEscape = typeof forceState === 'boolean' ? forceState : !isRunningEscape;
    dismissHints(currentLang);
    startRainSfx();

    if (isRunningEscape) {
      boostTimer = 0.75;
      if (!prevRunning) startRunSfx();
    } else {
      stopRunSfx();
    }

    applyEscapeState();

    if (typeof onRunToggle === 'function') {
      onRunToggle(isRunningEscape);
    }
  }

  function triggerSprintBurst(duration = 0.8) {
    if (disposed) return;
    const prevRunning = isRunningEscape;
    isRunningEscape = true;
    dismissHints(currentLang);
    startRainSfx();
    if (!prevRunning) startRunSfx();
    boostTimer = Math.max(boostTimer, duration);
    applyEscapeState();
  }

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  function handleTap(clientX, clientY, camera, domElement) {
    if (!camera || !domElement || characterTargets.length === 0) return 'none';

    const rect = domElement.getBoundingClientRect();
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(characterTargets, true);
    if (hits.length > 0) {
      toggleRun();
      return 'character';
    }
    return 'none';
  }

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
    renderHint(currentLang);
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
    stopSfx();
  }

  let prevTime = 0;
  function update(elapsedTime) {
    if (disposed) return;
    const delta = Math.min(elapsedTime - prevTime, 0.05);
    prevTime = elapsedTime;

    renderHint(currentLang);

    if (runAudio && isRunningEscape) {
      runAudio.playbackRate = boostTimer > 0 ? 1.25 : 1.0;
    }

    if (boostTimer > 0) {
      boostTimer = Math.max(0, boostTimer - delta);
      applyEscapeState();
    }

    if (mixer) {
      mixer.update(delta);
    }

    // Rain streak update (Scene 8 style)
    const gust = isRunningEscape || boostTimer > 0 ? 1.45 : 1.0;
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
      rainPositions[j + 3] = x - vx * rainStreakLength;
      rainPositions[j + 4] = y - vy * rainStreakLength;
      rainPositions[j + 5] = z - vz * rainStreakLength;
    }
    rainAttr.needsUpdate = true;

    // Hint ring & tap ripple
    hintRingSprite.visible = circleHintVisible && !isRunningEscape;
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

    runnerWrapper.position.y = groundedOffsetY;

    if (isRunningEscape) {
      const speedMult = boostTimer > 0 ? 1.3 : 1.0;

      if (runSpeed > 0 && (maxRunDistance === null || traveledDistance < maxRunDistance)) {
        const stepDist = runSpeed * speedMult * delta;
        const allowedDist =
          maxRunDistance === null
            ? stepDist
            : Math.min(stepDist, maxRunDistance - traveledDistance);

        runnerWrapper.position.x += moveDir.x * allowedDist;
        runnerWrapper.position.z += moveDir.z * allowedDist;
        traveledDistance += allowedDist;
      }

      if (dogChickenForwardSpeed > 0) {
        const dcStep = dogChickenForwardSpeed * speedMult * delta;
        dogChickenRoots.forEach((entry) => {
          entry.obj.position.x += moveDir.x * dcStep;
          entry.obj.position.z += moveDir.z * dcStep;
        });
      }
    }

    const dustFactor = isRunningEscape ? (boostTimer > 0 ? 1.5 : 1.0) : 0.15;
    dusts.forEach((puff) => {
      puff.progress += puff.speed * dustFactor * delta;
      if (puff.progress >= 1) {
        resetDustPuff(puff, false);
      }

      const p = puff.progress;
      puff.sprite.position.set(
        basePos.x + runnerWrapper.position.x + puff.offsetX + puff.driftX * p,
        groundY + 0.004 + p * 0.028,
        basePos.z + runnerWrapper.position.z + puff.offsetZ
      );

      const scale = puff.baseSize * (0.65 + p * 1.15);
      puff.sprite.scale.set(scale, scale, 1);

      const fadeIn = Math.min(1, p * 4);
      const fadeOut = Math.max(0, 1 - Math.pow((p - 0.3) / 0.7, 1.4));
      puff.mat.opacity = puff.maxOpacity * dustFactor * fadeIn * fadeOut;
    });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopAllAudio();

    if (hintEl && hintEl.parentNode) {
      hintEl.parentNode.removeChild(hintEl);
      hintEl = null;
    }
    hintShown = false;

    sceneHolder.remove(hintRingSprite);
    sceneHolder.remove(hintRippleSprite);
    sceneHolder.remove(rain);
    hintRingTex.dispose();
    hintRingMat.dispose();
    hintRippleMat.dispose();
    dustTex.dispose();
    rainGeo.dispose();
    rainMat.dispose();

    group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      mats.forEach((m) => m && m.dispose && m.dispose());
    });
  }

  return {
    group,
    update,
    toggleRun,
    triggerSprintBurst,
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

</Steps>
