import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MindARThree } from 'mindar-image-three';

const container = document.getElementById('ar-container');
const statusEl = document.getElementById('ar-status');
const sceneSelect = document.getElementById('ar-scene-select');

const COMBINED_MIND_PATH = './assets/targets/markerAR.mind';

// +Math.PI / 2 stands +Y up perpendicular to the MindAR marker XY plane; use -Math.PI / 2 if inverted
const STAND_UP_ROTATION_X = Math.PI / 2;

// Larger scale so the 3D scene reads clearly on the marker
const MODEL_SCALE = 0.7;

// Forced fallback settings for Scene 11 when physical book target fails to track
const SCENE11_NUMBER = 11;
const SCENE11_AUTO_FORCE_DELAY_MS = 2500;
const FORCED_SCENE11_SCALE = 0.35;
const FORCED_SCENE11_OFFSET = new THREE.Vector3(0, -0.35, -1.65);

// Short grace period (ms) before showing "target lost" when moving camera/marker close
const TARGET_LOST_GRACE_MS = 350;

const MODEL_FOLDER = './assets/models/';
const CODING_FOLDER = './assets/coding/';
const AUDIO_BASE_FOLDER = './assets/audio/';
const TOTAL_SCENES = 12;

const LANG_CONFIG = {
  BM: { folder: 'malay', label: 'malay', sceneKey: 'bm' },
  ENG: { folder: 'eng', label: 'eng', sceneKey: 'eng' },
  MURUT: { folder: 'murut', label: 'murut', sceneKey: 'murut' },
};

const AUDIO_EXTENSIONS = ['mp3', 'mpeg'];

const scenes = Array.from({ length: TOTAL_SCENES }, (_, i) => ({
  num: i + 1,
  title: `Scene ${i + 1}`,
  src: `${MODEL_FOLDER}scene${i + 1}.glb`,
}));

const getAudioCandidates = (sceneNum, lang) => {
  const cfg = LANG_CONFIG[lang] || LANG_CONFIG.BM;
  return AUDIO_EXTENSIONS.map(
    (ext) => `${AUDIO_BASE_FOLDER}${cfg.folder}/AR page ${sceneNum} ${cfg.label}.${ext}`
  );
};

function normalizeLangKey(langInput) {
  if (!langInput) return 'MURUT';
  const upper = String(langInput).toUpperCase();
  if (upper === 'EN' || upper === 'ENG') return 'ENG';
  if (upper === 'MALAY' || upper === 'BM') return 'BM';
  if (upper === 'MURUT') return 'MURUT';
  return 'MURUT';
}

let mindarThree = null;
let activeSceneModule = null;
let currentSceneNumber = 1;
let currentLangKey = 'MURUT';
let isStarting = false;
let cleanupPointerListener = null;
let targetLostTimer = null;
let autoForceTimer = null;
let isForcedVisible = false;
let anchorRef = null;

const narrationAudio = new Audio();
narrationAudio.preload = 'none';
let activeAudioCandidates = [];
let activeAudioIndex = 0;

function setStatus(text) {
  if (statusEl) statusEl.textContent = text;
}

function notifyNarrationPlaying(playing) {
  document.dispatchEvent(
    new CustomEvent('ar-narration-state', {
      detail: { playing: Boolean(playing) },
    })
  );
}

narrationAudio.addEventListener('play', () => notifyNarrationPlaying(true));
narrationAudio.addEventListener('pause', () => notifyNarrationPlaying(false));
narrationAudio.addEventListener('ended', () => notifyNarrationPlaying(false));

async function tryPlayAudioCandidate(autoPlay = true) {
  if (activeAudioIndex >= activeAudioCandidates.length) return false;
  const rawSrc = activeAudioCandidates[activeAudioIndex];
  narrationAudio.src = encodeURI(rawSrc);
  narrationAudio.currentTime = 0;
  if (autoPlay) {
    narrationAudio.load();
  }

  if (!autoPlay) return false;
  try {
    await narrationAudio.play();
    return true;
  } catch {
    if (narrationAudio.error) {
      activeAudioIndex += 1;
      return await tryPlayAudioCandidate(true);
    }
    return false;
  }
}

narrationAudio.addEventListener('error', async () => {
  if (!activeAudioCandidates.length) return;
  activeAudioIndex += 1;
  if (activeAudioIndex < activeAudioCandidates.length) {
    await tryPlayAudioCandidate(!narrationAudio.paused);
  } else {
    notifyNarrationPlaying(false);
  }
});

