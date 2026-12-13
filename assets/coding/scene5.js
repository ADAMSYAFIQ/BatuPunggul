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
  ctx.font = 'bold 54px sans-serif';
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
  murut: 'Ketuk Magun untuk melihat dia menolong anjing!',
  bm: 'Ketuk Magun untuk melihat dia menolong anjing!',
  eng: 'Tap Magun to see him comfort the dog!'
};

export function setupScene5(options = {}) {
  const {
    modelPath = './assets/models/scene5.glb',
    villagerPos = [0.22, 0.45, 0.15],
    magunPos = [-0.08, 0.38, 0.12],
    dogKeywords = ['dog', 'anjing', 'pup', 'hound', 'canine'],
    magunKeywords = ['magun', 'boy', 'kid', 'child'],
    idleKeywords = ['idle', 'dle', 'stand', 'wait', 'watch'],
    kneelKeywords = ['kneel', 'kneeling', 'crouch', 'pet', 'comfort', 'sorry', 'bend'],
    laughKeywords = ['laugh', 'laughing', 'chuckle', 'giggle', 'happy'],
    dogLayKeywords = ['lay', 'laying', 'lie', 'lying', 'tired', 'rest', 'resting', 'sleep', 'pant', 'huff'],
    kneelHoldAtEnd = false,
    showCallouts = false,
    dogHuffAudioPath = './assets/audio/dog_huff.mp3',
    dogHuffVolume = 0.7,
    laughAudioPath = './assets/audio/boy_laugh.mp3',
    laughVolume = 0.85,
    laughDelayMs = 350,
    actionDuration = 4.2,
    initialLang = 'murut',
    showHint = true,
    hintColor = 0xffc857,
    showHintMessage = true,
    hintText = {},
    onAudioStateChange = null,
    onScene5Triggered = null
  } = options;

  let disposed = false;

  const group = new THREE.Group();
  const sceneHolder = new THREE.Group();
  group.add(sceneHolder);

  let mixer = null;
  const villagerIdleActions = [];
  const villagerLaughActions = [];
  const magunIdleActions = [];
  const magunKneelActions = [];
  const dogLayActions = [];

  const villagerTapTargets = [];
  const magunTapTargets = [];
  const dogTapTargets = [];

  const villagerRoots = [];
  const magunRoots = [];
  const dogRoots = [];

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
    hintEl.className = 'scene5-hint-badge';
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
  hintRingSprite.position.set(magunPos[0], magunPos[1] + 0.16, magunPos[2]);
  group.add(hintRingSprite);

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
  hintRippleSprite.position.set(magunPos[0], magunPos[1] + 0.16, magunPos[2]);
  group.add(hintRippleSprite);

  let circleHintVisible = !!showHint;
  let hintRippleTimer = -1;
  const hintRingAnchor = new THREE.Vector3(magunPos[0], magunPos[1] + 0.16, magunPos[2]);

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

  // Optional callout sprites
  const laughSprite = createShoutSprite('HAHAHA!', '#1e3a8a', '#fde047', '#ffffff');
  laughSprite.position.set(...villagerPos);
  group.add(laughSprite);

  const comfortSprite = createShoutSprite('POOR BOY...', '#0f766e', '#99f6e4', '#ffffff');
  comfortSprite.scale.set(0.32, 0.11, 1);
  comfortSprite.position.set(...magunPos);
  group.add(comfortSprite);

  // SFX Setup (dog huff + reused kid/boy laugh)
  const dogHuffAudio = loadSoundFile(dogHuffAudioPath, { volume: dogHuffVolume });
  const laughAudio = loadSoundFile(laughAudioPath, { volume: laughVolume });

  function clearLaughTimer() {
    if (laughDelayTimer !== null) {
      clearTimeout(laughDelayTimer);
      laughDelayTimer = null;
    }
  }

  function playSfxSequence() {
    clearLaughTimer();

    if (dogHuffAudio) {
      dogHuffAudio.currentTime = 0;
      dogHuffAudio.play().catch((err) => {
        console.warn('Dog huff audio blocked until user interaction:', err);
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
    [dogHuffAudio, laughAudio].forEach((sfx) => {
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

  function getCharacterRoot(mesh, sceneRoot) {
    let curr = mesh;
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

  function transitionActions(fromActions, toActions, fadeDuration = 0.22, resetTarget = false) {
    toActions.forEach((toAct) => {
      toAct.enabled = true;
      toAct.paused = false;
      toAct.setEffectiveWeight(1.0);
      toAct.setEffectiveTimeScale(1.0);
      if (resetTarget || !toAct.isRunning()) {
        toAct.reset().fadeIn(fadeDuration).play();
      }
    });

    fromActions.forEach((fromAct) => {
      if (toActions.includes(fromAct) || dogLayActions.includes(fromAct)) return;
      if (fromAct.isRunning()) {
        fromAct.fadeOut(fadeDuration);
      }
    });
  }

  function keepDogLaying() {
    dogLayActions.forEach((act) => {
      act.enabled = true;
      act.paused = false;
      act.setEffectiveWeight(1.0);
      act.setEffectiveTimeScale(1.0);
      if (!act.isRunning()) {
        act.reset().play();
      }
    });
  }

  function applyRoleAnimations(active) {
    if (active) {
      if (magunKneelActions.length > 0) {
        transitionActions(magunIdleActions, magunKneelActions, 0.25, true);
      }
      if (villagerLaughActions.length > 0) {
        transitionActions(villagerIdleActions, villagerLaughActions, 0.18, false);
      }
    } else {
      if (magunIdleActions.length > 0) {
        transitionActions(magunKneelActions, magunIdleActions, 0.28, false);
      }
      if (villagerIdleActions.length > 0) {
        transitionActions(villagerLaughActions, villagerIdleActions, 0.22, false);
      }
    }
    keepDogLaying();
  }

  function syncCalloutVisibility() {
    const show = showCallouts && isActionActive;
    laughSprite.visible = show;
    comfortSprite.visible = show;
  }

  function matchesKeywords(clipName, keywords) {
    const normClip = normalizeName(clipName);
    return keywords.map(normalizeName).filter(Boolean).some((kw) => normClip.includes(kw));
  }

  function setupAnimations(animRoot, clips) {
    villagerIdleActions.length = 0;
    villagerLaughActions.length = 0;
    magunIdleActions.length = 0;
    magunKneelActions.length = 0;
    dogLayActions.length = 0;

    if (!clips || clips.length === 0) {
      mixer = null;
      return;
    }

    mixer = new THREE.AnimationMixer(animRoot);

    const foundIdle = clips.filter((c) => matchesKeywords(c.name, idleKeywords));
    const foundKneel = clips.filter((c) => matchesKeywords(c.name, kneelKeywords));
    const foundLaugh = clips.filter((c) => matchesKeywords(c.name, laughKeywords));
    const foundDogLay = clips.filter((c) => matchesKeywords(c.name, dogLayKeywords));

    console.log('[Scene5] All clips:', clips.map((c) => c.name));
    console.log('[Scene5] Matched idle:', foundIdle.map((c) => c.name));
    console.log('[Scene5] Matched kneel:', foundKneel.map((c) => c.name));
    console.log('[Scene5] Matched laugh:', foundLaugh.map((c) => c.name));
    console.log('[Scene5] Matched dog lay:', foundDogLay.map((c) => c.name));

    const fallbackIdle = foundIdle.length > 0 ? foundIdle : [clips[0]];

    // Villagers: idle -> laugh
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

    // Magun (boy): idle -> kneel down to comfort dog
    fallbackIdle.forEach((clip) => {
      const act = mixer.clipAction(clip);
      act.setLoop(THREE.LoopRepeat, Infinity);
      magunIdleActions.push(act);
    });
    foundKneel.forEach((clip) => {
      const act = mixer.clipAction(clip);
      if (kneelHoldAtEnd) {
        act.setLoop(THREE.LoopOnce, 1);
        act.clampWhenFinished = true;
      } else {
        act.setLoop(THREE.LoopRepeat, Infinity);
      }
      magunKneelActions.push(act);
    });

    // Dog: tired / laying down continuously
    const dogClips = foundDogLay.length > 0 ? foundDogLay : fallbackIdle;
    dogClips.forEach((clip) => {
      const act = mixer.clipAction(clip);
      act.setLoop(THREE.LoopRepeat, Infinity);
      act.setEffectiveWeight(1.0);
      act.setEffectiveTimeScale(1.0);
      act.play();
      dogLayActions.push(act);
    });
  }

  function updateAnchorsFromModels() {
    group.updateMatrixWorld(true);

    if (villagerRoots.length > 0) {
      const box = new THREE.Box3().setFromObject(villagerRoots[0]);
      if (!box.isEmpty()) {
        const center = group.worldToLocal(box.getCenter(new THREE.Vector3()));
        const top = group.worldToLocal(box.max.clone());
        laughSprite.position.set(center.x, top.y + 0.14, center.z);
      }
    }

    if (magunRoots.length > 0) {
      const box = new THREE.Box3().setFromObject(magunRoots[0]);
      if (!box.isEmpty()) {
        const center = group.worldToLocal(box.getCenter(new THREE.Vector3()));
        const top = group.worldToLocal(box.max.clone());
        comfortSprite.position.set(center.x, top.y + 0.12, center.z);
        hintRingAnchor.set(center.x, top.y + 0.08, center.z);
        hintRingSprite.position.copy(hintRingAnchor);
      }
    } else if (dogRoots.length > 0) {
      const box = new THREE.Box3().setFromObject(dogRoots[0]);
      if (!box.isEmpty()) {
        const center = group.worldToLocal(box.getCenter(new THREE.Vector3()));
        const top = group.worldToLocal(box.max.clone());
        hintRingAnchor.set(center.x, top.y + 0.08, center.z);
        hintRingSprite.position.copy(hintRingAnchor);
      }
    }
  }

  function collectCharacters(root) {
    villagerTapTargets.length = 0;
    magunTapTargets.length = 0;
    dogTapTargets.length = 0;
    villagerRoots.length = 0;
    magunRoots.length = 0;
    dogRoots.length = 0;

    const seenRoots = new Set();

    root.traverse((obj) => {
      if (!obj.isMesh && !obj.isSkinnedMesh) return;

      const charRoot = getCharacterRoot(obj, root);
      const role = classifyRole(obj, charRoot);

      if (role === 'dog') {
        dogTapTargets.push(obj);
      } else if (role === 'magun') {
        magunTapTargets.push(obj);
      } else {
        villagerTapTargets.push(obj);
      }

      if (charRoot && !seenRoots.has(charRoot.uuid)) {
        seenRoots.add(charRoot.uuid);
        if (role === 'dog') dogRoots.push(charRoot);
        else if (role === 'magun') magunRoots.push(charRoot);
        else villagerRoots.push(charRoot);
      }
    });
  }

  // Narration Audio Setup (Murut / BM / Eng)
  const audioFiles = {
    murut: encodeURI('./assets/audio/murut/AR page 5 murut.mpeg'),
    bm: encodeURI('./assets/audio/malay/AR page 5 malay.mp3'),
    eng: encodeURI('./assets/audio/eng/AR page 5 eng.mp3')
  };

  let currentLang = audioFiles[initialLang] ? initialLang : 'murut';
  const narrationAudio = new Audio(audioFiles[currentLang]);
  narrationAudio.preload = 'auto';
  renderHint(currentLang);

  function triggerScene5Action(forceState = null) {
    if (disposed) return;
    const nextState = typeof forceState === 'boolean' ? forceState : !isActionActive;

    dismissHints(currentLang);
    isActionActive = nextState;
    actionTimer = 0;

    syncCalloutVisibility();
    applyRoleAnimations(isActionActive);

    if (isActionActive) {
      playSfxSequence();
    } else {
      stopSfx();
    }

    if (typeof onScene5Triggered === 'function') {
      onScene5Triggered(isActionActive);
    }
  }

  // Load Scene 5 model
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

      isActionActive = false;
      syncCalloutVisibility();
      applyRoleAnimations(false);

      console.log(`${modelPath} loaded successfully!`);
    },
    undefined,
    (error) => {
      console.error(`Error loading ${modelPath}:`, error);
    }
  );

  // Raycasting tap helper
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  function handleTap(clientX, clientY, camera, domElement) {
    if (!camera || !domElement) return 'none';

    const rect = domElement.getBoundingClientRect();
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNdc, camera);

    if (magunTapTargets.length > 0 && raycaster.intersectObjects(magunTapTargets, true).length > 0) {
      triggerScene5Action(true);
      return 'magun';
    }

    if (dogTapTargets.length > 0 && raycaster.intersectObjects(dogTapTargets, true).length > 0) {
      triggerScene5Action(true);
      return 'dog';
    }

    if (villagerTapTargets.length > 0 && raycaster.intersectObjects(villagerTapTargets, true).length > 0) {
      triggerScene5Action(true);
      return 'villager';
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

  // Frame-by-frame update loop
  let prevElapsed = 0;
  function update(elapsedTime) {
    if (disposed) return;
    const delta = Math.min(Math.max(0, elapsedTime - prevElapsed), 0.05);
    prevElapsed = elapsedTime;

    renderHint(currentLang);

    if (mixer) {
      mixer.update(delta);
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

      if (showCallouts) {
        laughSprite.scale.set(
          0.36 + Math.sin(elapsedTime * 10) * 0.015,
          0.13 + Math.sin(elapsedTime * 10) * 0.006,
          1
        );
      }

      if (actionTimer >= actionDuration) {
        triggerScene5Action(false);
      }
    }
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

    group.remove(hintRingSprite);
    group.remove(hintRippleSprite);
    hintRingTex.dispose();
    hintRingMat.dispose();
    hintRippleMat.dispose();

    [laughSprite, comfortSprite].forEach((sp) => {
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
    triggerScene5Action,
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
