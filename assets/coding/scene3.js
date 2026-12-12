import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

// Works on every browser (ctx.roundRect is missing on older iPhones)
function roundedRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function createSmokeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(210, 216, 226, 0.72)');
  grad.addColorStop(0.5, 'rgba(145, 152, 166, 0.38)');
  grad.addColorStop(1, 'rgba(110, 116, 128, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createAshBedTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Outer charred black ring
  const outerGrad = ctx.createRadialGradient(128, 128, 20, 128, 128, 122);
  outerGrad.addColorStop(0, 'rgba(30, 32, 36, 0.95)');
  outerGrad.addColorStop(0.65, 'rgba(20, 21, 24, 0.9)');
  outerGrad.addColorStop(1, 'rgba(20, 21, 24, 0)');

  ctx.fillStyle = outerGrad;
  ctx.beginPath();
  ctx.arc(128, 128, 122, 0, Math.PI * 2);
  ctx.fill();

  // Inner pale gray-white ash pile
  const ashGrad = ctx.createRadialGradient(128, 128, 4, 128, 128, 68);
  ashGrad.addColorStop(0, 'rgba(195, 198, 204, 0.85)');
  ashGrad.addColorStop(0.6, 'rgba(120, 124, 132, 0.55)');
  ashGrad.addColorStop(1, 'rgba(80, 84, 92, 0)');

  ctx.fillStyle = ashGrad;
  ctx.beginPath();
  ctx.arc(128, 128, 68, 0, Math.PI * 2);
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

// White ring used for the "tap here" hint and the tap ripple (same as Scenes 1 and 2)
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

// The shout bubble. The text can be changed later, so it follows the selected language.
function createCallout(
  text = 'HELP!',
  bgColor = 'rgba(127, 29, 29, 0.94)',
  borderColor = '#f87171'
) {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 132;
  const ctx = canvas.getContext('2d');

  const r = 26;
  const pad = 12;
  const w = canvas.width - pad * 2;
  const h = canvas.height - pad * 2;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  function draw(newText) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = bgColor;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 6;
    roundedRectPath(ctx, pad, pad, w, h, r);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fef2f2';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Shrink the text until it fits inside the bubble
    let size = 50;
    ctx.font = `bold ${size}px sans-serif`;
    while (ctx.measureText && ctx.measureText(newText).width > w - 36 && size > 24) {
      size -= 2;
      ctx.font = `bold ${size}px sans-serif`;
    }
    ctx.fillText(newText, canvas.width / 2, canvas.height / 2 + 2);
    texture.needsUpdate = true;
  }
  draw(text);

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false
  });

  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.46, 0.16, 1);
  sprite.visible = false;
  return { sprite, draw };
}

// Wording of the shout bubble and the "tap here" message. Murut is left for you to add
// (until then BM is shown): setupScene3({ calloutText: { murut: '...' }, hintText: { murut: '...' } })
const DEFAULT_CALLOUT_TEXT = {
  eng: 'Embers! Help!',
  bm: 'Api! Tolong!'
};
const DEFAULT_HINT_TEXT = {
  eng: 'Tap the villagers to shout for fire!',
  bm: 'Ketuk penduduk kampung untuk minta Api!'
};

