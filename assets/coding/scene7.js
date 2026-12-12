import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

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

function createCalloutSprite(
  text = 'HAHAHA!',
  bgColor = 'rgba(20, 83, 45, 0.94)',
  borderColor = '#4ade80',
  textColor = '#f0fdf4'
) {
  const canvas = document.createElement('canvas');
  canvas.width = 420;
  canvas.height = 132;
  const ctx = canvas.getContext('2d');

  const r = 26;
  const pad = 12;
  const w = canvas.width - pad * 2;
  const h = canvas.height - pad * 2;

  ctx.fillStyle = bgColor;
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 6;

  ctx.beginPath();
  ctx.roundRect(pad, pad, w, h, r);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.font = 'bold 46px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false
  });

  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.48, 0.15, 1);
  sprite.visible = false;
  return sprite;
}

const DEFAULT_HINT_TEXT = {
  eng: 'Tap a villager or Aki to react!',
  bm: 'Ketuk penduduk kampung atau Aki untuk tindak balas!'
};

export function setupScene7(options = {}) {
  const {
    modelPath = './assets/models/scene7.glb',
    villagerPos = [0.22, 0.45, 0.15],
    akiPos = [-0.22, 0.5, 0.1],
    laughAudioPath = './assets/audio/villager_laugh.mp3',
    laughVolume = 0.9,
    angryAudioPath = null,
    angryVolume = 0.85,
    idleKeywords = ['idle', 'dle'],
    laughKeywords = ['laugh', 'laughing', 'giggle', 'chuckle', 'happy'],
    angryKeywords = ['angry', 'mad', 'scold', 'yell', 'shout', 'furious', 'rage'],
    minActionLoops = 1,
    extraVillagerCount = 3,
    extraVillagerOffsets = [
      [0.26, 0, 0.16],
      [-0.26, 0, 0.16],
      [0.3, 0, -0.16]
    ],
    showHint = true,
    hintColor = 0x4ade80,
    hintSize = 0.16,
    hintHeight = 0.14,
    hintReappearAfter = 0,
    showHintMessage = true,
    hintText = {},
    initialLang = 'murut',
    onAudioStateChange = null,
    onScene7Triggered = null
  } = options;

  let disposed = false;

  const group = new THREE.Group();
  const sceneHolder = new THREE.Group();
  group.add(sceneHolder);

  const mixers = [];
  const villagerIdleActions = [];
  const villagerLaughActions = [];
  const akiIdleActions = [];
  const akiAngryActions = [];

  const villagerTargets = [];
  const akiTargets = [];
  const villagerRoots = [];
  const cloneableVillagers = [];

  let gltfClips = [];
  let isActive = false;
  let actionTimer = 0;
  let actionDuration = 2.0;
  let nowTime = 0;

  // Lighting inside sceneHolder so it moves & rotates with the scene
  const moodLight = new THREE.PointLight(0xffe4b5, 1.4, 5);
  moodLight.position.set(0, 0.9, 0.4);
  sceneHolder.add(moodLight);

  const akiAngryLight = new THREE.PointLight(0xff3b30, 0.0, 2.5);
  akiAngryLight.position.set(akiPos[0], akiPos[1] + 0.35, akiPos[2] + 0.2);
  sceneHolder.add(akiAngryLight);

  // Floating Callouts inside sceneHolder
  const laughBaseY = villagerPos[1] + 0.32;
  const laughSprite = createCalloutSprite(
    'HAHAHA!',
    'rgba(20, 83, 45, 0.94)',
    '#4ade80',
    '#f0fdf4'
  );
  laughSprite.position.set(villagerPos[0], laughBaseY, villagerPos[2]);
  sceneHolder.add(laughSprite);

  const angryBaseY = akiPos[1] + 0.36;
  const angrySprite = createCalloutSprite(
    'GRRR!',
    'rgba(127, 29, 29, 0.94)',
    '#f87171',
    '#fef2f2'
  );
  angrySprite.position.set(akiPos[0], angryBaseY, akiPos[2]);
  sceneHolder.add(angrySprite);

  // Hint ring & tap ripple (matching Scene 2 & Scene 8)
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
  sceneHolder.add(hintSprite);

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
  sceneHolder.add(rippleSprite);

  let hintVisible = showHint;
  let rippleT = -1;
  let lastTapAt = 0;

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

  // Audio setup: Villager laugh SFX (+ optional Aki angry SFX)
  const laughAudio = laughAudioPath ? new Audio(encodeURI(laughAudioPath)) : null;
  if (laughAudio) {
    laughAudio.volume = laughVolume;
    laughAudio.preload = 'auto';
    laughAudio.addEventListener('error', () => {
      if (!disposed) console.warn('Could not load villager laugh audio:', laughAudio.src);
    });
  }

  const angryAudio = angryAudioPath ? new Audio(encodeURI(angryAudioPath)) : null;
  if (angryAudio) {
    angryAudio.volume = angryVolume;
    angryAudio.preload = 'auto';
    angryAudio.addEventListener('error', () => {
      if (!disposed) console.warn('Could not load Aki angry audio:', angryAudio.src);
    });
  }

  function hasNameKeyword(obj, keywords) {
    let curr = obj;
    while (curr) {
      const lower = (curr.name || '').toLowerCase();
      if (keywords.some((kw) => lower.includes(kw))) return true;
      curr = curr.parent;
    }
    return false;
  }

  function isExcludedAki(obj) {
    return hasNameKeyword(obj, ['aki']);
  }

  function getCharacterRoot(skinnedMesh, sceneRoot) {
    let curr = skinnedMesh;
    while (curr.parent && curr.parent !== sceneRoot) {
      curr = curr.parent;
    }
    return curr;
  }

  function collectTargetsAndVillagers(root) {
    villagerTargets.length = 0;
    akiTargets.length = 0;
    villagerRoots.length = 0;
    cloneableVillagers.length = 0;

    const seenRoots = new Set();

    root.traverse((obj) => {
      if (!obj.isMesh && !obj.isSkinnedMesh) return;

      if (isExcludedAki(obj)) {
        akiTargets.push(obj);
        return;
      }

      villagerTargets.push(obj);

      if (obj.isSkinnedMesh) {
        const charRoot = getCharacterRoot(obj, root);
        const excluded = isExcludedAki(obj) || isExcludedAki(charRoot);

        if (charRoot && !seenRoots.has(charRoot.uuid)) {
          seenRoots.add(charRoot.uuid);
          villagerRoots.push({
            obj: charRoot,
            basePos: charRoot.position.clone(),
            baseRot: charRoot.rotation.clone(),
            phase: villagerRoots.length * 1.3
          });

          if (!excluded) {
            cloneableVillagers.push(charRoot);
          }
        }
      }
    });
  }

  function transitionActions(fromActions, toActions, fadeDuration = 0.18) {
    toActions.forEach((toAct) => {
      toAct.enabled = true;
      toAct.paused = false;
      toAct.setEffectiveTimeScale(1.0);
      toAct.setEffectiveWeight(1.0);
      if (!toAct.isRunning()) {
        toAct.reset().fadeIn(fadeDuration).play();
      }
    });

    fromActions.forEach((fromAct) => {
      if (toActions.includes(fromAct)) return;
      if (fromAct.isRunning()) {
        fromAct.fadeOut(fadeDuration);
      }
    });
  }

  function applyScene7PoseState() {
    if (isActive) {
      if (villagerLaughActions.length > 0) {
        transitionActions(villagerIdleActions, villagerLaughActions, 0.16);
      }
      if (akiAngryActions.length > 0) {
        transitionActions(akiIdleActions, akiAngryActions, 0.16);
      }
    } else {
      if (villagerIdleActions.length > 0) {
        transitionActions(villagerLaughActions, villagerIdleActions, 0.22);
      }
      if (akiIdleActions.length > 0) {
        transitionActions(akiAngryActions, akiIdleActions, 0.22);
      }
    }
  }

  function registerActionsForRoot(animRoot, clips, staggerOffset = 0) {
    if (!clips || clips.length === 0) return;

    const rootMixer = new THREE.AnimationMixer(animRoot);
    mixers.push(rootMixer);

    const matchesAny = (clipName, keywords) => {
      const lower = (clipName || '').toLowerCase();
      return keywords.some((kw) => lower.includes(String(kw).toLowerCase()));
    };

    const idleClips = clips.filter((c) => matchesAny(c.name, idleKeywords));
    const laughClips = clips.filter((c) => matchesAny(c.name, laughKeywords));
    const angryClips = clips.filter((c) => matchesAny(c.name, angryKeywords));

    const trackedClips = [...laughClips, ...angryClips];
    if (trackedClips.length > 0) {
      const maxDur = trackedClips.reduce(
        (acc, clip) => Math.max(acc, clip.duration || 1.2),
        1.2
      );
      const loops = Math.max(1, Number(minActionLoops) || 1);
      actionDuration = Math.max(1.8, maxDur * loops);
    }

    const baseIdleClips = idleClips.length > 0 ? idleClips : [clips[0]];

    baseIdleClips.forEach((clip) => {
      const vIdle = rootMixer.clipAction(clip);
      vIdle.setLoop(THREE.LoopRepeat, Infinity);
      villagerIdleActions.push(vIdle);

      const aIdle = rootMixer.clipAction(clip);
      aIdle.setLoop(THREE.LoopRepeat, Infinity);
      akiIdleActions.push(aIdle);
    });

    laughClips.forEach((clip) => {
      const action = rootMixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      villagerLaughActions.push(action);
    });

    angryClips.forEach((clip) => {
      const action = rootMixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      akiAngryActions.push(action);
    });

    if (staggerOffset > 0) {
      rootMixer.update(staggerOffset);
    }
  }

  function spawnExtraVillagers() {
    if (extraVillagerCount <= 0 || cloneableVillagers.length === 0) {
      console.warn('[Scene7] No cloneable non-Aki villagers found.');
      return;
    }

    const fallbackAngles = [0.6, -0.6, 2.2, -2.2];

    for (let i = 0; i < extraVillagerCount; i++) {
      const sourceRoot = cloneableVillagers[i % cloneableVillagers.length];
      const clonedChar = cloneSkeleton(sourceRoot);
      clonedChar.name = `${sourceRoot.name || 'Villager'}_Clone_${i + 1}`;
      clonedChar.visible = true;

      clonedChar.position.copy(sourceRoot.position);
      clonedChar.rotation.copy(sourceRoot.rotation);
      clonedChar.scale.copy(sourceRoot.scale);

      const customOffset = extraVillagerOffsets[i];
      if (Array.isArray(customOffset)) {
        const [ox = 0, oy = 0, oz = 0] = customOffset;
        clonedChar.position.x += ox;
        clonedChar.position.y += oy;
        clonedChar.position.z += oz;
      } else {
        const angle = fallbackAngles[i % fallbackAngles.length];
        const radius = 0.28 + Math.floor(i / 4) * 0.1;
        clonedChar.position.x += Math.cos(angle) * radius;
        clonedChar.position.z += Math.sin(angle) * radius;
      }

      const targetParent = sourceRoot.parent || sceneHolder;
      targetParent.add(clonedChar);

      clonedChar.traverse((child) => {
        child.visible = true;
        if (child.isMesh || child.isSkinnedMesh) {
          villagerTargets.push(child);
        }
      });

      villagerRoots.push({
        obj: clonedChar,
        basePos: clonedChar.position.clone(),
        baseRot: clonedChar.rotation.clone(),
        phase: villagerRoots.length * 1.3
      });

      if (gltfClips.length > 0) {
        registerActionsForRoot(clonedChar, gltfClips, 0.25 * (i + 1));
      }
    }
  }

  // Load Scene 7 model
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.load(
    modelPath,
    (gltf) => {
      if (disposed) return;
      sceneHolder.add(gltf.scene);
      sceneHolder.updateMatrixWorld(true);

      collectTargetsAndVillagers(gltf.scene);

      console.log(
        '[Scene7] Animations in GLB:',
        (gltf.animations || []).map((c) => c.name || '(unnamed)')
      );

      mixers.length = 0;
      villagerIdleActions.length = 0;
      villagerLaughActions.length = 0;
      akiIdleActions.length = 0;
      akiAngryActions.length = 0;
      gltfClips = gltf.animations || [];

      if (gltfClips.length > 0) {
        registerActionsForRoot(gltf.scene, gltfClips, 0);
      }

      spawnExtraVillagers();

      isActive = false;
      applyScene7PoseState();

      console.log(`${modelPath} loaded successfully!`);
    },
    undefined,
    (error) => {
      console.error(`Error loading ${modelPath}:`, error);
    }
  );

  function triggerLaughAndAngry() {
    if (disposed) return;
    markInteracted();
    actionTimer = 0;
    laughSprite.visible = true;
    angrySprite.visible = true;
    akiAngryLight.intensity = 4.2;

    if (!isActive) {
      isActive = true;
      applyScene7PoseState();
    }

    if (laughAudio) {
      laughAudio.currentTime = 0;
      laughAudio.play().catch((err) => {
        console.warn('Villager laugh audio blocked until user interaction:', err);
      });
    }

    if (angryAudio) {
      angryAudio.currentTime = 0;
      angryAudio.play().catch((err) => {
        console.warn('Aki angry audio blocked until user interaction:', err);
      });
    }

    if (typeof onScene7Triggered === 'function') {
      onScene7Triggered(true);
    }
  }

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  function handleTap(clientX, clientY, camera, domElement) {
    if (disposed || !camera || !domElement) return 'none';

    sceneHolder.updateMatrixWorld(true);

    const rect = domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return 'none';

    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNdc, camera);

    if (villagerTargets.length > 0) {
      const villagerHits = raycaster.intersectObjects(villagerTargets, true);
      if (villagerHits.length > 0) {
        triggerLaughAndAngry();
        return 'villager';
      }
    }

    if (akiTargets.length > 0) {
      const akiHits = raycaster.intersectObjects(akiTargets, true);
      if (akiHits.length > 0) {
        triggerLaughAndAngry();
        return 'aki';
      }
    }

    return 'none';
  }

  const audioFiles = {
    murut: encodeURI('./assets/audio/murut/AR page 7 murut.mpeg'),
    bm: encodeURI('./assets/audio/malay/AR page 7 malay.mp3'),
    eng: encodeURI('./assets/audio/eng/AR page 7 eng.mp3')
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
    setHintVisible(false);
    if (laughAudio) {
      laughAudio.pause();
      laughAudio.currentTime = 0;
    }
    if (angryAudio) {
      angryAudio.pause();
      angryAudio.currentTime = 0;
    }
  }

  let prevElapsed = 0;
  function update(elapsedTime) {
    if (disposed) return;
    const delta = Math.min(Math.max(elapsedTime - prevElapsed, 0), 0.05);
    prevElapsed = elapsedTime;
    nowTime = elapsedTime;

    if (mixers.length > 0) {
      mixers.forEach((m) => m.update(delta));
    }

    if (
      hintReappearAfter > 0 &&
      !hintVisible &&
      !isActive &&
      lastTapAt > 0 &&
      elapsedTime - lastTapAt > hintReappearAfter
    ) {
      hintVisible = true;
    }

    hintSprite.visible = hintVisible;
    renderHint();

    if (hintVisible) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedTime * 3);
      const s = hintSize * (0.85 + 0.25 * pulse);
      hintSprite.scale.set(s, s, 1);
      hintSprite.position.set(villagerPos[0], villagerPos[1] + hintHeight, villagerPos[2]);
      hintMat.opacity = 0.5 + 0.4 * pulse;
    }

    if (rippleT >= 0) {
      rippleT += delta;
      const p = Math.min(1, rippleT / 0.6);
      const s = hintSize * (0.8 + 1.8 * p);
      rippleSprite.scale.set(s, s, 1);
      rippleSprite.position.set(villagerPos[0], villagerPos[1] + hintHeight, villagerPos[2]);
      rippleMat.opacity = (1 - p) * 0.8;
      if (p >= 1) {
        rippleT = -1;
        rippleSprite.visible = false;
      }
    }

    if (isActive) {
      actionTimer += delta;
      const progress = Math.min(1, actionTimer / actionDuration);

      const laughPop = 1 + Math.abs(Math.sin(elapsedTime * 11)) * 0.14;
      laughSprite.scale.set(0.48 * laughPop, 0.15 * laughPop, 1);
      laughSprite.position.y = laughBaseY + Math.abs(Math.sin(elapsedTime * 11)) * 0.025;

      angrySprite.position.x = akiPos[0] + Math.sin(elapsedTime * 34) * 0.014 * (1 - progress * 0.4);
      angrySprite.position.y = angryBaseY + Math.sin(elapsedTime * 16) * 0.01;
      akiAngryLight.intensity = 2.2 + Math.abs(Math.sin(elapsedTime * 15)) * 2.5 * (1 - progress * 0.4);

      if (actionTimer >= actionDuration) {
        isActive = false;
        laughSprite.visible = false;
        laughSprite.scale.set(0.48, 0.15, 1);
        angrySprite.visible = false;
        angrySprite.position.set(akiPos[0], angryBaseY, akiPos[2]);
        akiAngryLight.intensity = 0;
        applyScene7PoseState();

        if (typeof onScene7Triggered === 'function') {
          onScene7Triggered(false);
        }
      }
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;

    if (hintBox) {
      hintBox.remove();
      hintBox = null;
    }
    hintBoxShown = false;

    stopAllAudio();
    mixers.forEach((m) => m.stopAllAction());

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
    triggerLaughAndAngry,
    handleTap,
    setHintVisible,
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
