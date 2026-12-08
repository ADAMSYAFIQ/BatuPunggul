import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

function createFlameTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createRadialGradient(64, 125, 6, 64, 110, 62);
  grad.addColorStop(0, 'rgba(255, 255, 220, 1)');
  grad.addColorStop(0.35, 'rgba(255, 165, 25, 0.9)');
  grad.addColorStop(0.75, 'rgba(235, 55, 10, 0.45)');
  grad.addColorStop(1, 'rgba(235, 55, 10, 0)');

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(64, 10);
  ctx.bezierCurveTo(108, 72, 112, 150, 64, 180);
  ctx.bezierCurveTo(16, 150, 20, 72, 64, 10);
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createSmokeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(215, 210, 205, 0.45)');
  grad.addColorStop(0.5, 'rgba(175, 170, 168, 0.22)');
  grad.addColorStop(1, 'rgba(150, 145, 145, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

// White ring used for the "tap here" hint and the tap ripple (same as Scene 1)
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

// Text of the "tap here" message. Murut is left for you to add (until then BM is shown):
// setupScene2({ hintText: { murut: '...' } })
const DEFAULT_HINT_TEXT = {
  eng: 'Tap the fireplace!',
  bm: 'Klik pada Api!'
};

export function setupScene2(options = {}) {
  const {
    modelPath = './assets/models/scene2_campfire.glb',
    fireplaceName = 'fireplace',
    campfirePos = [0, 0.02, 0],
    fireAudioPath = './assets/audio/fire_crackle.mp3',
    fireVolume = 0.45,
    celebrateAudioPath = './assets/audio/celebrate.mp3',
    celebrateVolume = 0.85,
    danceKeyword = 'dance',
    idleKeywords = ['idle', 'dle'],
    extraVillagerCount = 4,
    extraVillagerOffsets = [
      [0.34, 0, 0.22],
      [-0.34, 0, 0.22],
      [0.38, 0, -0.2],
      [-0.38, 0, -0.2]
    ],
    tapFireplaceToDance = true,
    // "Tap the fire" hint (a pulsing ring over the fire until the first tap, like Scene 1)
    showHint = true,
    hintColor = 0xffc857, // warm amber
    hintSize = 0.14, // ring size, about the size of the tap area around the fire
    hintHeight = 0.06, // height above the fire's base
    hintReappearAfter = 0, // seconds without a tap before the hint comes back (0 = never)
    showHintMessage = true, // a short text message at the bottom of the screen, in the chosen language
    hintText = {}, // your own wording per language: { murut: '...', bm: '...', eng: '...' }
    initialLang = 'murut',
    onAudioStateChange = null,
    onCelebrateToggle = null
  } = options;

  const group = new THREE.Group();
  const sceneHolder = new THREE.Group();
  group.add(sceneHolder);

  const mixers = [];
  const danceActions = [];
  const idleActions = [];
  let gltfClips = [];
  let isDancing = false;
  let stokeTimer = 0;
  let nowTime = 0; // elapsed time, updated every frame

  const firePos = new THREE.Vector3(...campfirePos);
  let fireplaceTarget = null;
  const villagerTargets = [];
  const villagerRoots = [];
  const cloneableVillagers = [];

  // Fire light
  const fireLight = new THREE.PointLight(0xff8822, 3.5, 4);
  fireLight.position.copy(firePos).add(new THREE.Vector3(0, 0.05, 0));
  group.add(fireLight);

  // Flame sprites
  const flameTex = createFlameTexture();
  const flames = [];
  const flameOffsets = [
    [0, 0.025, 0, 0.04, 0.06],
    [-0.01, 0.022, 0.006, 0.03, 0.045],
    [0.01, 0.022, -0.006, 0.03, 0.045]
  ];

  flameOffsets.forEach(([ox, oy, oz, w, h]) => {
    const mat = new THREE.SpriteMaterial({
      map: flameTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(w, h, 1);
    sprite.position.set(firePos.x + ox, firePos.y + oy, firePos.z + oz);
    group.add(sprite);
    flames.push({ sprite, ox, oy, oz, w, h });
  });

  // "Tap here" hint: a pulsing ring over the fire until the first tap, then a ripple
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
  group.add(hintSprite);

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
  group.add(rippleSprite);

  let hintVisible = showHint;
  let rippleT = -1;
  let lastTapAt = 0;

  // Called on the first tap (and every tap after): hides the hint and shows a ripple
  function markInteracted() {
    hintVisible = false;
    lastTapAt = nowTime;
    if (showHint) {
      rippleT = 0;
      rippleSprite.visible = true;
    }
  }

  // The text message ("Tap the fireplace!") at the bottom of the screen, like the info card in Scene 1
  const hintMessages = { ...DEFAULT_HINT_TEXT, ...hintText };
  let hintBox = null;
  let hintBoxShown = false;
  let hintBoxLang = '';

  function ensureHintBox() {
    if (!showHintMessage || typeof document === 'undefined') return null;
    if (hintBox) return hintBox;
    hintBox = document.createElement('div');
    Object.assign(hintBox.style, {
      position: 'fixed',
      left: '50%',
      bottom: '18px',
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
      zIndex: '30',
      display: 'none',
      opacity: '0',
      transition: 'opacity 0.3s',
      pointerEvents: 'none',
      boxShadow: '0 6px 20px rgba(0, 0, 0, 0.35)'
    });
    document.body.appendChild(hintBox);
    return hintBox;
  }

  // Shows or hides the message to match the ring, and keeps its language up to date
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
        // next frame, so the fade-in plays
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

  // Subtle smoke wisps above the fire
  const smokeTex = createSmokeTexture();
  const smokeCount = 10;
  const smokeHeight = 0.22;
  const smokes = [];

  function resetSmokeWisp(wisp, randomProgress = false) {
    const progress = randomProgress ? Math.random() : 0;
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.random() * 0.015;
    wisp.baseX = firePos.x + Math.cos(angle) * radius;
    wisp.baseZ = firePos.z + Math.sin(angle) * radius;
    wisp.progress = progress;
    wisp.speed = 0.22 + Math.random() * 0.1;
    wisp.driftPhase = Math.random() * Math.PI * 2;
    wisp.baseSize = 0.026 + Math.random() * 0.014;
    wisp.maxOpacity = 0.14 + Math.random() * 0.08;
  }

  for (let i = 0; i < smokeCount; i++) {
    const mat = new THREE.SpriteMaterial({
      map: smokeTex,
      transparent: true,
      opacity: 0,
      depthWrite: false
    });
    const sprite = new THREE.Sprite(mat);
    group.add(sprite);

    const wisp = {
      sprite,
      mat,
      baseX: firePos.x,
      baseZ: firePos.z,
      progress: 0,
      speed: 0.25,
      driftPhase: 0,
      baseSize: 0.03,
      maxOpacity: 0.18
    };
    resetSmokeWisp(wisp, true);
    smokes.push(wisp);
  }

  // Rising sparks
  const sparkCount = 60;
  const sparkPositions = new Float32Array(sparkCount * 3);
  for (let i = 0; i < sparkCount; i++) {
    sparkPositions[i * 3] = firePos.x + (Math.random() - 0.5) * 0.03;
    sparkPositions[i * 3 + 1] = firePos.y + Math.random() * 0.18;
    sparkPositions[i * 3 + 2] = firePos.z + (Math.random() - 0.5) * 0.03;
  }
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  const sparks = new THREE.Points(
    sparkGeo,
    new THREE.PointsMaterial({
      color: 0xffcc55,
      size: 0.012,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  group.add(sparks);

  // Audio setup: Fire crackle (ambient loop) + Celebration dance music
  const fireAudio = fireAudioPath ? new Audio(encodeURI(fireAudioPath)) : null;
  if (fireAudio) {
    fireAudio.loop = true;
    fireAudio.volume = fireVolume;
  }

  const celebrateAudio = celebrateAudioPath ? new Audio(encodeURI(celebrateAudioPath)) : null;
  if (celebrateAudio) {
    celebrateAudio.loop = true;
    celebrateAudio.volume = celebrateVolume;
  }

  function startFireCrackle() {
    if (fireAudio && fireAudio.paused) {
      fireAudio.play().catch(() => {});
    }
  }

  function applyVillagerPoseState() {
    if (mixers.length === 0) return;

    if (isDancing) {
      idleActions.forEach((act) => act.stop());
      danceActions.forEach((act) => {
        act.paused = false;
        act.timeScale = 1.15;
        if (!act.isRunning()) {
          act.reset().play();
        }
      });
    } else if (idleActions.length > 0) {
      danceActions.forEach((act) => act.stop());
      idleActions.forEach((act) => {
        act.paused = false;
        act.timeScale = 1.0;
        if (!act.isRunning()) {
          act.reset().play();
        }
      });
    } else {
      danceActions.forEach((act) => {
        act.reset();
        act.play();
        act.paused = true;
      });
    }
  }

  function registerActionsForRoot(animRoot, clips, staggerOffset = 0) {
    if (!clips || clips.length === 0) return;

    const charMixer = new THREE.AnimationMixer(animRoot);
    mixers.push(charMixer);

    const foundDanceClips = clips.filter((c) =>
      c.name.toLowerCase().includes(danceKeyword.toLowerCase())
    );
    const foundIdleClips = clips.filter((c) => {
      const lower = c.name.toLowerCase();
      return idleKeywords.some((kw) => lower.includes(kw.toLowerCase()));
    });

    const clipsForDance = foundDanceClips.length > 0 ? foundDanceClips : [clips[0]];

    clipsForDance.forEach((clip) => {
      const action = charMixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      danceActions.push(action);
    });

    foundIdleClips.forEach((clip) => {
      const action = charMixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      idleActions.push(action);
    });

    isDancing = false;
    applyVillagerPoseState();
    if (staggerOffset > 0) {
      charMixer.update(staggerOffset);
    }
  }

  function isExcludedAki(obj) {
    let curr = obj;
    while (curr) {
      if ((curr.name || '').toLowerCase().includes('aki')) return true;
      curr = curr.parent;
    }
    return false;
  }

  function getCharacterRoot(skinnedMesh, sceneRoot) {
    let curr = skinnedMesh;
    while (curr.parent && curr.parent !== sceneRoot) {
      curr = curr.parent;
    }
    return curr;
  }

  function collectInteractiveTargets(root) {
    villagerTargets.length = 0;
    villagerRoots.length = 0;
    cloneableVillagers.length = 0;
    fireplaceTarget = null;

    const seenRoots = new Set();

    root.traverse((obj) => {
      const nameLower = (obj.name || '').toLowerCase();

      if (
        !fireplaceTarget &&
        (nameLower.includes(fireplaceName.toLowerCase()) ||
          nameLower.includes('fire') ||
          nameLower.includes('hearth'))
      ) {
        fireplaceTarget = obj;
      }

      if (obj.isSkinnedMesh) {
        const charRoot = getCharacterRoot(obj, root);
        const excluded = isExcludedAki(obj) || isExcludedAki(charRoot);

        if (!excluded) {
          villagerTargets.push(obj);
        }

        if (charRoot && !seenRoots.has(charRoot.uuid)) {
          seenRoots.add(charRoot.uuid);
          villagerRoots.push({
            obj: charRoot,
            basePos: charRoot.position.clone(),
            baseRot: charRoot.rotation.clone(),
            phase: villagerRoots.length * 1.4
          });

          if (!excluded) {
            cloneableVillagers.push(charRoot);
          }
        }
      }
    });
  }

  function spawnExtraVillagers() {
    if (extraVillagerCount <= 0 || cloneableVillagers.length === 0) {
      console.warn('[Scene2] No cloneable non-Aki villagers found.');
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
        const radius = 0.38 + Math.floor(i / 4) * 0.12;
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
        phase: villagerRoots.length * 1.4
      });

      if (gltfClips.length > 0) {
        registerActionsForRoot(clonedChar, gltfClips, 0.3 * (i + 1));
      }
    }
  }

  // Load GLB
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.load(
    modelPath,
    (gltf) => {
      sceneHolder.add(gltf.scene);
      sceneHolder.updateMatrixWorld(true);

      collectInteractiveTargets(gltf.scene);

      console.log(
        '[Scene2] Animations in GLB:',
        (gltf.animations || []).map((c) => c.name || '(unnamed)')
      );
      console.log(
        '[Scene2] Cloneable villagers found:',
        cloneableVillagers.map((v) => v.name || '(unnamed)')
      );
      console.log(
        '[Scene2] Fireplace target found:',
        fireplaceTarget ? fireplaceTarget.name || '(unnamed)' : 'none (using firePos radius)'
      );

      if (fireplaceTarget) {
        fireplaceTarget.getWorldPosition(firePos);
        fireLight.position.set(firePos.x, firePos.y + 0.05, firePos.z);
        flames.forEach((f) => {
          f.sprite.position.set(firePos.x + f.ox, firePos.y + f.oy, firePos.z + f.oz);
        });
        smokes.forEach((wisp) => resetSmokeWisp(wisp, true));
        const attr = sparkGeo.getAttribute('position');
        for (let i = 0; i < sparkCount; i++) {
          attr.setXYZ(
            i,
            firePos.x + (Math.random() - 0.5) * 0.03,
            firePos.y + Math.random() * 0.18,
            firePos.z + (Math.random() - 0.5) * 0.03
          );
        }
        attr.needsUpdate = true;
      }

      mixers.length = 0;
      danceActions.length = 0;
      idleActions.length = 0;
      gltfClips = gltf.animations || [];

      if (gltfClips.length > 0) {
        registerActionsForRoot(gltf.scene, gltfClips, 0);
      }

      spawnExtraVillagers();
      startFireCrackle();
    },
    undefined,
    (err) => console.error(`Error loading ${modelPath}:`, err)
  );

  function triggerCelebration(forceState = null) {
    startFireCrackle();
    markInteracted();

    isDancing = typeof forceState === 'boolean' ? forceState : !isDancing;
    stokeTimer = isDancing ? 1.0 : 0.35;

    applyVillagerPoseState();

    if (celebrateAudio) {
      if (isDancing) {
        celebrateAudio.currentTime = 0;
        celebrateAudio.play().catch(() => {});
      } else {
        celebrateAudio.pause();
        celebrateAudio.currentTime = 0;
      }
    }

    if (typeof onCelebrateToggle === 'function') {
      onCelebrateToggle(isDancing);
    }
  }

  function stokeFire(duration = 0.9) {
    startFireCrackle();
    markInteracted();
    stokeTimer = Math.max(stokeTimer, duration);
  }

  // Raycasting helper for tapping fireplace (and villagers)
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  function handleTap(clientX, clientY, camera, domElement) {
    if (!camera || !domElement) return 'none';

    startFireCrackle();

    const rect = domElement.getBoundingClientRect();
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNdc, camera);

    if (fireplaceTarget) {
      const fireHits = raycaster.intersectObject(fireplaceTarget, true);
      if (fireHits.length > 0) {
        if (tapFireplaceToDance) {
          triggerCelebration();
          return 'villager';
        }
        stokeFire(1.0);
        return 'campfire';
      }
    }

    const distToFire = raycaster.ray.distanceToPoint(
      firePos.clone().add(new THREE.Vector3(0, 0.03, 0))
    );
    if (distToFire < 0.065) {
      if (tapFireplaceToDance) {
        triggerCelebration();
        return 'villager';
      }
      stokeFire(1.0);
      return 'campfire';
    }

    if (villagerTargets.length > 0) {
      const villagerHits = raycaster.intersectObjects(villagerTargets, true);
      if (villagerHits.length > 0) {
        triggerCelebration();
        return 'villager';
      }
    }

    return 'none';
  }

  // Narration audio
  const audioFiles = {
    murut: encodeURI('./assets/audio/murut/AR page 2 murut.mpeg'),
    bm: encodeURI('./assets/audio/malay/AR page 2 malay.mp3'),
    eng: encodeURI('./assets/audio/eng/AR page 2 eng.mp3')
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
    renderHint(); // the message follows the selected language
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
    setHintVisible(false);
    if (celebrateAudio) {
      celebrateAudio.pause();
      celebrateAudio.currentTime = 0;
    }
    if (fireAudio) {
      fireAudio.pause();
      fireAudio.currentTime = 0;
    }
    if (isDancing) {
      isDancing = false;
      applyVillagerPoseState();
      if (typeof onCelebrateToggle === 'function') {
        onCelebrateToggle(false);
      }
    }
  }

  let prevTime = 0;
  function update(elapsedTime) {
    const delta = Math.min(elapsedTime - prevTime, 0.05);
    prevTime = elapsedTime;
    nowTime = elapsedTime;

    if (mixers.length > 0) {
      mixers.forEach((m) => m.update(delta));
    }

    villagerRoots.forEach((v, idx) => {
      if (idx === 0) return;
      if (isDancing) {
        const beat = elapsedTime * 8.0 + v.phase;
        v.obj.position.y = v.basePos.y + Math.abs(Math.sin(beat)) * 0.004;
        v.obj.rotation.z = v.baseRot.z + Math.sin(beat * 0.5) * 0.08;
        v.obj.rotation.x = v.baseRot.x + Math.cos(beat) * 0.05;
      } else {
        v.obj.position.lerp(v.basePos, 0.25);
        v.obj.rotation.x = THREE.MathUtils.lerp(v.obj.rotation.x, v.baseRot.x, 0.25);
        v.obj.rotation.z = THREE.MathUtils.lerp(v.obj.rotation.z, v.baseRot.z, 0.25);
      }
    });

    if (stokeTimer > 0) {
      stokeTimer = Math.max(0, stokeTimer - delta);
    }

    const boost = isDancing ? 1.35 : stokeTimer > 0 ? 1.55 : 1.0;
    fireLight.intensity = (3.2 + Math.sin(elapsedTime * 14) * 0.6) * boost;

    flames.forEach((f, idx) => {
      const flicker = 0.85 + Math.sin(elapsedTime * 13 + idx * 1.7) * 0.2;
      f.sprite.scale.set(f.w, f.h * flicker * boost, 1);
    });

    // "Tap the fire" hint: pulses until the first tap (and can come back if nobody taps for a while)
    if (
      hintReappearAfter > 0 &&
      !hintVisible &&
      !isDancing &&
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
      hintSprite.position.set(firePos.x, firePos.y + hintHeight, firePos.z);
      hintMat.opacity = 0.5 + 0.4 * pulse;
    }

    // Ripple that spreads out from the fire when it is tapped
    if (rippleT >= 0) {
      rippleT += delta;
      const p = Math.min(1, rippleT / 0.6);
      const s = hintSize * (0.8 + 1.8 * p);
      rippleSprite.scale.set(s, s, 1);
      rippleSprite.position.set(firePos.x, firePos.y + hintHeight, firePos.z);
      rippleMat.opacity = (1 - p) * 0.8;
      if (p >= 1) {
        rippleT = -1;
        rippleSprite.visible = false;
      }
    }

    smokes.forEach((wisp) => {
      wisp.progress += wisp.speed * (0.85 + (boost - 1) * 0.3) * delta;
      if (wisp.progress >= 1) {
        resetSmokeWisp(wisp, false);
      }

      const p = wisp.progress;
      const swayX = Math.sin(elapsedTime * 1.6 + wisp.driftPhase) * (0.012 + p * 0.02);
      const swayZ = Math.cos(elapsedTime * 1.3 + wisp.driftPhase) * (0.012 + p * 0.02);

      wisp.sprite.position.set(
        wisp.baseX + swayX,
        firePos.y + 0.045 + p * smokeHeight,
        wisp.baseZ + swayZ
      );

      const scale = wisp.baseSize * (0.7 + p * 1.35);
      wisp.sprite.scale.set(scale, scale, 1);

      const fadeIn = Math.min(1, p * 4);
      const fadeOut = Math.max(0, 1 - Math.pow((p - 0.35) / 0.65, 1.4));
      wisp.mat.opacity = wisp.maxOpacity * fadeIn * fadeOut;
    });

    const attr = sparkGeo.getAttribute('position');
    for (let i = 0; i < sparkCount; i++) {
      let x = attr.getX(i) + Math.sin(elapsedTime * 4 + i) * 0.01 * delta;
      let y = attr.getY(i) + 0.1 * boost * delta;
      let z = attr.getZ(i) + Math.cos(elapsedTime * 4 + i) * 0.01 * delta;

      if (y > firePos.y + 0.18) {
        x = firePos.x + (Math.random() - 0.5) * 0.03;
        y = firePos.y + 0.01;
        z = firePos.z + (Math.random() - 0.5) * 0.03;
      }
      attr.setXYZ(i, x, y, z);
    }
    attr.needsUpdate = true;
  }

  // Call when leaving this scene: removes the message from the page and frees what the scene used
  function dispose() {
    if (hintBox) {
      hintBox.remove();
      hintBox = null;
    }
    hintBoxShown = false;
    narrationAudio.pause();
    if (celebrateAudio) celebrateAudio.pause();
    if (fireAudio) fireAudio.pause();
    mixers.forEach((m) => m.stopAllAction());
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
    group.removeFromParent();
  }

  return {
    group,
    update,
    triggerCelebration,
    stokeFire,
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