export async function setARLanguage(langInput, autoPlay = false) {
  currentLangKey = normalizeLangKey(langInput);
  const cfg = LANG_CONFIG[currentLangKey] || LANG_CONFIG.MURUT;

  if (activeSceneModule?.audioController?.setLanguage) {
    activeSceneModule.audioController.setLanguage(cfg.sceneKey, false);
  } else if (typeof activeSceneModule?.setLanguage === 'function') {
    activeSceneModule.setLanguage(cfg.sceneKey, false);
  }

  narrationAudio.pause();
  narrationAudio.currentTime = 0;
  activeAudioCandidates = getAudioCandidates(currentSceneNumber, currentLangKey);
  activeAudioIndex = 0;

  if (autoPlay) {
    const played = await tryPlayAudioCandidate(true);
    notifyNarrationPlaying(played);
  } else {
    await tryPlayAudioCandidate(false);
    notifyNarrationPlaying(false);
  }
}

async function toggleARNarration(wantPlay, langInput) {
  if (langInput) {
    currentLangKey = normalizeLangKey(langInput);
  }
  const cfg = LANG_CONFIG[currentLangKey] || LANG_CONFIG.MURUT;

  if (!wantPlay) {
    narrationAudio.pause();
    if (activeSceneModule?.audioController?.pauseNarration) {
      activeSceneModule.audioController.pauseNarration();
    }
    notifyNarrationPlaying(false);
    return;
  }

  if (activeSceneModule?.audioController?.playNarration) {
    if (activeSceneModule.audioController.setLanguage) {
      activeSceneModule.audioController.setLanguage(cfg.sceneKey, false);
    }
    try {
      await activeSceneModule.audioController.playNarration();
      notifyNarrationPlaying(true);
      return;
    } catch {}
  }

  if (!activeAudioCandidates.length) {
    activeAudioCandidates = getAudioCandidates(currentSceneNumber, currentLangKey);
    activeAudioIndex = 0;
  }

  if (narrationAudio.src && narrationAudio.paused && narrationAudio.currentTime > 0 && !narrationAudio.ended) {
    try {
      await narrationAudio.play();
      notifyNarrationPlaying(true);
      return;
    } catch {}
  }

  const played = await tryPlayAudioCandidate(true);
  notifyNarrationPlaying(played);
}

function clearContainerVisuals({ removeMindarUI = true } = {}) {
  if (container) {
    container.classList.remove('is-running');
    const leftoverInContainer = container.querySelectorAll('canvas, video');
    leftoverInContainer.forEach((node) => {
      try {
        node.remove();
      } catch {}
    });
  }

  if (removeMindarUI) {
    const leftoverMindarUI = document.querySelectorAll(
      '.mindar-ui-overlay, .mindar-ui-loading, .mindar-ui-scanning, [class*="mindar-ui"]'
    );
    leftoverMindarUI.forEach((node) => {
      try {
        node.remove();
      } catch {}
    });
  }
}

function attachSceneToForcedCamera() {
  if (!mindarThree || !activeSceneModule?.group || currentSceneNumber !== SCENE11_NUMBER) return;
  const { scene, camera, renderer } = mindarThree;

  if (!scene.children.includes(camera)) {
    scene.add(camera);
  }

  activeSceneModule.group.removeFromParent();
  activeSceneModule.group.position.copy(FORCED_SCENE11_OFFSET);
  activeSceneModule.group.rotation.set(0.18, 0, 0);
  activeSceneModule.group.scale.setScalar(FORCED_SCENE11_SCALE);
  activeSceneModule.group.visible = true;
  camera.add(activeSceneModule.group);

  if (typeof activeSceneModule.attachGestures === 'function' && renderer?.domElement) {
    activeSceneModule.attachGestures(renderer.domElement, camera);
  }

  isForcedVisible = true;
  setStatus('Scene 11 dipaksa aktif (mod sandaran buku fizikal) — sapu kabus untuk melihat!');
}

function attachSceneToAnchor() {
  if (!anchorRef || !activeSceneModule?.group) return;
  activeSceneModule.group.removeFromParent();
  activeSceneModule.group.position.set(0, 0, 0);
  activeSceneModule.group.rotation.set(STAND_UP_ROTATION_X, 0, 0);
  activeSceneModule.group.scale.setScalar(MODEL_SCALE);
  activeSceneModule.group.visible = true;
  anchorRef.group.add(activeSceneModule.group);
  isForcedVisible = false;
}

export function forceScene11Now() {
  if (autoForceTimer) {
    clearTimeout(autoForceTimer);
    autoForceTimer = null;
  }
  if (currentSceneNumber === SCENE11_NUMBER && activeSceneModule?.group && mindarThree) {
    attachSceneToForcedCamera();
  }
}

window.forceScene11Now = forceScene11Now;

