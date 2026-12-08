import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MindARThree } from 'mindar-image-three';

const container = document.getElementById('ar-container');
const statusEl = document.getElementById('ar-status');
const sceneSelect = document.getElementById('ar-scene-select');

const COMBINED_MIND_PATH = './assets/targets/markerAR.mind';

// Adjust rotX (radians) and pos [x, y, z] per scene so models stand upright on the marker
const SCENE_TRANSFORMS = {
  6: { rotX: Math.PI / 2, pos: [0, 0, 0.02], scale: 1 },
  9: { rotX: Math.PI / 2, pos: [0, 0, 0.02], scale: 1 },
};

let mindarThree = null;
let activeSceneModule = null;
let isStarting = false;
let cleanupPointerListener = null;

function setStatus(text) {
  if (statusEl) statusEl.textContent = text;
}

function applyMarkerTransform(targetObj, sceneNumber) {
  const cfg = SCENE_TRANSFORMS[sceneNumber] || {
    rotX: Math.PI / 2,
    pos: [0, 0, 0.02],
    scale: 1,
  };
  targetObj.rotation.x = cfg.rotX;
  targetObj.position.set(...cfg.pos);
  if (typeof cfg.scale === 'number') {
    targetObj.scale.setScalar(cfg.scale);
  }
  targetObj.updateMatrixWorld(true);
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

  const sceneNumber = Number(
    event?.detail?.sceneNumber || sceneSelect?.value || 1
  );
  const targetIndex = Math.max(0, sceneNumber - 1);

  console.log(`[AR Debug] startAR dipanggil untuk Scene ${sceneNumber} (targetIndex: ${targetIndex})`);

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
    const markerMount = new THREE.Group();
    applyMarkerTransform(markerMount, sceneNumber);
    anchor.group.add(markerMount);

    const modelPath = `./assets/models/scene${sceneNumber}.glb`;

    let sceneLoaded = false;
    try {
      const mod = await import(`./assets/coding/scene${sceneNumber}.js?v=${Date.now()}`);
      const setupFn = mod[`setupScene${sceneNumber}`] || mod.setupScene;

      if (typeof setupFn === 'function') {
        activeSceneModule = setupFn({
          modelPath,
          fireAudioPath: './assets/audio/fire_crackle.mp3',
          celebrateAudioPath: './assets/audio/celebrate.mp3',
        });
        if (activeSceneModule?.group) {
          markerMount.add(activeSceneModule.group);
          markerMount.updateMatrixWorld(true);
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
          gltf.scene.position.set(0, 0, 0.1);
          markerMount.add(gltf.scene);
          markerMount.updateMatrixWorld(true);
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
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e) => {
      if (e.target && e.target.closest('button, a, select, input, .ar-page-switcher-bar, .ar-right-rail, .topbar')) {
        return;
      }

      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moved > 12) return;

      const targetCanvas = mindarThree?.renderer?.domElement || container?.querySelector('canvas');
      if (activeSceneModule && typeof activeSceneModule.handleTap === 'function' && targetCanvas) {
        markerMount.updateMatrixWorld(true);
        const hit = activeSceneModule.handleTap(e.clientX, e.clientY, camera, targetCanvas);
        console.log('[AR Tap]', hit);
      }
    };

    renderer.domElement.style.pointerEvents = 'auto';
    renderer.domElement.style.touchAction = 'none';
    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('pointerup', onPointerUp, { passive: true });

    cleanupPointerListener = () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointerup', onPointerUp);
    };

    anchor.onTargetFound = () => {
      setStatus(`Penanda Scene ${sceneNumber} dikesan! Model AR aktif.`);
    };

    anchor.onTargetLost = () => {
      setStatus(`Halakan kamera ke penanda Scene ${sceneNumber}...`);
    };

    console.log('[AR Debug] Memulakan mindarThree.start()...');
    await mindarThree.start();
    console.log('[AR Debug] mindarThree.start() berjaya!');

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
  console.log('[AR Debug] Event request-ar-start diterima:', e?.detail);
  startAR(e);
});