export function setupScene3(options = {}) {
  const {
    modelPath = './assets/models/scene3.glb',
    fireplaceName = 'fireplace',
    fireplacePos = [0, 0.02, 0],
    aftermathScale = 1.0,
    villagerPos = [0.2, 0.45, 0.15],
    nightWindAudioPath = './assets/audio/night_wind.mp3',
    nightWindVolume = 0.35,
    villagerShoutAudioPath = './assets/audio/villager_shout.mp3',
    villagerShoutVolume = 0.9,
    idleKeywords = ['idle', 'dle'],
    yellingKeywords = ['yelling', 'yell'],
    shoutingKeywords = ['shouthing', 'shouting', 'shout'],
    talkKeywords = ['talk', 'speak', 'chat'],
    minHelpLoops = 1,
    extraVillagerCount = 3,
    extraVillagerOffsets = [
      [0.24, 0, 0.16],
      [-0.24, 0, 0.16],
      [0.28, 0, -0.16]
    ],
    tapAnywhereToShout = false, // false: only tapping a villager makes them shout (true = any mesh, like before)
    // The shout travels across the river: a soft echo that fades away
    riverEcho = true,
    echoDelay = 0.55, // seconds between echoes
    echoLevel = 0.35, // how loud the echo is
    // "Tap the villagers" hint: a pulsing ring over each villager and a message at the bottom
    showHint = true,
    hintColor = 0xffc857, // warm amber
    hintSize = 0.1,
    hintHeight = 0.07, // height above the top of each villager
    hintReappearAfter = 0, // seconds without a shout before the hint comes back (0 = never)
    showHintMessage = true,
    hintText = {}, // your own wording per language: { murut: '...', bm: '...', eng: '...' }
    calloutText = {}, // your own wording of the shout bubble per language
    initialLang = 'murut',
    onAudioStateChange = null,
    onFireYellTriggered = null
  } = options;

  let disposed = false;

  const group = new THREE.Group();
  const sceneHolder = new THREE.Group();
  group.add(sceneHolder);

  const mixers = [];
  const girlIdleActions = [];
  const girlYellingActions = [];
  const boyIdleActions = [];
  const boyShoutingActions = [];
  const akiIdleActions = [];
  const akiTalkActions = [];

  const villagerTargets = [];
  const akiTargets = [];
  const villagerRoots = [];
  const cloneableVillagers = [];

  let fireplaceTarget = null;
  const firePos = new THREE.Vector3(...fireplacePos);
  let smokeBoostTimer = 0;

  let gltfClips = [];
  let isYelling = false;
  let isAkiTalking = false;
  let yellTimer = 0;
  let yellDuration = 1.2;
  let talkTimer = 0;
  const talkDuration = 1.8;
  let nowTime = 0; // elapsed time, updated every frame

  // Aftermath effect group: charred ash pit + rising smoke wisps + floating cooled ash
  const aftermathGroup = new THREE.Group();
  aftermathGroup.position.copy(firePos);
  group.add(aftermathGroup);

  const ashBedTex = createAshBedTexture();
  const ashBedGeo = new THREE.PlaneGeometry(0.18 * aftermathScale, 0.18 * aftermathScale);
  ashBedGeo.rotateX(-Math.PI / 2);
  const ashBedMat = new THREE.MeshBasicMaterial({
    map: ashBedTex,
    transparent: true,
    opacity: 0.92,
    depthWrite: false
  });
  const ashBed = new THREE.Mesh(ashBedGeo, ashBedMat);
  ashBed.position.y = 0.004;
  aftermathGroup.add(ashBed);

  // Faint cold/dying ember tint right over the ash center
  const coldEmberLight = new THREE.PointLight(0x52658f, 0.65, 1.8);
  coldEmberLight.position.set(0, 0.04 * aftermathScale, 0);
  aftermathGroup.add(coldEmberLight);

  // Rising smoke wisps from the extinguished fire
  const smokeTex = createSmokeTexture();
  const smokeCount = 14;
  const smokeHeight = 0.28 * aftermathScale;
  const smokes = [];

  function resetSmokeWisp(wisp, randomProgress = false) {
    const progress = randomProgress ? Math.random() : 0;
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.random() * 0.035 * aftermathScale;
    wisp.baseX = Math.cos(angle) * radius;
    wisp.baseZ = Math.sin(angle) * radius;
    wisp.progress = progress;
    wisp.speed = 0.16 + Math.random() * 0.08;
    wisp.driftPhase = Math.random() * Math.PI * 2;
    wisp.baseSize = (0.055 + Math.random() * 0.03) * aftermathScale;
    wisp.maxOpacity = 0.42 + Math.random() * 0.16;
  }

  for (let i = 0; i < smokeCount; i++) {
    const mat = new THREE.SpriteMaterial({
      map: smokeTex,
      transparent: true,
      opacity: 0,
      depthWrite: false
    });
    const sprite = new THREE.Sprite(mat);
    aftermathGroup.add(sprite);

    const wisp = {
      sprite,
      mat,
      baseX: 0,
      baseZ: 0,
      progress: 0,
      speed: 0.18,
      driftPhase: 0,
      baseSize: 0.06 * aftermathScale,
      maxOpacity: 0.45
    };
    resetSmokeWisp(wisp, true);
    smokes.push(wisp);
  }

  // Floating cooled ash flakes drifting upward from the dead pit
  const ashParticleCount = 36;
  const ashPositions = new Float32Array(ashParticleCount * 3);
  for (let i = 0; i < ashParticleCount; i++) {
    ashPositions[i * 3] = (Math.random() - 0.5) * 0.08 * aftermathScale;
    ashPositions[i * 3 + 1] = Math.random() * 0.22 * aftermathScale;
    ashPositions[i * 3 + 2] = (Math.random() - 0.5) * 0.08 * aftermathScale;
  }
  const ashGeo = new THREE.BufferGeometry();
  ashGeo.setAttribute('position', new THREE.BufferAttribute(ashPositions, 3));
  const ashFlakes = new THREE.Points(
    ashGeo,
    new THREE.PointsMaterial({
      color: 0x9ca3af,
      size: 0.014 * aftermathScale,
      transparent: true,
      opacity: 0.75,
      depthWrite: false
    })
  );
  aftermathGroup.add(ashFlakes);

  function syncAftermathPosition() {
    aftermathGroup.position.copy(firePos);
    smokes.forEach((wisp) => resetSmokeWisp(wisp, true));
  }

  function puffColdSmoke(duration = 1.4) {
    smokeBoostTimer = Math.max(smokeBoostTimer, duration);
  }

  // Cool night alarm light + floating callout
  const alarmLight = new THREE.PointLight(0x7aa2f7, 1.4, 5);
  alarmLight.position.set(villagerPos[0], villagerPos[1] + 0.5, villagerPos[2] + 0.3);
  group.add(alarmLight);

  const calloutBaseY = villagerPos[1] + 0.32;
  const calloutMessages = { ...DEFAULT_CALLOUT_TEXT, ...calloutText };
  const callout = createCallout(calloutMessages.bm || calloutMessages.eng || 'HELP!');
  const yellSprite = callout.sprite;
  yellSprite.position.set(villagerPos[0], calloutBaseY, villagerPos[2]);
  group.add(yellSprite);

  /* ---------- "Tap the villagers" hint: rings over each villager and a message ---------- */

  const ringTex = createRingTexture();
  const hintRings = []; // { sprite, mat, ripple, rippleMat, rippleT, x, y, z, phase }
  let hintVisible = showHint;
  let lastShoutAt = 0;

  function clearHintRings() {
    hintRings.forEach((h) => {
      group.remove(h.sprite);
      group.remove(h.ripple);
      h.mat.dispose();
      h.rippleMat.dispose();
    });
    hintRings.length = 0;
  }

  // One ring above the head of every villager (not Aki), built after the model and the clones exist
  function buildHintRings() {
    clearHintRings();
    group.updateMatrixWorld(true);
    villagerRoots.forEach((v, idx) => {
      const box = new THREE.Box3().setFromObject(v.obj);
      if (box.isEmpty()) return;
      const a = group.worldToLocal(box.min.clone());
      const b = group.worldToLocal(box.max.clone());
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
      sprite.visible = hintVisible;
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
        x: (a.x + b.x) / 2,
        y: Math.max(a.y, b.y) + hintHeight,
        z: (a.z + b.z) / 2,
        phase: idx * 0.9
      });
    });
  }

  // Called when the villagers shout: hides the hint and ripples out from every ring
  function markInteracted() {
    hintVisible = false;
    lastShoutAt = nowTime;
    if (showHint) {
      hintRings.forEach((h) => {
        h.rippleT = 0;
        h.ripple.visible = true;
      });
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

  // Shows or hides the message to match the rings, and keeps its language up to date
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
        }, 20); // next frame, so the fade-in plays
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
    hintRings.forEach((h) => {
      h.sprite.visible = hintVisible;
    });
    renderHint();
  }

  /* ---------- Audio: night wind, villager shout (with a river echo) ---------- */

  const nightWindAudio = nightWindAudioPath
    ? new Audio(encodeURI(nightWindAudioPath))
    : null;
  if (nightWindAudio) {
    nightWindAudio.loop = true;
    nightWindAudio.volume = nightWindVolume;
    nightWindAudio.preload = 'auto';
  }

  const villagerShoutAudio = villagerShoutAudioPath
    ? new Audio(encodeURI(villagerShoutAudioPath))
    : null;
  if (villagerShoutAudio) {
    villagerShoutAudio.volume = villagerShoutVolume;
    villagerShoutAudio.preload = 'auto';
    villagerShoutAudio.addEventListener('error', () => {
      if (disposed) return;
      console.warn('Could not load villager shout audio:', villagerShoutAudio.src);
    });
  }

  function startNightWind() {
    if (nightWindAudio && nightWindAudio.paused) {
      nightWindAudio.play().catch(() => {});
    }
  }

  // Sends the shout through a soft echo, like a voice carried over the river.
  // Needs a tap to start; if anything fails the shout simply plays without the echo.
  let audioCtx = null;
  let echoReady = false;
  let echoFailed = false;

  function setupEcho() {
    if (!riverEcho || echoReady || echoFailed || !villagerShoutAudio || disposed) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) {
        echoFailed = true;
        return;
      }
      audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const src = audioCtx.createMediaElementSource(villagerShoutAudio);
      const dry = audioCtx.createGain();
      dry.gain.value = 1;
      const delay = audioCtx.createDelay(1.5);
      delay.delayTime.value = echoDelay;
      const feedback = audioCtx.createGain();
      feedback.gain.value = 0.38;
      const tone = audioCtx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 2200; // distance takes the sharpness out of a voice
      const wet = audioCtx.createGain();
      wet.gain.value = echoLevel;

      src.connect(dry);
      dry.connect(audioCtx.destination);
      src.connect(delay);
      delay.connect(tone);
      tone.connect(wet);
      wet.connect(audioCtx.destination);
      tone.connect(feedback);
      feedback.connect(delay);
      echoReady = true;
    } catch (err) {
      echoFailed = true;
      console.warn('River echo not available:', err);
    }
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

  function getVillagerGender(obj) {
    if (hasNameKeyword(obj, ['girl', 'female', 'woman', 'lady'])) return 'girl';
    if (hasNameKeyword(obj, ['boy', 'male', 'man', 'guy'])) return 'boy';
    return 'unknown';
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
    fireplaceTarget = null;

    const seenRoots = new Set();

    root.traverse((obj) => {
      const nameLower = (obj.name || '').toLowerCase();

      if (
        !fireplaceTarget &&
        (nameLower.includes(fireplaceName.toLowerCase()) ||
          nameLower.includes('fire') ||
          nameLower.includes('hearth') ||
          nameLower.includes('ash'))
      ) {
        fireplaceTarget = obj;
      }

      if (!obj.isMesh && !obj.isSkinnedMesh) return;

      if (isExcludedAki(obj)) {
        akiTargets.push(obj);
        return;
      }

      // Only the villagers themselves react to a tap (the ground and houses do not)
      if (obj.isSkinnedMesh || tapAnywhereToShout) {
        villagerTargets.push(obj);
      }

      if (obj.isSkinnedMesh) {
        const charRoot = getCharacterRoot(obj, root);
        const excluded = isExcludedAki(obj) || isExcludedAki(charRoot);

        if (charRoot && !seenRoots.has(charRoot.uuid)) {
          seenRoots.add(charRoot.uuid);
          villagerRoots.push({
            obj: charRoot,
            gender:
              getVillagerGender(charRoot) !== 'unknown'
                ? getVillagerGender(charRoot)
                : getVillagerGender(obj),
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

  function applyVillagerState() {
    const allIdle = [...girlIdleActions, ...boyIdleActions];
    const allCallout = [...girlYellingActions, ...boyShoutingActions];

    if (isYelling && allCallout.length > 0) {
      transitionActions(allIdle, allCallout, 0.16);
    } else if (allIdle.length > 0) {
      transitionActions(allCallout, allIdle, 0.2);
    }
  }

  function applyAkiState() {
    if (isAkiTalking && akiTalkActions.length > 0) {
      transitionActions(akiIdleActions, akiTalkActions, 0.16);
    } else if (akiIdleActions.length > 0) {
      transitionActions(akiTalkActions, akiIdleActions, 0.2);
    }
  }

  function registerActionsForRoot(animRoot, clips, gender = 'unknown', staggerOffset = 0) {
    if (!clips || clips.length === 0) return;

    const rootMixer = new THREE.AnimationMixer(animRoot);
    mixers.push(rootMixer);

    const matchesAny = (clipName, keywords) => {
      const lower = (clipName || '').toLowerCase();
      return keywords.some((kw) => lower.includes(String(kw).toLowerCase()));
    };

    const idleClips = clips.filter((c) => matchesAny(c.name, idleKeywords));
    const yellingClips = clips.filter((c) => matchesAny(c.name, yellingKeywords));
    const shoutingClips = clips.filter((c) => matchesAny(c.name, shoutingKeywords));
    const talkClips = clips.filter((c) => matchesAny(c.name, talkKeywords));

    const girlClips = yellingClips.length > 0 ? yellingClips : shoutingClips;
    const boyClips = shoutingClips.length > 0 ? shoutingClips : yellingClips;

    const activeCalloutClips = [...girlClips, ...boyClips];
    if (activeCalloutClips.length > 0) {
      const maxClipDuration = activeCalloutClips.reduce(
        (maxDur, clip) => Math.max(maxDur, clip.duration || 1.0),
        1.0
      );
      const loopsNeeded = Math.max(1, Number(minHelpLoops) || 1);
      yellDuration = maxClipDuration * loopsNeeded;
    }

    const baseIdleClips = idleClips.length > 0 ? idleClips : [clips[0]];

    if (gender === 'girl') {
      baseIdleClips.forEach((clip) => {
        const action = rootMixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        girlIdleActions.push(action);
      });
      girlClips.forEach((clip) => {
        const action = rootMixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        girlYellingActions.push(action);
      });
    } else if (gender === 'boy') {
      baseIdleClips.forEach((clip) => {
        const action = rootMixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        boyIdleActions.push(action);
      });
      boyClips.forEach((clip) => {
        const action = rootMixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        boyShoutingActions.push(action);
      });
    } else {
      baseIdleClips.forEach((clip) => {
        const action = rootMixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        girlIdleActions.push(action);
        boyIdleActions.push(action);
      });
      girlClips.forEach((clip) => {
        const action = rootMixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        girlYellingActions.push(action);
      });
      boyClips.forEach((clip) => {
        const action = rootMixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        boyShoutingActions.push(action);
      });
    }

    baseIdleClips.forEach((clip) => {
      const action = rootMixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      akiIdleActions.push(action);
    });

    (talkClips.length > 0 ? talkClips : baseIdleClips).forEach((clip) => {
      const action = rootMixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      akiTalkActions.push(action);
    });

    if (staggerOffset > 0) {
      rootMixer.update(staggerOffset);
    }
  }

  function spawnExtraVillagers() {
    if (extraVillagerCount <= 0 || cloneableVillagers.length === 0) {
      console.warn('[Scene3] No cloneable non-Aki villagers found.');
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
        if (child.isSkinnedMesh || (tapAnywhereToShout && child.isMesh)) {
          villagerTargets.push(child);
        }
      });

      const cloneGender = getVillagerGender(clonedChar);
      villagerRoots.push({
        obj: clonedChar,
        gender: cloneGender,
        basePos: clonedChar.position.clone(),
        baseRot: clonedChar.rotation.clone(),
        phase: villagerRoots.length * 1.4
      });

      if (gltfClips.length > 0) {
        registerActionsForRoot(clonedChar, gltfClips, cloneGender, 0.3 * (i + 1));
      }
    }
  }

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

      collectTargetsAndVillagers(gltf.scene);

      if (fireplaceTarget) {
        fireplaceTarget.getWorldPosition(firePos);
      } else {
        console.warn('[Scene3] No fireplace mesh found by name; using fireplacePos:', firePos);
      }
      syncAftermathPosition();

      mixers.length = 0;
      girlIdleActions.length = 0;
      girlYellingActions.length = 0;
      boyIdleActions.length = 0;
      boyShoutingActions.length = 0;
      akiIdleActions.length = 0;
      akiTalkActions.length = 0;
      gltfClips = gltf.animations || [];

      if (gltfClips.length > 0) {
        registerActionsForRoot(gltf.scene, gltfClips, 'unknown', 0);
      }

      spawnExtraVillagers();
      buildHintRings();

      isYelling = false;
      isAkiTalking = false;
      applyVillagerState();
      applyAkiState();
      startNightWind();

      console.log(`${modelPath} loaded successfully!`);
    },
    undefined,
    (error) => {
      console.error(`Error loading ${modelPath}:`, error);
    }
  );

  function triggerAkiTalk() {
    startNightWind();
    talkTimer = 0;
    if (!isAkiTalking) {
      isAkiTalking = true;
      applyAkiState();
    }
  }

  function triggerVillagerShout() {
    if (disposed) return;
    startNightWind();
    markInteracted();
    yellTimer = 0;
    yellSprite.visible = true;
    alarmLight.color.setHex(0xff5533);
    alarmLight.intensity = 5.5;
    puffColdSmoke(1.6);

    triggerAkiTalk();

    if (!isYelling) {
      isYelling = true;
      applyVillagerState();
    }

    if (villagerShoutAudio) {
      setupEcho(); // the shout travels over the river
      villagerShoutAudio.currentTime = 0;
      villagerShoutAudio.play().catch((err) => {
        console.warn('Villager shout audio blocked until user interaction:', err);
      });
    }

    if (typeof onFireYellTriggered === 'function') {
      onFireYellTriggered(true);
    }
  }

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  function handleTap(clientX, clientY, camera, domElement) {
    if (!camera || !domElement) return 'none';
    startNightWind();

    const rect = domElement.getBoundingClientRect();
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNdc, camera);

    if (fireplaceTarget) {
      const fireHits = raycaster.intersectObject(fireplaceTarget, true);
      if (fireHits.length > 0) {
        puffColdSmoke(1.6);
        return 'campfire';
      }
    }

    const distToFire = raycaster.ray.distanceToPoint(
      firePos.clone().add(new THREE.Vector3(0, 0.02 * aftermathScale, 0))
    );
    if (distToFire < 0.09 * aftermathScale) {
      puffColdSmoke(1.6);
      return 'campfire';
    }

    if (villagerTargets.length > 0) {
      const villagerHits = raycaster.intersectObjects(villagerTargets, true);
      if (villagerHits.length > 0) {
        triggerVillagerShout();
        return 'villager';
      }
    }

    if (akiTargets.length > 0) {
      const akiHits = raycaster.intersectObjects(akiTargets, true);
      if (akiHits.length > 0) {
        triggerAkiTalk();
        return 'aki';
      }
    }

    return 'none';
  }

  // Narration Audio Setup (Murut / BM / Eng)
  const audioFiles = {
    murut: encodeURI('./assets/audio/murut/AR page 3 murut.mpeg'),
    bm: encodeURI('./assets/audio/malay/AR page 3 malay.mp3'),
    eng: encodeURI('./assets/audio/eng/AR page 3 eng.mp3')
  };

  let currentLang = audioFiles[initialLang] ? initialLang : 'murut';
  const narrationAudio = new Audio(audioFiles[currentLang]);
  narrationAudio.preload = 'auto';

  // The shout bubble follows the selected language
  function applyCalloutText() {
    callout.draw(calloutMessages[currentLang] || calloutMessages.bm || calloutMessages.eng || 'HELP!');
  }
  applyCalloutText();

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
    applyCalloutText();
    renderHint(); // the hint message follows the selected language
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
    if (nightWindAudio) {
      nightWindAudio.pause();
      nightWindAudio.currentTime = 0;
    }
    if (villagerShoutAudio) {
      villagerShoutAudio.pause();
      villagerShoutAudio.currentTime = 0;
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

    if (smokeBoostTimer > 0) {
      smokeBoostTimer = Math.max(0, smokeBoostTimer - delta);
    }

    const smokeMult = smokeBoostTimer > 0 ? 1.8 : 1.0;
    coldEmberLight.intensity = 0.55 + Math.sin(elapsedTime * 3.0) * 0.15;

    smokes.forEach((wisp) => {
      wisp.progress += wisp.speed * smokeMult * delta;
      if (wisp.progress >= 1) {
        resetSmokeWisp(wisp, false);
      }

      const p = wisp.progress;
      const swayX =
        Math.sin(elapsedTime * 1.3 + wisp.driftPhase) * (0.02 + p * 0.035) * aftermathScale;
      const swayZ =
        Math.cos(elapsedTime * 1.1 + wisp.driftPhase) * (0.02 + p * 0.035) * aftermathScale;

      wisp.sprite.position.set(
        wisp.baseX + swayX,
        0.015 * aftermathScale + p * smokeHeight,
        wisp.baseZ + swayZ
      );

      const scale = wisp.baseSize * (0.75 + p * 1.5);
      wisp.sprite.scale.set(scale, scale, 1);

      const fadeIn = Math.min(1, p * 4);
      const fadeOut = Math.max(0, 1 - Math.pow((p - 0.25) / 0.75, 1.3));
      wisp.mat.opacity = Math.min(0.85, wisp.maxOpacity * smokeMult * fadeIn * fadeOut);
    });

    const ashAttr = ashGeo.getAttribute('position');
    const maxAshY = 0.24 * aftermathScale;
    for (let i = 0; i < ashParticleCount; i++) {
      let x = ashAttr.getX(i) + Math.sin(elapsedTime * 2.5 + i) * 0.015 * aftermathScale * delta;
      let y = ashAttr.getY(i) + 0.055 * aftermathScale * smokeMult * delta;
      let z = ashAttr.getZ(i) + Math.cos(elapsedTime * 2.2 + i) * 0.015 * aftermathScale * delta;

      if (y > maxAshY) {
        x = (Math.random() - 0.5) * 0.08 * aftermathScale;
        y = 0.01 * aftermathScale;
        z = (Math.random() - 0.5) * 0.08 * aftermathScale;
      }
      ashAttr.setXYZ(i, x, y, z);
    }
    ashAttr.needsUpdate = true;

    if (isAkiTalking) {
      talkTimer += delta;
      if (talkTimer >= talkDuration) {
        isAkiTalking = false;
        applyAkiState();
      }
    }

    if (isYelling) {
      yellTimer += delta;
      const progress = Math.min(1, yellTimer / yellDuration);

      const popScale = 1 + Math.sin(progress * Math.PI) * 0.22;
      yellSprite.scale.set(0.46 * popScale, 0.16 * popScale, 1);
      yellSprite.position.y = calloutBaseY + Math.sin(elapsedTime * 14) * 0.015;

      // A steady, calm throb (about 2 to 3 times a second), never a fast flicker
      alarmLight.intensity =
        2.0 + Math.abs(Math.sin(elapsedTime * 7.5)) * 3.5 * (1 - progress * 0.5);

      if (yellTimer >= yellDuration) {
        isYelling = false;
        yellSprite.visible = false;
        yellSprite.scale.set(0.46, 0.16, 1);
        alarmLight.color.setHex(0x7aa2f7);
        alarmLight.intensity = 1.4;
        applyVillagerState();

        if (typeof onFireYellTriggered === 'function') {
          onFireYellTriggered(false);
        }
      }
    }

    // "Tap the villagers" hint: rings pulse over every villager until the first shout
    if (
      hintReappearAfter > 0 &&
      !hintVisible &&
      !isYelling &&
      lastShoutAt > 0 &&
      elapsedTime - lastShoutAt > hintReappearAfter
    ) {
      hintVisible = true;
    }
    renderHint();
    hintRings.forEach((h) => {
      h.sprite.visible = hintVisible;
      if (hintVisible) {
        const pulse = 0.5 + 0.5 * Math.sin(elapsedTime * 3 + h.phase);
        const s = hintSize * (0.85 + 0.25 * pulse);
        h.sprite.scale.set(s, s, 1);
        h.sprite.position.set(h.x, h.y, h.z);
        h.mat.opacity = 0.5 + 0.4 * pulse;
      }
      // Ripple that spreads out from each ring when the villagers shout
      if (h.rippleT >= 0) {
        h.rippleT += delta;
        const p = Math.min(1, h.rippleT / 0.6);
        const s = hintSize * (0.8 + 1.8 * p);
        h.ripple.scale.set(s, s, 1);
        h.ripple.position.set(h.x, h.y, h.z);
        h.rippleMat.opacity = (1 - p) * 0.8;
        if (p >= 1) {
          h.rippleT = -1;
          h.ripple.visible = false;
        }
      }
    });
  }

  // Call when leaving this scene: removes the message from the page and frees what the scene used
  function dispose() {
    if (disposed) return;
    disposed = true;

    if (hintBox) {
      hintBox.remove();
      hintBox = null;
    }
    hintBoxShown = false;

    narrationAudio.pause();
    narrationAudio.removeAttribute('src');
    narrationAudio.load();
    if (nightWindAudio) nightWindAudio.pause();
    if (villagerShoutAudio) villagerShoutAudio.pause();
    if (audioCtx && audioCtx.close) audioCtx.close().catch(() => {});
    audioCtx = null;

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
    puffColdSmoke,
    triggerFireYell: triggerVillagerShout,
    triggerVillagerShout,
    triggerAkiTalk,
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