async function stopCurrentAR() {
  if (targetLostTimer) {
    clearTimeout(targetLostTimer);
    targetLostTimer = null;
  }
  if (autoForceTimer) {
    clearTimeout(autoForceTimer);
    autoForceTimer = null;
  }
  isForcedVisible = false;
  anchorRef = null;

  if (cleanupPointerListener) {
    cleanupPointerListener();
    cleanupPointerListener = null;
  }

  narrationAudio.pause();
  narrationAudio.currentTime = 0;
  notifyNarrationPlaying(false);

  if (activeSceneModule) {
    if (typeof activeSceneModule.dispose === 'function') {
      try {
        activeSceneModule.dispose();
      } catch (e) {
        console.warn('Semasa membersihkan modul scene:', e);
      }
    } else if (typeof activeSceneModule.stopAllAudio === 'function') {
      activeSceneModule.stopAllAudio();
    }
  }
  activeSceneModule = null;

  if (mindarThree) {
    try {
      mindarThree.renderer.setAnimationLoop(null);
    } catch {}

    try {
      const tracks = mindarThree.video?.srcObject?.getTracks?.() || [];
      tracks.forEach((track) => track.stop());
    } catch {}

    try {
      await mindarThree.stop();
    } catch (e) {
      console.warn('Semasa menghentikan sesi AR sebelumnya:', e);
    }
    mindarThree = null;
  }

  clearContainerVisuals({ removeMindarUI: true });
}

function triggerActiveSceneInteraction() {
  if (!activeSceneModule) return;

  if (typeof activeSceneModule.triggerStone === 'function') {
    activeSceneModule.triggerStone();
    return;
  }
  if (typeof activeSceneModule.triggerThunderstorm === 'function') {
    activeSceneModule.triggerThunderstorm();
    return;
  }
  if (typeof activeSceneModule.triggerLaughAndAngry === 'function') {
    activeSceneModule.triggerLaughAndAngry();
    return;
  }
  if (typeof activeSceneModule.triggerCelebration === 'function') {
    activeSceneModule.triggerCelebration();
    return;
  }
  if (typeof activeSceneModule.triggerInteraction === 'function') {
    activeSceneModule.triggerInteraction();
    return;
  }
  if (typeof activeSceneModule.handleTap === 'function') {
    const targetCanvas = mindarThree?.renderer?.domElement || container?.querySelector('canvas');
    if (targetCanvas && mindarThree?.camera) {
      mindarThree.scene?.updateMatrixWorld?.(true);
      const rect = targetCanvas.getBoundingClientRect();
      activeSceneModule.handleTap(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
        mindarThree.camera,
        targetCanvas
      );
    }
  }
}

