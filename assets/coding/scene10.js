import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function clamp01(x) {
  return Math.min(1, Math.max(0, x));
}

/* ------------------------------------------------------------------ */
/*  Stone look: a small shader added to the model's own materials.     */
/*  The picture stays as it was, and stone spreads over it from the    */
/*  feet upward (with a ragged edge), so nothing is replaced.          */
/* ------------------------------------------------------------------ */

const STONE_NOISE_GLSL = `
float stoneHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float stoneNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(stoneHash(i + vec3(0.0, 0.0, 0.0)), stoneHash(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(stoneHash(i + vec3(0.0, 1.0, 0.0)), stoneHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(stoneHash(i + vec3(0.0, 0.0, 1.0)), stoneHash(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(stoneHash(i + vec3(0.0, 1.0, 1.0)), stoneHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}
float stoneFbm(vec3 p, int octaves) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    if (i >= octaves) break;
    v += a * stoneNoise(p);
    p *= 2.02;
    a *= 0.5;
  }
  return v;
}
`;

const STONE_ALBEDO_GLSL = `
float stoneMask = 0.0;
if (uStone > 0.001) {
  float hh = (vStoneLocal.y - uBaseY) / max(uHeight, 0.0001);
  float sn = stoneFbm(vStoneLocal * 22.0, 3);
  float thr = uStone * 1.6 - 0.25 + (sn - 0.47) * 0.4;
  stoneMask = 1.0 - smoothstep(thr - 0.08, thr + 0.08, hh);
  if (stoneMask > 0.001) {
    float speck = stoneFbm(vStoneLocal * 110.0, 2);
    float vein = abs(stoneFbm(vStoneLocal * 13.0, 3) - 0.47);
    float crack = 1.0 - smoothstep(0.0, 0.025, vein);
    vec3 stoneCol = uStoneColor * (0.72 + 0.55 * sn) * (0.88 + 0.24 * speck);
    stoneCol *= 1.0 - 0.45 * crack;
    float band = smoothstep(0.0, 0.4, stoneMask) * (1.0 - smoothstep(0.6, 1.0, stoneMask));
    stoneCol = mix(stoneCol, stoneCol * vec3(0.72, 0.62, 0.9), band);
    diffuseColor.rgb = mix(diffuseColor.rgb, stoneCol, stoneMask);
  }
}
`;

