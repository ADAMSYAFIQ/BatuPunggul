import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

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

export function setupScene9(options = {}) {
  const {
    modelPath = './assets/models/scene9_escape.glb',
    escapeCenter = [0, 0.02, 0],
    runKeywords = ['run', 'running', 'gallop', 'sprint'],
    idleKeywords = ['idle', 'dle', 'walk'],
    initialLang = 'murut',
    onAudioStateChange = null,
    onRunToggle = null
  } = options;

  const group = new THREE.Group();
  const sceneHolder = new THREE.Group();
  group.add(sceneHolder);

  let mixer = null;
  const runActions = [];
  const fallbackActions = [];
  let isRunningEscape = true;
  let boostTimer = 0;

  const basePos = new THREE.Vector3(...escapeCenter);
  const characterTargets = [];
  const characterRoots = [];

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

  function applyEscapeState() {
    if (!mixer) return;

    const targetActions = runActions.length > 0 ? runActions : fallbackActions;
    const inactiveActions =
      runActions.length > 0 ? fallbackActions : [];

    inactiveActions.forEach((act) => act.stop());

    targetActions.forEach((act) => {
      act.setLoop(THREE.LoopRepeat, Infinity);
      act.clampWhenFinished = false;
      act.paused = !isRunningEscape;
      act.timeScale = boostTimer > 0 ? 1.45 : 1.15;
      if (!act.isRunning()) {
        act.reset().play();
      }
    });
  }

  function collectCharacters(root) {
    characterTargets.length = 0;
    characterRoots.length = 0;
    const seenRoots = new Set();

    root.traverse((obj) => {
      if (obj.isSkinnedMesh) {
        characterTargets.push(obj);
        const charRoot = obj.skeleton?.bones?.[0]?.parent || obj.parent || obj;
        if (charRoot && !seenRoots.has(charRoot.uuid)) {
          seenRoots.add(charRoot.uuid);
          characterRoots.push({
            obj: charRoot,
            basePos: charRoot.position.clone(),
            baseRot: charRoot.rotation.clone(),
            phase: characterRoots.length * 1.2
          });
        }
      } else if (obj.isMesh) {
        let curr = obj;
        while (curr) {
          const n = (curr.name || '').toLowerCase();
          if (
            n.includes('armature') ||
            n.includes('magun') ||
            n.includes('aki') ||
            n.includes('dog') ||
            n.includes('chicken') ||
            n.includes('bird') ||
            n.includes('char')
          ) {
            characterTargets.push(obj);
            break;
          }
          curr = curr.parent;
        }
      }
    });
  }

  // Load GLB
  const loader = new GLTFLoader();
  loader.load(
    modelPath,
    (gltf) => {
      sceneHolder.add(gltf.scene);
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

      runActions.length = 0;
      fallbackActions.length = 0;

      if (gltf.animations && gltf.animations.length > 0) {
        mixer = new THREE.AnimationMixer(gltf.scene);

        gltf.animations.forEach((clip) => {
          const lower = clip.name.toLowerCase();
          const action = mixer.clipAction(clip);

          if (runKeywords.some((kw) => lower.includes(kw.toLowerCase()))) {
            runActions.push(action);
          } else if (idleKeywords.some((kw) => lower.includes(kw.toLowerCase()))) {
            fallbackActions.push(action);
          } else {
            // Treat remaining character escape clips as running if no explicit run clip matched
            if (runActions.length === 0) {
              runActions.push(action);
            } else {
              fallbackActions.push(action);
            }
          }
        });

        isRunningEscape = true;
        applyEscapeState();
      }
    },
    undefined,
    (err) => console.error(`Error loading ${modelPath}:`, err)
  );

  function toggleRun(forceState = null) {
    isRunningEscape = typeof forceState === 'boolean' ? forceState : !isRunningEscape;
    if (isRunningEscape) {
      boostTimer = 0.75;
    }
    applyEscapeState();

    if (typeof onRunToggle === 'function') {
      onRunToggle(isRunningEscape);
    }
  }

  function triggerSprintBurst(duration = 0.8) {
    isRunningEscape = true;
    boostTimer = Math.max(boostTimer, duration);
    applyEscapeState();
  }

  // Raycaster for tapping characters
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

  // Narration audio (Scene 9)
  const audioFiles = {
    murut: encodeURI('./assets/audio/murut/AR page 9 murut.mpeg'),
    bm: encodeURI('./assets/audio/malay/AR page 9 malay.mp3'),
    eng: encodeURI('./assets/audio/eng/AR page 9 eng.mp3')
  };

  let currentLang = audioFiles[initialLang] ? initialLang : 'murut';
  const narrationAudio = new Audio(audioFiles[currentLang]);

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
  }

  let prevTime = 0;
  function update(elapsedTime) {
    const delta = Math.min(elapsedTime - prevTime, 0.05);
    prevTime = elapsedTime;

    if (boostTimer > 0) {
      boostTimer = Math.max(0, boostTimer - delta);
      applyEscapeState();
    }

    if (mixer) {
      mixer.update(delta);
    }

    // Subtle kicked-up dust puffs when characters are running
    const dustFactor = isRunningEscape ? (boostTimer > 0 ? 1.5 : 1.0) : 0.15;
    dusts.forEach((puff) => {
      puff.progress += puff.speed * dustFactor * delta;
      if (puff.progress >= 1) {
        resetDustPuff(puff, false);
      }

      const p = puff.progress;
      puff.sprite.position.set(
        basePos.x + puff.offsetX + puff.driftX * p,
        basePos.y + 0.006 + p * 0.032,
        basePos.z + puff.offsetZ
      );

      const scale = puff.baseSize * (0.65 + p * 1.15);
      puff.sprite.scale.set(scale, scale, 1);

      const fadeIn = Math.min(1, p * 4);
      const fadeOut = Math.max(0, 1 - Math.pow((p - 0.3) / 0.7, 1.4));
      puff.mat.opacity = puff.maxOpacity * dustFactor * fadeIn * fadeOut;
    });
  }

  return {
    group,
    update,
    toggleRun,
    triggerSprintBurst,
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