async function startAR(event) {
  if (!container || isStarting) return;
  isStarting = true;

  if (event?.detail?.lang) {
    currentLangKey = normalizeLangKey(event.detail.lang);
  }

  const rawSceneNum = Number(event?.detail?.sceneNumber || sceneSelect?.value || 1);
  const sceneNumber = Math.min(TOTAL_SCENES, Math.max(1, rawSceneNum));
  currentSceneNumber = sceneNumber;
  const activeScene = scenes[sceneNumber - 1] || {
    num: sceneNumber,
    title: `Scene ${sceneNumber}`,
    src: `${MODEL_FOLDER}scene${sceneNumber}.glb`,
  };
  const targetIndex = Math.max(0, sceneNumber - 1);
  const cfg = LANG_CONFIG[currentLangKey] || LANG_CONFIG.MURUT;

  console.log(`[AR Debug] startAR dipanggil untuk ${activeScene.title} (targetIndex: ${targetIndex})`);

  try {
    await stopCurrentAR();
    setStatus(`Memuatkan target & meminta kamera untuk ${activeScene.title}...`);

    mindarThree = new MindARThree({
      container,
      imageTargetSrc: COMBINED_MIND_PATH,
      maxTrack: 1,
      filterMinCF: 0.001,
      filterBeta: 0.02,
      warmupTolerance: 3,
      missTolerance: 8,
    });

    const { renderer, scene, camera } = mindarThree;

    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 1.4);
    scene.add(hemiLight);

    const anchor = mindarThree.addAnchor(targetIndex);
    anchorRef = anchor;
    const modelPath = activeScene.src;
    activeAudioCandidates = getAudioCandidates(sceneNumber, currentLangKey);
    activeAudioIndex = 0;

    let sceneLoaded = false;
    try {
      const mod = await import(`${CODING_FOLDER}scene${sceneNumber}.js?v=${Date.now()}`);
      const setupFn = mod[`setupScene${sceneNumber}`] || mod.setupScene;

      if (typeof setupFn === 'function') {
        activeSceneModule = setupFn({
          modelPath,
          initialLang: cfg.sceneKey,
          audioCandidates: activeAudioCandidates,
          fireAudioPath: `${AUDIO_BASE_FOLDER}fire_crackle.mp3`,
          celebrateAudioPath: `${AUDIO_BASE_FOLDER}celebrate.mp3`,
        });
        if (activeSceneModule?.group) {
          activeSceneModule.group.rotation.x = STAND_UP_ROTATION_X;
          activeSceneModule.group.scale.setScalar(MODEL_SCALE);
          anchor.group.add(activeSceneModule.group);
          sceneLoaded = true;
        }
      }
    } catch (modErr) {
      console.warn(`${CODING_FOLDER}scene${sceneNumber}.js belum sedia atau gagal dimuatkan:`, modErr);
    }

    if (!sceneLoaded) {
      const loader = new GLTFLoader();
      loader.load(
        modelPath,
        (gltf) => {
          gltf.scene.scale.setScalar(MODEL_SCALE);
          gltf.scene.position.set(0, 0, 0);
          gltf.scene.rotation.x = STAND_UP_ROTATION_X;
          anchor.group.add(gltf.scene);
        },
        undefined,
        (err) => {
          console.warn(`Model 3D ${modelPath} belum dimuatkan:`, err);
        }
      );
    }

    let lastPointerTime = 0;
    const onPointerDown = (e) => {
      if (e.target && e.target.closest('button, a, select, input, .ar-page-switcher-bar, .ar-right-rail, .topbar')) {
        return;
      }

      const now = performance.now();
      if (now - lastPointerTime < 120) return;
      lastPointerTime = now;

      const targetCanvas = mindarThree?.renderer?.domElement || container?.querySelector('canvas');
      if (activeSceneModule && typeof activeSceneModule.handleTap === 'function' && targetCanvas && mindarThree?.camera) {
        mindarThree.scene?.updateMatrixWorld?.(true);
        const hit = activeSceneModule.handleTap(e.clientX, e.clientY, mindarThree.camera, targetCanvas);
        console.log('[AR Tap]', hit);
      }
    };

    const tapElement = renderer.domElement || container;
    tapElement.addEventListener('pointerdown', onPointerDown);
    cleanupPointerListener = () => {
      tapElement.removeEventListener('pointerdown', onPointerDown);
    };

    anchor.onTargetFound = () => {
      if (targetLostTimer) {
        clearTimeout(targetLostTimer);
        targetLostTimer = null;
      }
      if (autoForceTimer) {
        clearTimeout(autoForceTimer);
        autoForceTimer = null;
      }
      if (isForcedVisible) {
        attachSceneToAnchor();
      }
      setStatus(`Penanda ${activeScene.title} dikesan! Model AR aktif.`);
    };

    anchor.onTargetLost = () => {
      if (isForcedVisible) return;
      if (targetLostTimer) clearTimeout(targetLostTimer);
      targetLostTimer = setTimeout(() => {
        targetLostTimer = null;
        setStatus(`Halakan kamera ke penanda ${activeScene.title}...`);
      }, TARGET_LOST_GRACE_MS);
    };

    await mindarThree.start();
    await tryPlayAudioCandidate(false);

    container.classList.add('is-running');
    setStatus(`Kamera AR aktif (${activeScene.title}) — halakan ke penanda`);

    if (sceneNumber === SCENE11_NUMBER) {
      autoForceTimer = setTimeout(() => {
        autoForceTimer = null;
        if (!isForcedVisible && activeSceneModule?.group) {
          attachSceneToForcedCamera();
        }
      }, SCENE11_AUTO_FORCE_DELAY_MS);
    }

    const clock = new THREE.Clock();
    renderer.setAnimationLoop(() => {
      const elapsed = clock.getElapsedTime();
      if (activeSceneModule && typeof activeSceneModule.update === 'function') {
        activeSceneModule.update(elapsed);
      }
      renderer.render(scene, camera);
    });
  } catch (error) {
    console.error('Gagal memulakan AR:', error);
    clearContainerVisuals({ removeMindarUI: true });
    setStatus('Kamera gagal dibuka — semak kebenaran kamera, fail .mind, dan pelayan lokal (localhost/HTTPS).');
  } finally {
    isStarting = false;
  }
}

document.addEventListener('request-ar-start', (e) => {
  startAR(e);
});

document.addEventListener('request-ar-force-scene11', () => {
  forceScene11Now();
});

document.addEventListener('request-ar-language', (e) => {
  if (e?.detail?.lang) {
    setARLanguage(e.detail.lang, e.detail.autoPlay ?? false);
  }
});

document.addEventListener('request-ar-lang-change', (e) => {
  if (e?.detail?.lang) {
    setARLanguage(e.detail.lang, false);
  }
});

document.addEventListener('request-ar-narration-toggle', (e) => {
  toggleARNarration(Boolean(e?.detail?.wantPlay), e?.detail?.lang);
});

document.addEventListener('request-ar-interact', () => {
  triggerActiveSceneInteraction();
});

document.addEventListener('request-scene-interact', () => {
  triggerActiveSceneInteraction();
});