// Soft, wispy mist puff (round and fuzzy, never a square dot)
function createFogTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  for (let k = 0; k < 8; k++) {
    const cx = 64 + (Math.random() - 0.5) * 44;
    const cy = 64 + (Math.random() - 0.5) * 44;
    const r = 30 + Math.random() * 22;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

// White ring used for the "tap here" circle hint and the tap ripple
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

function rgb(hex) {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

export function setupScene10(options = {}) {
  const {
    modelPath = './assets/models/scene10.glb',
    stoneKeywords = [], // empty = everything standing on the ground turns to stone
    stoneExclude = ['river', 'water', 'sky'], // names that never turn to stone
    stoneGround = false, // true: the flat ground slab turns to stone too
    idleKeywords = ['idle', 'dle'],
    scaredKeywords = ['terried', 'terrified', 'scared', 'scare', 'fear', 'panic', 'cower'],
    stoneColorHex = 0x7d828c,
    stoneRoughness = 0.92,
    stoneMetalness = 0.05,
    petrifyDelay = null, // seconds the villagers panic before the stone starts (null = one full 'scared' animation, 1.8 to 4.5 s)
    petrifyDuration = 2.4, // how long the stone takes to spread
    petrifyStagger = 0.5, // 0 = everything at once, higher = one after another, left to right
    freezeAnimOnStone = true,
    stayStoneAfterTrigger = true,
    stoneHoldDuration = 4.0,
    extraVillagerCount = 3,
    extraVillagerOffsets = [
      [0.24, 0, 0.16],
      [-0.24, 0, 0.16],
      [0.28, 0, -0.16]
    ],
    // Mist (same style as Scene 11)
    fogScale = 1.0, // overall size multiplier of the puffs
    fogOpacity = 1.8, // 0 = no mist, 1 = normal, higher = thicker
    fogColorHex = 0x8f7fb8, // purple left behind by the storm
    fogCount = 640, // number of mist puffs
    fogSize = 0.34, // size of each puff as a fraction of the scene size
    fogHeight = 0.85, // how high the mist reaches (fraction of the scene height)
    fogSettleAmount = 0.2, // how much the mist thins once the stone has set (0 = stays thick)
    dustAmount = 1, // grey dust rising from the stone as it spreads (0 = none)
    panicAudioPath = './assets/audio/panic.mp3',
    panicVolume = 0.85,
    generatedStoneSound = true, // rumble and cracking made by the code when there is no stoneSfxPath file
    stoneSfxPath = './assets/audio/stone.mp3',
    stoneSfxVolume = 0.85,
    initialLang = 'murut',
    onAudioStateChange = null,
    onStoneStateChange = null
  } = options;

  let disposed = false;

  const group = new THREE.Group();
  const sceneHolder = new THREE.Group();
  group.add(sceneHolder);

  const mixers = [];
  const idleActions = [];
  const scaredActions = [];
  const tapTargets = [];
  const cloneableVillagers = [];
  const stoneMaterials = []; // every material that can turn to stone

  let gltfClips = [];

  let isPetrified = false;
  let stoneProgress = 0;
  let holdTimer = 0;
  let leadTimer = 0; // seconds left of the panic before the stone starts
  let leadTotal = 1;
  let stoneSfxStarted = false;
  let fogDread = 0; // 0..1, how heavy the mist is
  let fogSettle = 0; // 0..1, the mist thins a little once the stone has set

  // Uniforms shared by all stone materials
  const groupInv = { value: new THREE.Matrix4() }; // keeps the stone pattern fixed to the scene
  const stoneColorUniform = { value: new THREE.Color(stoneColorHex) };
  const stoneRoughUniform = { value: stoneRoughness };
  const stoneMetalUniform = { value: stoneMetalness };

  // Each object (a villager, the longhouse) has its own height range and start delay
  const rootInfos = new Map();

  function getRootInfo(rootObj, isCharacter) {
    let info = rootInfos.get(rootObj.uuid);
    if (info) return info;
    group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(rootObj);
    const a = group.worldToLocal(box.min.clone());
    const b = group.worldToLocal(box.max.clone());
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    info = {
      isCharacter,
      uStone: { value: 0 },
      uBaseY: { value: minY },
      uHeight: { value: Math.max(0.01, maxY - minY) },
      cx: (a.x + b.x) / 2,
      cz: (a.z + b.z) / 2,
      hx: Math.abs(b.x - a.x) / 2,
      hz: Math.abs(b.z - a.z) / 2,
      minY,
      maxY,
      delay: 0,
      dustAcc: 0
    };
    rootInfos.set(rootObj.uuid, info);
    return info;
  }

  // Villagers petrify one after another from left to right, the buildings in the middle
  function assignDelays() {
    const characters = [...rootInfos.values()].filter((i) => i.isCharacter);
    characters.sort((p, q) => p.cx - q.cx);
    characters.forEach((info, idx) => {
      info.delay = characters.length > 1 ? (petrifyStagger * idx) / (characters.length - 1) : 0;
    });
    rootInfos.forEach((info) => {
      if (!info.isCharacter) info.delay = petrifyStagger * 0.5;
    });
  }

  // Adds the stone shader to a copy of the model's own material
  function makeStoneMaterial(origMat, info) {
    const mat = origMat ? origMat.clone() : new THREE.MeshStandardMaterial();
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uStone = info.uStone;
      shader.uniforms.uBaseY = info.uBaseY;
      shader.uniforms.uHeight = info.uHeight;
      shader.uniforms.uGroupInv = groupInv;
      shader.uniforms.uStoneColor = stoneColorUniform;
      shader.uniforms.uStoneRough = stoneRoughUniform;
      shader.uniforms.uStoneMetal = stoneMetalUniform;

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vStoneLocal;\nuniform mat4 uGroupInv;')
        .replace(
          '#include <skinning_vertex>',
          '#include <skinning_vertex>\nvStoneLocal = (uGroupInv * modelMatrix * vec4(transformed, 1.0)).xyz;'
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vStoneLocal;\nuniform float uStone;\nuniform float uBaseY;\nuniform float uHeight;\nuniform vec3 uStoneColor;\nuniform float uStoneRough;\nuniform float uStoneMetal;\n' +
            STONE_NOISE_GLSL
        )
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + STONE_ALBEDO_GLSL)
        .replace(
          '#include <roughnessmap_fragment>',
          '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, uStoneRough, stoneMask);'
        )
        .replace(
          '#include <metalnessmap_fragment>',
          '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, uStoneMetal, stoneMask);'
        )
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= (1.0 - stoneMask);'
        );
    };
    mat.needsUpdate = true;
    stoneMaterials.push(mat);
    return mat;
  }

  /* ---------- Mist (clings to the villagers, thickens as they turn to stone) ---------- */

  const area = { minX: -0.6, maxX: 0.6, minZ: -0.6, maxZ: 0.6, minY: 0, maxY: 0.6, fogTop: 0.4, cx: 0, cz: 0, size: 1.2 };
  let focus = []; // where the mist gathers: the villagers

  const stormA = rgb(fogColorHex);
  const stormB = rgb(0x7a8bb8); // a cooler blue-grey for variety
  const stoneMist = rgb(0xa9a6c4); // greyer as the stone sets

  const fogPositions = new Float32Array(fogCount * 3);
  const fogColors = new Float32Array(fogCount * 4); // r, g, b, alpha per puff
  const fogSeeds = new Float32Array(fogCount);
  const fogH = new Float32Array(fogCount); // 0 = ground, 1 = top of the mist
  const fogSpeed = new Float32Array(fogCount);
  const fogAnchor = new Int16Array(fogCount); // which villager it clings to, -1 = free
  const fogRadius = new Float32Array(fogCount);
  const fogAngle = new Float32Array(fogCount);
  const fogOrbit = new Float32Array(fogCount);

  for (let i = 0; i < fogCount; i++) {
    fogSeeds[i] = Math.random() * Math.PI * 2;
    fogSpeed[i] = 0.6 + Math.random() * 0.8;
    fogColors[i * 4] = stormA[0];
    fogColors[i * 4 + 1] = stormA[1];
    fogColors[i * 4 + 2] = stormA[2];
    fogColors[i * 4 + 3] = 0;
  }

  function fogY(i) {
    return area.minY + fogH[i] * (area.fogTop - area.minY);
  }

  function placePuff(i) {
    const anchored = focus.length > 0 && Math.random() < 0.55;
    if (anchored) {
      fogAnchor[i] = i % focus.length;
      fogRadius[i] = (0.04 + Math.random() * 0.2) * area.size;
      fogAngle[i] = Math.random() * Math.PI * 2;
      fogOrbit[i] = (Math.random() < 0.5 ? -1 : 1) * (0.05 + Math.random() * 0.08);
      fogH[i] = Math.pow(Math.random(), 1.2);
      const f = focus[fogAnchor[i]];
      fogPositions[i * 3] = f.cx + Math.cos(fogAngle[i]) * fogRadius[i];
      fogPositions[i * 3 + 2] = f.cz + Math.sin(fogAngle[i]) * fogRadius[i] * 0.8;
    } else {
      fogAnchor[i] = -1;
      fogPositions[i * 3] = area.minX + Math.random() * (area.maxX - area.minX);
      fogPositions[i * 3 + 2] = area.minZ + Math.random() * (area.maxZ - area.minZ);
      fogH[i] = Math.pow(Math.random(), 1.5); // thickest near the ground
    }
    fogPositions[i * 3 + 1] = fogY(i);
  }

  function resetFog() {
    for (let i = 0; i < fogCount; i++) placePuff(i);
  }
  resetFog();

  const fogGeo = new THREE.BufferGeometry();
  const fogPosAttr = new THREE.BufferAttribute(fogPositions, 3);
  const fogColAttr = new THREE.BufferAttribute(fogColors, 4);
  fogGeo.setAttribute('position', fogPosAttr);
  fogGeo.setAttribute('color', fogColAttr);

  const fogTexture = createFogTexture();
  const fogMat = new THREE.PointsMaterial({
    map: fogTexture,
    size: fogSize * fogScale * area.size,
    sizeAttenuation: true,
    transparent: true,
    vertexColors: true,
    depthWrite: false
  });
  fogMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <logdepthbuf_vertex>',
      'gl_PointSize = min(gl_PointSize, 256.0);\n#include <logdepthbuf_vertex>'
    );
  };

  const fogPoints = new THREE.Points(fogGeo, fogMat);
  fogPoints.frustumCulled = false;
  group.add(fogPoints);

  const purpleFogLight = new THREE.PointLight(fogColorHex, 0.8, 4.5);
  purpleFogLight.position.set(0, 0.45, 0.2);
  group.add(purpleFogLight);

  function fitFog(root) {
    group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    if (box.isEmpty()) return;
    const a = group.worldToLocal(box.min.clone());
    const b = group.worldToLocal(box.max.clone());
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    const minZ = Math.min(a.z, b.z);
    const maxZ = Math.max(a.z, b.z);
    const padX = (maxX - minX) * 0.08;
    const padZ = (maxZ - minZ) * 0.08;

    area.minX = minX - padX;
    area.maxX = maxX + padX;
    area.minZ = minZ - padZ;
    area.maxZ = maxZ + padZ;
    area.minY = minY + 0.02;
    area.maxY = maxY;
    area.fogTop = minY + (maxY - minY) * fogHeight;
    area.cx = (area.minX + area.maxX) / 2;
    area.cz = (area.minZ + area.maxZ) / 2;
    area.size = Math.max(area.maxX - area.minX, area.maxZ - area.minZ);

    focus = [...rootInfos.values()]
      .filter((i) => i.isCharacter)
      .map((i) => ({ cx: i.cx, cz: i.cz }));
    if (!focus.length) focus = [{ cx: area.cx, cz: area.cz }];

    fogMat.size = fogSize * fogScale * area.size;
    dustMat.size = 0.09 * area.size;
    purpleFogLight.position.set(area.cx, minY + (maxY - minY) * 0.6, area.cz + area.size * 0.2);
    resetFog();
  }

  /* ---------- Dust: grey puffs rising from the stone as it climbs ---------- */

  const dustCount = 320;
  const dustPositions = new Float32Array(dustCount * 3);
  const dustVel = new Float32Array(dustCount * 3);
  const dustLife = new Float32Array(dustCount);
  const dustMax = new Float32Array(dustCount);
  const dustColors = new Float32Array(dustCount * 4);
  for (let i = 0; i < dustCount; i++) {
    dustColors[i * 4] = 0.68;
    dustColors[i * 4 + 1] = 0.66;
    dustColors[i * 4 + 2] = 0.76;
    dustColors[i * 4 + 3] = 0;
  }
  let dustIndex = 0;

  const dustGeo = new THREE.BufferGeometry();
  const dustPosAttr = new THREE.BufferAttribute(dustPositions, 3);
  const dustColAttr = new THREE.BufferAttribute(dustColors, 4);
  dustGeo.setAttribute('position', dustPosAttr);
  dustGeo.setAttribute('color', dustColAttr);
  const dustMat = new THREE.PointsMaterial({
    map: fogTexture,
    size: 0.09 * area.size,
    sizeAttenuation: true,
    transparent: true,
    vertexColors: true,
    depthWrite: false
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.frustumCulled = false;
  group.add(dustPoints);

  function emitDust(x, y, z) {
    if (dustAmount <= 0) return;
    const i = dustIndex;
    dustIndex = (dustIndex + 1) % dustCount;
    dustPositions[i * 3] = x;
    dustPositions[i * 3 + 1] = y;
    dustPositions[i * 3 + 2] = z;
    const u = area.size / 1.2;
    dustVel[i * 3] = (Math.random() - 0.5) * 0.05 * u;
    dustVel[i * 3 + 1] = (0.03 + Math.random() * 0.05) * u;
    dustVel[i * 3 + 2] = (Math.random() - 0.5) * 0.05 * u;
    dustMax[i] = 1.2 + Math.random() * 1.0;
    dustLife[i] = dustMax[i];
  }

  /* ---------- Circle hint rings & tap ripple ---------- */

  const ringTex = createRingTexture();
  const hintRings = [];
  let circleHintVisible = true;

  function clearCircleHintRings() {
    hintRings.forEach((h) => {
      group.remove(h.sprite);
      group.remove(h.ripple);
      h.mat.dispose();
      h.rippleMat.dispose();
    });
    hintRings.length = 0;
  }

  function buildCircleHintRings() {
    clearCircleHintRings();
    let idx = 0;
    rootInfos.forEach((info) => {
      if (!info.isCharacter) return;
      const color = new THREE.Color(0xffc857);

      const mat = new THREE.SpriteMaterial({
        map: ringTex,
        color,
        transparent: true,
        depthTest: false,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.renderOrder = 10;
      sprite.visible = circleHintVisible;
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
        x: info.cx,
        y: info.maxY + 0.07,
        z: info.cz,
        phase: idx * 0.9
      });
      idx += 1;
    });
  }

  function triggerCircleRipple() {
    circleHintVisible = false;
    hintRings.forEach((h) => {
      h.sprite.visible = false;
      h.rippleT = 0;
      h.ripple.visible = true;
    });
  }

  /* ---------- Sound: panic.mp3 during lead-in + stone.mp3 during transformation ---------- */

  const panicAudio = panicAudioPath ? new Audio(encodeURI(panicAudioPath)) : null;
  if (panicAudio) {
    panicAudio.volume = panicVolume;
    panicAudio.preload = 'auto';
    panicAudio.addEventListener('error', () => {
      if (disposed) return;
      console.warn('Could not load panic audio:', panicAudio.src);
    });
  }

  function playPanicSound() {
    if (!panicAudio || disposed) return;
    panicAudio.currentTime = 0;
    panicAudio.play().catch((err) => {
      console.warn('Panic audio playback blocked until user interaction:', err);
    });
  }

  function stopPanicSound() {
    if (!panicAudio) return;
    panicAudio.pause();
    panicAudio.currentTime = 0;
  }

  let audioCtx = null;
  let noiseBuffer = null;
  let currentBus = null;
  let stoneFileData = null;
  let stoneBuffer = null;
  let stoneFallbackAudio = null;

  if (stoneSfxPath) {
    const encodedStoneUrl = encodeURI(stoneSfxPath);
    fetch(encodedStoneUrl)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((data) => {
        if (!disposed) stoneFileData = data;
      })
      .catch(() => {});

    stoneFallbackAudio = new Audio(encodedStoneUrl);
    stoneFallbackAudio.volume = stoneSfxVolume;
    stoneFallbackAudio.preload = 'auto';
  }

  function getAudioContext() {
    if (disposed) return null;
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  function makeNoiseBuffer(c) {
    const buf = c.createBuffer(1, Math.floor(2 * c.sampleRate), c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  function buildGeneratedStoneSound(c, bus, t0, duration) {
    const rumble = c.createBufferSource();
    rumble.buffer = noiseBuffer;
    rumble.loop = true;
    const low = c.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 150;
    low.Q.value = 0.7;
    const rg = c.createGain();
    rg.gain.setValueAtTime(0.0001, t0);
    rg.gain.exponentialRampToValueAtTime(0.55, t0 + duration * 0.7);
    rg.gain.exponentialRampToValueAtTime(0.0001, t0 + duration + 1.4);
    rumble.connect(low);
    low.connect(rg);
    rg.connect(bus);
    rumble.start(t0);
    rumble.stop(t0 + duration + 1.6);

    for (let k = 0; k < 8; k++) {
      const t = t0 + Math.random() * duration;
      const crack = c.createBufferSource();
      crack.buffer = noiseBuffer;
      const band = c.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 1200 + Math.random() * 2500;
      band.Q.value = 1.2;
      const cg = c.createGain();
      cg.gain.setValueAtTime(0.0001, t);
      cg.gain.exponentialRampToValueAtTime(0.35, t + 0.004);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
      crack.connect(band);
      band.connect(cg);
      cg.connect(bus);
      crack.start(t, Math.random());
      crack.stop(t + 0.08);
    }

    const tEnd = t0 + duration;
    const thud = c.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(90, tEnd);
    thud.frequency.exponentialRampToValueAtTime(40, tEnd + 0.35);
    const tg = c.createGain();
    tg.gain.setValueAtTime(0.0001, tEnd);
    tg.gain.exponentialRampToValueAtTime(0.6, tEnd + 0.01);
    tg.gain.exponentialRampToValueAtTime(0.0001, tEnd + 0.45);
    thud.connect(tg);
    tg.connect(bus);
    thud.start(tEnd);
    thud.stop(tEnd + 0.5);
  }

  async function playStoneTransformationSound() {
    if (disposed || stoneSfxStarted) return;
    stoneSfxStarted = true;

    const c = getAudioContext();
    if (c) {
      if (!noiseBuffer) noiseBuffer = makeNoiseBuffer(c);

      const bus = c.createGain();
      bus.gain.value = stoneSfxVolume;
      bus.connect(c.destination);
      currentBus = bus;

      let buffer = stoneBuffer;
      if (!buffer && stoneFileData) {
        buffer = await new Promise((resolve) => {
          c.decodeAudioData(stoneFileData.slice(0), resolve, () => resolve(null));
        });
        stoneBuffer = buffer;
      }
      if (disposed || currentBus !== bus) return;

      const start = c.currentTime;
      if (buffer) {
        const src = c.createBufferSource();
        src.buffer = buffer;
        src.connect(bus);
        src.start(start);
        return;
      }

      if (generatedStoneSound) {
        buildGeneratedStoneSound(c, bus, start, Math.max(0.5, petrifyDuration));
        return;
      }
    }

    if (stoneFallbackAudio) {
      stoneFallbackAudio.currentTime = 0;
      stoneFallbackAudio.play().catch((err) => {
        console.warn('Stone audio playback blocked until user interaction:', err);
      });
    }
  }

  function stopStoneSound() {
    stoneSfxStarted = false;
    if (audioCtx && currentBus) {
      currentBus.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.04);
    }
    currentBus = null;
    if (stoneFallbackAudio) {
      stoneFallbackAudio.pause();
      stoneFallbackAudio.currentTime = 0;
    }
  }

  /* ---------- Finding the villagers and the things that turn to stone ---------- */

  function hasNameKeyword(obj, keywords) {
    let curr = obj;
    while (curr) {
      const lower = (curr.name || '').toLowerCase();
      if (keywords.some((kw) => lower.includes(String(kw).toLowerCase()))) return true;
      curr = curr.parent;
    }
    return false;
  }

  function isExcludedTinagas(obj) {
    return hasNameKeyword(obj, ['tinagas']);
  }

  function getCharacterRoot(skinnedMesh, sceneRoot) {
    let curr = skinnedMesh;
    while (curr.parent && curr.parent !== sceneRoot) {
      curr = curr.parent;
    }
    return curr;
  }

  function matchesStoneTarget(obj) {
    if (hasNameKeyword(obj, stoneExclude)) return false;
    if (!stoneKeywords || stoneKeywords.length === 0) return true;
    return hasNameKeyword(obj, stoneKeywords);
  }

  function registerStoneMesh(obj, rootObj, isCharacter) {
    if (!obj.isMesh && !obj.isSkinnedMesh) return;
    if (!matchesStoneTarget(obj)) return;

    const info = getRootInfo(rootObj, isCharacter);
    obj.material = Array.isArray(obj.material)
      ? obj.material.map((m) => makeStoneMaterial(m, info))
      : makeStoneMaterial(obj.material, info);
  }

  function findGround(root) {
    if (stoneGround || (stoneKeywords && stoneKeywords.length > 0)) return null;
    let kids = root.children.slice();
    while (kids.length === 1 && kids[0].children.length) kids = kids[0].children.slice();
    if (kids.length < 2) return null;

    const sizes = [];
    kids.forEach((k) => {
      const box = new THREE.Box3().setFromObject(k);
      if (box.isEmpty()) return;
      const s = box.getSize(new THREE.Vector3());
      sizes.push({ obj: k, area: s.x * s.z, flat: s.y < 0.4 * Math.max(s.x, s.z) });
    });
    sizes.sort((p, q) => q.area - p.area);
    if (sizes.length >= 2 && sizes[0].flat && sizes[0].area > 1.8 * sizes[1].area) return sizes[0].obj;
    return null;
  }

  function collectTargetsAndVillagers(root) {
    tapTargets.length = 0;
    cloneableVillagers.length = 0;
    stoneMaterials.length = 0;
    rootInfos.clear();

    const ground = findGround(root);
    const isGround = (o) => {
      let c = o;
      while (c) {
        if (c === ground) return true;
        c = c.parent;
      }
      return false;
    };

    const seenRoots = new Set();

    root.traverse((obj) => {
      if (!obj.isMesh && !obj.isSkinnedMesh) return;
      tapTargets.push(obj);

      const topRoot = getCharacterRoot(obj, root);
      if (!isGround(obj)) {
        registerStoneMesh(obj, topRoot, !!obj.isSkinnedMesh);
      }

      if (obj.isSkinnedMesh) {
        const excluded = isExcludedTinagas(obj) || isExcludedTinagas(topRoot);

        if (topRoot && !excluded && !seenRoots.has(topRoot.uuid)) {
          seenRoots.add(topRoot.uuid);
          cloneableVillagers.push(topRoot);
        }
      }
    });
  }

  /* ---------- Animation ---------- */

  function transitionActions(fromActions, toActions, fadeDuration = 0.18) {
    toActions.forEach((toAct) => {
      toAct.enabled = true;
      toAct.paused = false;
      toAct.setEffectiveWeight(1.0);
      toAct.setEffectiveTimeScale(1.0);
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

  function applyAnimationState(petrifiedActive) {
    if (petrifiedActive && scaredActions.length > 0) {
      transitionActions(idleActions, scaredActions, 0.15);
    } else if (!petrifiedActive && idleActions.length > 0) {
      transitionActions(scaredActions, idleActions, 0.2);
    }
  }

  function registerActionsForRoot(animRoot, clips, staggerOffset = 0) {
    if (!clips || clips.length === 0) return;

    const mixer = new THREE.AnimationMixer(animRoot);
    mixers.push(mixer);

    const matchesAny = (clipName, keywords) => {
      const lower = (clipName || '').toLowerCase();
      return keywords.some((kw) => lower.includes(String(kw).toLowerCase()));
    };

    const foundIdle = clips.filter((c) => matchesAny(c.name, idleKeywords));
    const foundScared = clips.filter((c) => matchesAny(c.name, scaredKeywords));

    const baseIdle = foundIdle.length > 0 ? foundIdle : [clips[0]];
    baseIdle.forEach((clip) => {
      const act = mixer.clipAction(clip);
      act.setLoop(THREE.LoopRepeat, Infinity);
      idleActions.push(act);
    });

    foundScared.forEach((clip) => {
      const act = mixer.clipAction(clip);
      act.setLoop(THREE.LoopRepeat, Infinity);
      scaredActions.push(act);
    });

    if (staggerOffset > 0) {
      mixer.update(staggerOffset);
    }
  }

  function spawnExtraVillagers() {
    if (extraVillagerCount <= 0 || cloneableVillagers.length === 0) {
      console.warn('[Scene10] No cloneable non-Tinagas villagers found.');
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
      clonedChar.updateMatrixWorld(true);

      clonedChar.traverse((child) => {
        child.visible = true;
        if (child.isMesh || child.isSkinnedMesh) {
          tapTargets.push(child);
          registerStoneMesh(child, clonedChar, true);
        }
      });

      if (gltfClips.length > 0) {
        registerActionsForRoot(clonedChar, gltfClips, 0.25 * (i + 1));
      }
    }
  }

  /* ---------- Turning to stone ---------- */

  function applyStoneBlend(t) {
    const clamped = clamp01(t);

    rootInfos.forEach((info) => {
      const prev = info.uStone.value;
      const next = clamp01(clamped * (1 + petrifyStagger) - info.delay);
      info.uStone.value = next;

      if (next > prev && dustAmount > 0 && stoneProgress > 0 && stoneProgress < 1) {
        info.dustAcc += (next - prev) * 45 * dustAmount;
        while (info.dustAcc >= 1) {
          info.dustAcc -= 1;
          const y = info.minY + clamp01(next * 0.85) * info.uHeight.value;
          emitDust(
            info.cx + (Math.random() - 0.5) * Math.max(0.06, info.hx),
            y,
            info.cz + (Math.random() - 0.5) * Math.max(0.06, info.hz)
          );
        }
      }
    });

    const activeSet = scaredActions.length > 0 && isPetrified ? scaredActions : idleActions;
    const timeScale = freezeAnimOnStone ? Math.max(0, 1 - clamped) : 1.0;
    activeSet.forEach((act) => {
      act.setEffectiveTimeScale(timeScale);
    });
  }

  function leadDuration() {
    if (typeof petrifyDelay === 'number') return Math.max(0, petrifyDelay);
    const act = scaredActions[0];
    const clip = act && act.getClip ? act.getClip() : null;
    const d = clip && clip.duration ? clip.duration : 2.0;
    return Math.min(4.5, Math.max(1.8, d));
  }

  function triggerStone(forceState = null) {
    if (disposed) return;
    const nextState = typeof forceState === 'boolean' ? forceState : !isPetrified;
    if (nextState === isPetrified) return;
    isPetrified = nextState;
    holdTimer = 0;

    applyAnimationState(isPetrified);

    if (isPetrified) {
      triggerCircleRipple();
      stoneSfxStarted = false;
      leadTotal = leadDuration();
      leadTimer = leadTotal;
      if (leadTimer > 0) {
        playPanicSound();
      } else {
        playStoneTransformationSound();
      }
    } else {
      leadTimer = 0;
      stopPanicSound();
      stopStoneSound();
    }

    if (typeof onStoneStateChange === 'function') {
      onStoneStateChange(isPetrified);
    }
  }

  /* ---------- Load the Scene 10 model ---------- */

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

      mixers.length = 0;
      idleActions.length = 0;
      scaredActions.length = 0;
      gltfClips = gltf.animations || [];

      collectTargetsAndVillagers(gltf.scene);

      if (gltfClips.length > 0) {
        registerActionsForRoot(gltf.scene, gltfClips, 0);
      }

      spawnExtraVillagers();
      assignDelays();
      fitFog(gltf.scene);
      buildCircleHintRings();

      stoneProgress = 0;
      isPetrified = false;
      applyAnimationState(false);
      applyStoneBlend(0);

      console.log(`${modelPath} loaded successfully!`);
    },
    undefined,
    (error) => {
      console.error(`Error loading ${modelPath}:`, error);
    }
  );

  /* ---------- Hint message ---------- */

  const HINT_TEXT = {
    murut: 'Ketuk penduduk kampung untuk melihat sumpahan!',
    bm: 'Ketuk penduduk kampung untuk melihat sumpahan!',
    eng: 'Tap the villagers to see the curse!',
  };

  let hintEl = null;
  let hintDismissed = false;

  function ensureHintEl() {
    if (hintEl || typeof document === 'undefined') return hintEl;
    const host =
      document.getElementById('ar-container') ||
      document.getElementById('viewer-3d-stage') ||
      document.body;
    hintEl = document.createElement('div');
    hintEl.className = 'scene10-hint-badge';
    Object.assign(hintEl.style, {
      position: 'fixed',
      top: '76px',
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: '35',
      padding: '6px 14px',
      borderRadius: '999px',
      background: 'rgba(20, 14, 28, 0.86)',
      border: '1px solid rgba(192, 132, 252, 0.65)',
      color: '#f3e8ff',
      fontSize: '12px',
      fontWeight: '600',
      pointerEvents: 'none',
      transition: 'opacity 0.25s ease',
      opacity: hintDismissed ? '0' : '1',
      display: hintDismissed ? 'none' : 'block',
    });
    host.appendChild(hintEl);
    return hintEl;
  }

  function updateHintText(lang) {
    const el = ensureHintEl();
    if (!el) return;
    el.textContent = HINT_TEXT[lang] || HINT_TEXT.bm || HINT_TEXT.eng;
  }

  function dismissHint() {
    hintDismissed = true;
    const el = ensureHintEl();
    if (!el) return;
    el.style.opacity = '0';
    el.style.display = 'none';
  }

  // Raycasting tap helper
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  function handleTap(clientX, clientY, camera, domElement) {
    if (!camera || !domElement || tapTargets.length === 0) return 'none';

    const rect = domElement.getBoundingClientRect();
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(tapTargets, true);
    if (hits.length > 0) {
      dismissHint();
      triggerStone();
      return 'stone_target';
    }
    return 'none';
  }

  /* ---------- Narration audio (Murut / BM / Eng) ---------- */

  const audioFiles = {
    murut: encodeURI('./assets/audio/murut/AR page 10 murut.mpeg'),
    bm: encodeURI('./assets/audio/malay/AR page 10 malay.mp3'),
    eng: encodeURI('./assets/audio/eng/AR page 10 eng.mp3')
  };

  let currentLang = audioFiles[initialLang] ? initialLang : 'murut';
  const narrationAudio = new Audio(audioFiles[currentLang]);
  narrationAudio.preload = 'auto';
  updateHintText(currentLang);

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
    updateHintText(currentLang);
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
    stopPanicSound();
    stopStoneSound();
  }

  /* ---------- Frame update ---------- */

  let prevElapsed = 0;
  function update(elapsedTime) {
    if (disposed) return;
    const delta = Math.min(Math.max(0, elapsedTime - prevElapsed), 0.05);
    prevElapsed = elapsedTime;

    group.updateMatrixWorld(true);
    groupInv.value.copy(group.matrixWorld).invert();

    if (mixers.length > 0) {
      mixers.forEach((m) => m.update(delta));
    }

    const step = delta / Math.max(0.2, petrifyDuration);

    if (isPetrified) {
      if (leadTimer > 0) {
        leadTimer = Math.max(0, leadTimer - delta);
        if (leadTimer === 0) {
          stopPanicSound();
          playStoneTransformationSound();
        }
      } else {
        if (!stoneSfxStarted) {
          playStoneTransformationSound();
        }
        if (stoneProgress < 1) {
          stoneProgress = Math.min(1, stoneProgress + step);
          applyStoneBlend(stoneProgress);
        } else {
          stopPanicSound();
          if (!stayStoneAfterTrigger) {
            holdTimer += delta;
            if (holdTimer >= stoneHoldDuration) {
              isPetrified = false;
              stopStoneSound();
              applyAnimationState(false);
              if (typeof onStoneStateChange === 'function') {
                onStoneStateChange(false);
              }
            }
          }
        }
      }
    } else if (stoneProgress > 0) {
      stoneProgress = Math.max(0, stoneProgress - step);
      applyStoneBlend(stoneProgress);
    }

    for (let i = 0; i < hintRings.length; i++) {
      const h = hintRings[i];
      h.sprite.visible = circleHintVisible;
      if (circleHintVisible) {
        const pulse = 0.5 + 0.5 * Math.sin(elapsedTime * 3 + h.phase);
        const s = 0.1 * area.size * (0.85 + 0.25 * pulse);
        h.sprite.scale.set(s, s, 1);
        h.sprite.position.set(h.x, h.y, h.z);
        h.mat.opacity = 0.5 + 0.4 * pulse;
      }
      if (h.rippleT >= 0) {
        h.rippleT += delta;
        const p = Math.min(1, h.rippleT / 0.6);
        const s = 0.1 * area.size * (0.8 + 1.8 * p);
        h.ripple.scale.set(s, s, 1);
        h.ripple.position.set(h.x, h.y, h.z);
        h.rippleMat.opacity = (1 - p) * 0.8;
        if (p >= 1) {
          h.rippleT = -1;
          h.ripple.visible = false;
        }
      }
    }

    const leadRatio = leadTotal > 0 ? 1 - leadTimer / leadTotal : 1;
    const targetDread = isPetrified ? Math.min(1, 0.35 + leadRatio * 0.4 + stoneProgress * 0.25) : 0.15;
    fogDread += (targetDread - fogDread) * Math.min(1, delta * 3.5);

    const targetSettle = isPetrified && stoneProgress >= 0.999 ? fogSettleAmount : 0;
    fogSettle += (targetSettle - fogSettle) * Math.min(1, delta * 2.5);

    purpleFogLight.intensity = 0.6 + fogDread * 1.4 - fogSettle * 0.35;

    for (let i = 0; i < fogCount; i++) {
      const seed = fogSeeds[i];
      const spd = fogSpeed[i] * (0.7 + fogDread * 0.6);

      if (fogAnchor[i] >= 0 && focus[fogAnchor[i]]) {
        const f = focus[fogAnchor[i]];
        fogAngle[i] += fogOrbit[i] * spd * delta;
        const r = fogRadius[i] * (0.85 + 0.15 * Math.sin(elapsedTime * 0.8 + seed));
        fogPositions[i * 3] = f.cx + Math.cos(fogAngle[i]) * r;
        fogPositions[i * 3 + 2] = f.cz + Math.sin(fogAngle[i]) * r * 0.8;
      } else {
        fogPositions[i * 3] += Math.cos(seed + elapsedTime * 0.35) * 0.03 * area.size * spd * delta;
        fogPositions[i * 3 + 2] += Math.sin(seed + elapsedTime * 0.28) * 0.03 * area.size * spd * delta;
      }

      fogH[i] += 0.05 * spd * delta;
      if (fogH[i] > 1) {
        fogH[i] = 0;
        if (fogAnchor[i] < 0) {
          fogPositions[i * 3] = area.minX + Math.random() * (area.maxX - area.minX);
          fogPositions[i * 3 + 2] = area.minZ + Math.random() * (area.maxZ - area.minZ);
        }
      }
      fogPositions[i * 3 + 1] = fogY(i) + Math.sin(elapsedTime * 1.1 + seed) * 0.012 * area.size;

      const heightFade = smoothstep(0.0, 0.15, fogH[i]) * (1.0 - smoothstep(0.65, 1.0, fogH[i]));
      const pulse = 0.75 + 0.25 * Math.sin(elapsedTime * 1.2 + seed);
      const alpha = clamp01(
        fogOpacity * 0.22 * (0.35 + fogDread * 0.85) * (1.0 - fogSettle) * heightFade * pulse
      );

      const mixStorm = 0.5 + 0.5 * Math.sin(seed + elapsedTime * 0.2);
      const baseR = THREE.MathUtils.lerp(stormA[0], stormB[0], mixStorm);
      const baseG = THREE.MathUtils.lerp(stormA[1], stormB[1], mixStorm);
      const baseB = THREE.MathUtils.lerp(stormA[2], stormB[2], mixStorm);

      const settleMix = clamp01(stoneProgress * fogSettleAmount);
      fogColors[i * 4] = THREE.MathUtils.lerp(baseR, stoneMist[0], settleMix);
      fogColors[i * 4 + 1] = THREE.MathUtils.lerp(baseG, stoneMist[1], settleMix);
      fogColors[i * 4 + 2] = THREE.MathUtils.lerp(baseB, stoneMist[2], settleMix);
      fogColors[i * 4 + 3] = alpha;
    }
    fogPosAttr.needsUpdate = true;
    fogColAttr.needsUpdate = true;

    for (let i = 0; i < dustCount; i++) {
      if (dustLife[i] > 0) {
        dustLife[i] = Math.max(0, dustLife[i] - delta);
        dustPositions[i * 3] += dustVel[i * 3] * delta;
        dustPositions[i * 3 + 1] += dustVel[i * 3 + 1] * delta;
        dustPositions[i * 3 + 2] += dustVel[i * 3 + 2] * delta;
        const lifeRatio = dustLife[i] / Math.max(0.01, dustMax[i]);
        dustColors[i * 4 + 3] = clamp01(lifeRatio * 0.55 * dustAmount);
      } else {
        dustColors[i * 4 + 3] = 0;
      }
    }
    dustPosAttr.needsUpdate = true;
    dustColAttr.needsUpdate = true;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopAllAudio();

    clearCircleHintRings();
    ringTex.dispose();

    if (hintEl && hintEl.parentNode) {
      hintEl.parentNode.removeChild(hintEl);
      hintEl = null;
    }

    stoneMaterials.forEach((m) => m.dispose());
    stoneMaterials.length = 0;

    fogTexture.dispose();
    fogGeo.dispose();
    fogMat.dispose();

    dustGeo.dispose();
    dustMat.dispose();

    sceneHolder.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m && m.dispose && m.dispose());
      }
    });

    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
  }

  return {
    group,
    update,
    triggerStone,
    handleTap,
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
```[cite: 3]
