import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MindARThree } from 'mindar-image-three';

const container = document.getElementById('ar-container');
const statusEl = document.getElementById('ar-status');
const sceneSelect = document.getElementById('ar-scene-select');

const COMBINED_MIND_PATH = './assets/targets/markerAR.mind';

// +Math.PI / 2 stands +Y up perpendicular to the MindAR marker XY plane; use -Math.PI / 2 if inverted
const STAND_UP_ROTATION_X = Math.PI / 2;

// Smaller scale (closer to tutorial's compact proportions) prevents top-heavy wobble on an A5 marker
const MODEL_SCALE = 0.6;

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
  if (!langInput) return 'BM';
  const upper = String(langInput).toUpperCase();
  if (upper === 'EN' || upper === 'ENG') return 'ENG';
  if (upper === 'MALAY' || upper === 'BM') return 'BM';
  if (upper === 'MURUT') return 'MURUT';
  return 'BM';
}

let mindarThree = null;
let activeSceneModule = null;
let currentSceneNumber = 1;
let currentLangKey = 'BM';
let isStarting = false;
let cleanupPointerListener = null;

const narrationAudio = new Audio();
narrationAudio.preload = 'auto';
let activeAudioCandidates = [];
let activeAudioIndex = 0;

function setStatus(text) {
  if (statusEl) statusEl.textContent = text;
}

async function tryPlayAudioCandidate(autoPlay = true) {
  if (activeAudioIndex >= activeAudioCandidates.length) return;
  const rawSrc = activeAudioCandidates[activeAudioIndex];
  narrationAudio.src = encodeURI(rawSrc);
  narrationAudio.currentTime = 0;
  narrationAudio.load();

  if (!autoPlay) return;
  try {
    await narrationAudio.play();
  } catch {
    if (narrationAudio.error) {
      activeAudioIndex += 1;
      await tryPlayAudioCandidate(true);
    }
  }
}

narrationAudio.addEventListener('error', async () => {
  if (!activeAudioCandidates.length) return;
  activeAudioIndex += 1;
  if (activeAudioIndex < activeAudioCandidates.length) {
    await tryPlayAudioCandidate(!narrationAudio.paused);
  }
});

export async function setARLanguage(langInput, autoPlay = true) {
  currentLangKey = normalizeLangKey(langInput);
  const cfg = LANG_CONFIG[currentLangKey] || LANG_CONFIG.BM;

  if (activeSceneModule?.audioController?.setLanguage) {
    activeSceneModule.audioController.setLanguage(cfg.sceneKey, false);
  } else if (typeof activeSceneModule?.setLanguage === 'function') {
    activeSceneModule.setLanguage(cfg.sceneKey, false);
  }

  narrationAudio.pause();
  activeAudioCandidates = getAudioCandidates(currentSceneNumber, currentLangKey);
  activeAudioIndex = 0;
  await tryPlayAudioCandidate(autoPlay);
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

async function stopCurrentAR() {
  if (cleanupPointerListener) {
    cleanupPointerListener();
    cleanupPointerListener = null;
  }

  narrationAudio.pause();
  narrationAudio.currentTime = 0;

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

  if (typeof activeSceneModule.triggerThunderstorm === 'function') {
    activeSceneModule.triggerThunderstorm();
    return;
  }
  if (typeof activeSceneModule.triggerLaughAndAngry === 'function') {
    activeSceneModule.triggerLaughAndAngry();
    return;
  }
  if (typeof activeSceneModule.triggerInteraction === 'function') {
    activeSceneModule.triggerInteraction();
    return;
  }
  if (typeof activeSceneModule.handleTap === 'function') {
    const targetCanvas = mindarThree?.renderer?.domElement || container?.querySelector('canvas');
    if (targetCanvas && mindarThree?.camera) {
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
  const cfg = LANG_CONFIG[currentLangKey] || LANG_CONFIG.BM;

  console.log(`[AR Debug] startAR dipanggil untuk ${activeScene.title} (targetIndex: ${targetIndex})`);

  try {
    await stopCurrentAR();
    setStatus(`Memuatkan target & meminta kamera untuk ${activeScene.title}...`);

    // MindAR built-in OneEuroFilter smoothing (filterMinCF & filterBeta) stops jitter natively
    mindarThree = new MindARThree({
      container,
      imageTargetSrc: COMBINED_MIND_PATH,
      maxTrack: 1,
      filterMinCF: 0.0001,
      filterBeta: 0.001,
    });

    const { renderer, scene, camera } = mindarThree;

    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 1.4);
    scene.add(hemiLight);

    const anchor = mindarThree.addAnchor(targetIndex);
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

    const onPointerDown = (e) => {
      if (e.target && e.target.closest('button, a, select, input, .ar-page-switcher-bar, .ar-right-rail, .topbar')) {
        return;
      }

      const targetCanvas = mindarThree?.renderer?.domElement || container?.querySelector('canvas');
      if (activeSceneModule && typeof activeSceneModule.handleTap === 'function' && targetCanvas) {
        const hit = activeSceneModule.handleTap(e.clientX, e.clientY, camera, targetCanvas);
        console.log('[AR Tap]', hit);
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    cleanupPointerListener = () => {
      document.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
    };

    anchor.onTargetFound = () => {
      setStatus(`Penanda ${activeScene.title} dikesan! Model AR aktif.`);
    };

    anchor.onTargetLost = () => {
      setStatus(`Halakan kamera ke penanda ${activeScene.title}...`);
    };

    await mindarThree.start();
    await tryPlayAudioCandidate(false);

    container.classList.add('is-running');
    setStatus(`Kamera AR aktif (${activeScene.title}) — halakan ke penanda`);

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

document.addEventListener('request-ar-language', (e) => {
  if (e?.detail?.lang) {
    setARLanguage(e.detail.lang, e.detail.autoPlay ?? true);
  }
});

document.addEventListener('request-ar-interact', () => {
  triggerActiveSceneInteraction();
});
