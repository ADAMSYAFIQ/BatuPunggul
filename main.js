import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MindARThree } from 'mindar-image-three';

const container = document.getElementById('ar-container');
const statusEl = document.getElementById('ar-status');
const sceneSelect = document.getElementById('ar-scene-select');

const COMBINED_MIND_PATH = './assets/targets/markerAR.mind';
const MODEL_ROTATION_X = Math.PI / 2;
const MODEL_OFFSET = [0, 0, 0.01];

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

let mindarThree = null;
let activeSceneModule = null;
let currentSceneLang = 'murut';
let isStarting = false;
let cleanupPointerListener = null;

function setStatus(text) {
  if (statusEl) statusEl.textContent = text;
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
    container.querySelectorAll('canvas, video').forEach((node) => {
      try {
        node.remove();
      } catch {}
    });
  }

  if (removeMindarUI) {
    document
      .querySelectorAll('.mindar-ui-overlay, .mindar-ui-loading, .mindar-ui-scanning, [class*="mindar-ui"]')
      .forEach((node) => {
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

function createOrientedHolder(childObj) {
  const holder = new THREE.Group();
  holder.rotation.x = MODEL_ROTATION_X;
  holder.position.set(MODEL_OFFSET[0], MODEL_OFFSET[1], MODEL_OFFSET[2]);
  holder.add(childObj);
  return holder;
}

async function startAR(event) {
  if (!container || isStarting) return;
  isStarting = true;

  if (event?.detail?.lang) {
    currentSceneLang = SCENE_LANG_MAP[event.detail.lang] || currentSceneLang;
  }

  const sceneNumber = Number(event?.detail?.sceneNumber || sceneSelect?.value || 1);
  const targetIndex = Math.max(0, sceneNumber - 1);

  try {
    await stopCurrentAR();
    setStatus(`Memuatkan target & meminta kamera untuk Scene ${sceneNumber}...`);

    mindarThree = new MindARThree({
      container,
      imageTargetSrc: COMBINED_MIND_PATH,
      maxTrack: 1,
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
          fireAudioPath: './assets/audio/fire_crackle.mp3',
          celebrateAudioPath: './assets/audio/celebrate.mp3',
        });
        if (activeSceneModule?.group) {
          anchor.group.add(createOrientedHolder(activeSceneModule.group));
          sceneLoaded = true;
        }
      }
    } catch (modErr) {
      console.warn(`./assets/coding/scene${sceneNumber}.js belum sedia atau gagal dimuatkan:`, modErr);
    }

    if (!sceneLoaded) {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      loader.load(
        modelPath,
        (gltf) => {
          gltf.scene.scale.set(1.8, 1.8, 1.8);
          anchor.group.add(createOrientedHolder(gltf.scene));
        },
        undefined,
        (err) => {
          console.warn(`Model 3D ${modelPath} belum dimuatkan:`, err);
        }
      );
    }

    let downX = 0;
    let downY = 0;

    const onPointerDown = (e) => {
      if (e.target && e.target.closest('button, a, select, input, .ar-page-switcher-bar, .ar-right-rail, .topbar')) {
        return;
      }
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e) => {
      if (e.target && e.target.closest('button, a, select, input, .ar-page-switcher-bar, .ar-right-rail, .topbar')) {
        return;
      }
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 15) return;

      const targetCanvas = mindarThree?.renderer?.domElement || container?.querySelector('canvas');
      if (activeSceneModule && targetCanvas) {
        scene.updateMatrixWorld(true);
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

    container.addEventListener('pointerdown', onPointerDown, { passive: true });
    container.addEventListener('pointerup', onPointerUp, { passive: true });
    cleanupPointerListener = () => {
      container.removeEventListener('pointerdown', onPointerDown);
      container.removeEventListener('pointerup', onPointerUp);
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
    setStatus('Kamera gagal dibuka — semak kebenaran kamera, fail .mind, dan HTTPS.');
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
