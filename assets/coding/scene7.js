import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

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
    initialLang = 'murut',
    onAudioStateChange = null,
    onScene7Triggered = null
  } = options;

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

  // Lighting: warm village light + angry crimson accent over Aki
  const moodLight = new THREE.PointLight(0xffe4b5, 1.4, 5);
  moodLight.position.set(0, 0.9, 0.4);
  group.add(moodLight);

  const akiAngryLight = new THREE.PointLight(0xff3b30, 0.0, 2.5);
  akiAngryLight.position.set(akiPos[0], akiPos[1] + 0.35, akiPos[2] + 0.2);
  group.add(akiAngryLight);

  // Floating Callouts: Villagers laughing vs. Aki angry
  const laughBaseY = villagerPos[1] + 0.32;
  const laughSprite = createCalloutSprite(
    'HAHAHA!',
    'rgba(20, 83, 45, 0.94)',
    '#4ade80',
    '#f0fdf4'
  );
  laughSprite.position.set(villagerPos[0], laughBaseY, villagerPos[2]);
  group.add(laughSprite);

  const angryBaseY = akiPos[1] + 0.36;
  const angrySprite = createCalloutSprite(
    'GRRR!',
    'rgba(127, 29, 29, 0.94)',
    '#f87171',
    '#fef2f2'
  );
  angrySprite.position.set(akiPos[0], angryBaseY, akiPos[2]);
  group.add(angrySprite);

  // Audio setup: Villager laugh SFX (+ optional Aki angry SFX)
  const laughAudio = laughAudioPath ? new Audio(encodeURI(laughAudioPath)) : null;
  if (laughAudio) {
    laughAudio.volume = laughVolume;
    laughAudio.preload = 'auto';
    laughAudio.addEventListener('error', () => {
      console.warn('Could not load villager laugh audio:', laughAudio.src);
    });
  }

  const angryAudio = angryAudioPath ? new Audio(encodeURI(angryAudioPath)) : null;
  if (angryAudio) {
    angryAudio.volume = angryVolume;
    angryAudio.preload = 'auto';
    angryAudio.addEventListener('error', () => {
      console.warn('Could not load Aki angry audio:', angryAudio.src);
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

  // Raycasting tap helper
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  function handleTap(clientX, clientY, camera, domElement) {
    if (!camera || !domElement) return 'none';

    const rect = domElement.getBoundingClientRect();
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

  // Narration Audio Setup (Murut / BM / Eng)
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

  function stopAllAudio() {
    stopNarration();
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
    const delta = Math.min(elapsedTime - prevElapsed, 0.05);
    prevElapsed = elapsedTime;

    if (mixers.length > 0) {
      mixers.forEach((m) => m.update(delta));
    }

    if (isActive) {
      actionTimer += delta;
      const progress = Math.min(1, actionTimer / actionDuration);

      // Laugh callout bounces cheerfully
      const laughPop = 1 + Math.abs(Math.sin(elapsedTime * 11)) * 0.14;
      laughSprite.scale.set(0.48 * laughPop, 0.15 * laughPop, 1);
      laughSprite.position.y = laughBaseY + Math.abs(Math.sin(elapsedTime * 11)) * 0.025;

      // Angry callout shakes sharply above Aki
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

  return {
    group,
    update,
    triggerLaughAndAngry,
    handleTap,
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