import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MindARThree } from 'mindar-image-three';

const container = document.getElementById('ar-container');
const statusEl = document.getElementById('ar-status');
const sceneSelect = document.getElementById('ar-scene-select');

// Tukar nama fail ini jika fail .mind gabungan Isya bernama lain (contohnya './assets/targets/targets.mind')
const COMBINED_MIND_PATH = './assets/targets/markerAR.mind';

// +Math.PI / 2 stands +Y up perpendicular to the MindAR marker XY plane; use -Math.PI / 2 if inverted
const STAND_UP_ROTATION_X = Math.PI / 2;

let mindarThree = null;
let activeSceneModule = null;
let isStarting = false;
let cleanupPointerListener = null;

function setStatus(text) {
  if (statusEl) statusEl.textContent = text;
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

  // Hanya buang elemen UI MindAR apabila benar-benar menghentikan atau gagal memulakan AR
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
  // Dalam satu fail .mind gabungan: Scene 1 = index 0, Scene 2 = index 1, dst.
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
          activeSceneModule.group.rotation.x = STAND_UP_ROTATION_X;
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
          gltf.scene.scale.set(1.8, 1.8, 1.8);
          gltf.scene.position.set(0, 0, 0.1);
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
      // Abaikan klik yang bermula pada butang, link, atau dropdown UI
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
```

### Video References
* Search YouTube for `"MindAR image tracking Three.js model orientation rotation"` or `"Three.js coordinate system Y up vs Z up"` for visual demonstrations of marker-aligned transforms.
