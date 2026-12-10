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
const MODEL_SCALE = 0.3;

// Maps UI/button codes to scene audioController keys ('bm', 'eng', 'murut')
const SCENE_LANG_MAP = {
  BM: 'bm',
  bm: 'bm',
  MALAY: 'bm',
  malay: 'bm',
  ENG: 'eng',
  EN: 'eng',
  eng: 'eng',
  MURUT: 'murut',
  murut: 'murut',
};

const AUDIO_BASE_FOLDER = './assets/audio/';
const LANG_AUDIO_CONFIG = {
  bm: { folder: 'malay', label: 'malay' },
  eng: { folder: 'eng', label: 'eng' },
  murut: { folder: 'murut', label: 'murut' },
};
const AUDIO_EXTENSIONS = ['mp3', 'mpeg'];

let mindarThree = null;
let activeSceneModule = null;
let currentSceneLang = 'murut';
let isStarting = false;
let cleanupPointerListener = null;

function setStatus(text) {
  if (statusEl) statusEl.textContent = text;
}

function getAudioCandidates(sceneNumber, langKey) {
  const cfg = LANG_AUDIO_CONFIG[langKey] || LANG_AUDIO_CONFIG.murut;
  return AUDIO_EXTENSIONS.map(
    (ext) => `${AUDIO_BASE_FOLDER}${cfg.folder}/AR page ${sceneNumber} ${cfg.label}.${ext}`
  );
}

export function setARLanguage(langInput, autoPlay = true) {
  const mapped = SCENE_LANG_MAP[langInput] || 'murut';
  currentSceneLang = mapped;

  if (activeSceneModule?.audioController?.setLanguage) {
    activeSceneModule.audioController.setLanguage(mapped, autoPlay);
  } else if (typeof activeSceneModule?.setLanguage === 'function') {
    activeSceneModule.setLanguage(mapped, autoPlay);
  }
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

async function startAR(event) {
  if (!container || isStarting) return;
  isStarting = true;

  if (event?.detail?.lang) {
    currentSceneLang = SCENE_LANG_MAP[event.detail.lang] || currentSceneLang;
  }

  const sceneNumber = Number(
    event?.detail?.sceneNumber || sceneSelect?.value || 1
  );
  const targetIndex = Math.max(0, sceneNumber - 1);

  console.log(`[AR Debug] startAR dipanggil untuk Scene ${sceneNumber} (targetIndex: ${targetIndex})`);

  try {
    await stopCurrentAR();
    setStatus(`Memuatkan target & meminta kamera untuk Scene ${sceneNumber}...`);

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
    const modelPath = `./assets/models/scene${sceneNumber}.glb`;

    let sceneLoaded = false;
    try {
      const mod = await import(`./assets/coding/scene${sceneNumber}.js?v=${Date.now()}`);
      const setupFn = mod[`setupScene${sceneNumber}`] || mod.setupScene;

      if (typeof setupFn === 'function') {
        activeSceneModule = setupFn({
          modelPath,
          initialLang: currentSceneLang,
          audioCandidates: getAudioCandidates(sceneNumber, currentSceneLang),
          fireAudioPath: './assets/audio/fire_crackle.mp3',
          celebrateAudioPath: './assets/audio/celebrate.mp3',
        });
        if (activeSceneModule?.group) {
          activeSceneModule.group.rotation.x = STAND_UP_ROTATION_X;
          activeSceneModule.group.scale.setScalar(MODEL_SCALE);
          anchor.group.add(activeSceneModule.group);
          sceneLoaded = true;
        }
      }
    } catch (modErr) {
      console.warn(`./assets/coding/scene${sceneNumber}.js belum sedia atau gagal dimuatkan:`, modErr);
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
      if (activeSceneModule && targetCanvas) {
        if (typeof activeSceneModule.handleTap === 'function') {
          const hit = activeSceneModule.handleTap(e.clientX, e.clientY, camera, targetCanvas);
          console.log('[AR Tap]', hit);
        } else if (typeof activeSceneModule.handlePointerTap === 'function') {
          const rect = targetCanvas.getBoundingClientRect();
          if (rect.width && rect.height) {
            const ndc = new THREE.Vector2(
              ((e.clientX - rect.left) / rect.width) * 2 - 1,
              -((e.clientY - rect.top) / rect.height) * 2 + 1
            );
            const hit = activeSceneModule.handlePointerTap(ndc, camera);
            console.log('[AR Tap]', hit);
          }
        }
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    cleanupPointerListener = () => {
      document.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
    };

    anchor.onTargetFound = () => {
      setStatus(`Penanda Scene ${sceneNumber} dikesan! Model AR aktif.`);
    };

    anchor.onTargetLost = () => {
      setStatus(`Halakan kamera ke penanda Scene ${sceneNumber}...`);
    };

    await mindarThree.start();

    container.classList.add('is-running');
    setStatus(`Kamera AR aktif (Scene ${sceneNumber}) — halakan ke penanda`);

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
