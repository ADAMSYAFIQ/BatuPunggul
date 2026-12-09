import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MindARThree } from 'mindar-image-three';

const container = document.getElementById('ar-container');
const statusEl = document.getElementById('ar-status');
const sceneSelect = document.getElementById('ar-scene-select');

const COMBINED_MIND_PATH = './assets/targets/markerAR.mind';

// Update to './coding/scene' if your scene files are in /coding/ instead of /assets/coding/
const SCENE_MODULE_BASE = './assets/coding/scene';

// Per-scene AR alignment (edit rotationX, position, or scale per scene as needed)
const SCENE_TRANSFORMS = {
  default: { rotationX: Math.PI / 2, position: [0, 0, 0.01], scale: 1 },
  1: { rotationX: Math.PI / 2, position: [0, 0, 0.01], scale: 1 },
  2: { rotationX: Math.PI / 2, position: [0, 0, 0.01], scale: 1 },
  6: { rotationX: Math.PI / 2, position: [0, 0, 0.01], scale: 1 },
  9: { rotationX: Math.PI / 2, position: [0, 0, 0.01], scale: 1 }
};

let mindarThree = null;
let activeSceneModule = null;
let isStarting = false;
let cleanupPointerListener = null;

function setStatus(text) {
  if (statusEl) statusEl.textContent = text;
}

function getSceneTransform(sceneNumber) {
  return {
    ...SCENE_TRANSFORMS.default,
    ...(SCENE_TRANSFORMS[sceneNumber] || {})
  };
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

function createSceneHolder(childObj, transform) {
  const holder = new THREE.Group();
  holder.rotation.x = transform.rotationX;
  holder.position.set(...transform.position);
  holder.scale.setScalar(transform.scale);
  holder.add(childObj);
  return holder;
}

async function startAR(event) {
  if (!container || isStarting) return;
  isStarting = true;

  const sceneNumber = Number(event?.detail?.sceneNumber || sceneSelect?.value || 1);
  const targetIndex = Math.max(0, sceneNumber - 1);
  const transform = getSceneTransform(sceneNumber);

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
      const mod = await import(`${SCENE_MODULE_BASE}${sceneNumber}.js?v=${Date.now()}`);
      const setupFn = mod[`setupScene${sceneNumber}`] || mod.setupScene;

      if (typeof setupFn === 'function') {
        activeSceneModule = setupFn({
          modelPath,
          fireAudioPath: './assets/audio/fire_crackle.mp3',
          celebrateAudioPath: './assets/audio/celebrate.mp3',
        });
        if (activeSceneModule?.group) {
          anchor.group.add(createSceneHolder(activeSceneModule.group, transform));
          sceneLoaded = true;
        }
      }
    } catch (modErr) {
      console.warn(`Modul ${SCENE_MODULE_BASE}${sceneNumber}.js belum sedia atau gagal dimuatkan:`, modErr);
    }

    if (!sceneLoaded) {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      loader.load(
        modelPath,
        (gltf) => {
          gltf.scene.scale.setScalar(1.8);
          anchor.group.add(createSceneHolder(gltf.scene, transform));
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
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 12) return;

      const targetCanvas = mindarThree?.renderer?.domElement || container?.querySelector('canvas');
      if (activeSceneModule && typeof activeSceneModule.handleTap === 'function' && targetCanvas) {
        const hit = activeSceneModule.handleTap(e.clientX, e.clientY, camera, targetCanvas);
        console.log('[AR Tap]', hit);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    cleanupPointerListener = () => {
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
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
