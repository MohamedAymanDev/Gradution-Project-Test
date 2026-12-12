import { useEffect, useRef} from "react";
import * as THREE from "three";

export interface NeuralBrainCanvasProps {
  readonly isInputFocused?: boolean;
  readonly className?: string;
}

// Exact natural dimensions of `frontend/public/assets/backgrounds/login-bg.jpg`
const BG_IMAGE_ASPECT = 2752 / 1536;
const BRAIN_U_CENTER = 0.435;
const BRAIN_V_CENTER = 0.49;

// Wave origin at the back/base of the brain (brainstem + posterior cerebellum)
const WAVE_ORIGIN_U = 0.49;
const WAVE_ORIGIN_V = 0.72;

// Periodic wave timing: 3.1s sweep from back -> front + 1.1s calm pause
const WAVE_SWEEP_SEC = 3;
const WAVE_PAUSE_SEC = 1;
const WAVE_CYCLE_SEC = WAVE_SWEEP_SEC + WAVE_PAUSE_SEC;

const TAIL_SEGMENTS = 10;
const BASE_SEGMENTS = 8;
const MAX_SPARKS = 16;
const OFF_SCREEN = 9999;

interface ImageHubDef {
  readonly u: number;
  readonly v: number;
  readonly warm: boolean;
}

interface IndexedHub extends ImageHubDef {
  readonly localPos: THREE.Vector3;
  /** Normalized propagation order [0 = back/base, 1 = front-left tip] */
  readonly waveOrder: number;
}

interface DirectedConduitEdge {
  readonly from: number;
  readonly to: number;
  readonly start: THREE.Vector3;
  readonly control: THREE.Vector3;
  readonly end: THREE.Vector3;
  readonly startOrder: number;
  readonly endOrder: number;
  readonly warmFrom: boolean;
  readonly warmTo: boolean;
}

/**
 * 30 interior relay hubs aligned 1:1 with `login-bg.jpg` (`2752 x 1536`).
 */
const ANATOMICAL_HUBS: readonly ImageHubDef[] = [
  // Brainstem & lower back
  { u: 0.472, v: 0.72, warm: true },
  { u: 0.47, v: 0.655, warm: true },
  { u: 0.464, v: 0.6, warm: true },
  { u: 0.486, v: 0.59, warm: true },

  // Cerebellum & lower-right golden cluster
  { u: 0.514, v: 0.625, warm: true },
  { u: 0.538, v: 0.595, warm: true },
  { u: 0.546, v: 0.54, warm: true },
  { u: 0.512, v: 0.545, warm: true },

  // Right occipital & posterior parietal cortex
  { u: 0.556, v: 0.48, warm: true },
  { u: 0.548, v: 0.415, warm: true },
  { u: 0.522, v: 0.36, warm: true },
  { u: 0.518, v: 0.485, warm: true },
  { u: 0.506, v: 0.422, warm: true },
  { u: 0.484, v: 0.325, warm: true },

  // Central crown & core bridge
  { u: 0.476, v: 0.495, warm: true },
  { u: 0.462, v: 0.4, warm: true },
  { u: 0.44, v: 0.315, warm: true },
  { u: 0.44, v: 0.545, warm: true },
  { u: 0.432, v: 0.46, warm: false },
  { u: 0.414, v: 0.375, warm: false },

  // Left frontal & temporal lobes
  { u: 0.396, v: 0.325, warm: false },
  { u: 0.405, v: 0.57, warm: false },
  { u: 0.388, v: 0.435, warm: false },
  { u: 0.392, v: 0.51, warm: false },
  { u: 0.368, v: 0.545, warm: false },
  { u: 0.358, v: 0.355, warm: false },
  { u: 0.352, v: 0.418, warm: false },
  { u: 0.352, v: 0.485, warm: false },
  { u: 0.322, v: 0.41, warm: false },
  { u: 0.314, v: 0.482, warm: false },
];

const CONDUIT_PAIRS: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 2],
  [1, 3],
  [2, 3],
  [2, 17],
  [2, 21],
  [3, 4],
  [3, 7],
  [3, 14],
  [4, 5],
  [4, 7],
  [5, 6],
  [5, 7],
  [6, 7],
  [6, 8],
  [7, 11],
  [7, 14],
  [8, 9],
  [8, 11],
  [9, 10],
  [9, 12],
  [10, 12],
  [10, 13],
  [11, 12],
  [11, 14],
  [12, 14],
  [12, 15],
  [13, 15],
  [13, 16],
  [14, 15],
  [14, 17],
  [14, 18],
  [15, 16],
  [15, 18],
  [15, 19],
  [16, 19],
  [16, 20],
  [17, 18],
  [17, 21],
  [17, 23],
  [18, 19],
  [18, 22],
  [18, 23],
  [19, 20],
  [19, 22],
  [20, 22],
  [20, 25],
  [21, 23],
  [21, 24],
  [22, 23],
  [22, 25],
  [22, 26],
  [22, 27],
  [23, 24],
  [23, 27],
  [24, 27],
  [25, 26],
  [25, 28],
  [26, 27],
  [26, 28],
  [26, 29],
  [27, 29],
  [28, 29],
];

function hasBrowserWebGLSupport(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return (
    typeof window.WebGL2RenderingContext !== "undefined" ||
    typeof window.WebGLRenderingContext !== "undefined"
  );
}

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resolveTokenColor(
  styles: CSSStyleDeclaration | null,
  cssVarName: string,
  fallbackRgb255: readonly [number, number, number],
): THREE.Color {
  const color = new THREE.Color().setRGB(
    fallbackRgb255[0] / 255,
    fallbackRgb255[1] / 255,
    fallbackRgb255[2] / 255,
    THREE.SRGBColorSpace,
  );
  const rawValue = styles?.getPropertyValue(cssVarName).trim();
  if (rawValue) {
    try {
      color.setStyle(rawValue, THREE.SRGBColorSpace);
    } catch {
      // Keep normalized RGB token fallback
    }
  }
  return color;
}

function createRadialGlowTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) / 2;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const dist = Math.hypot(dx, dy);

      const core = Math.exp(-dist * dist * 4.2);
      const halo = Math.pow(Math.max(0, 1 - dist), 2.1) * 0.58;
      const alpha = Math.min(1, core * 0.68 + halo * 0.52);

      const offset = (y * size + x) * 4;
      data[offset] = 255;
      data[offset + 1] = 255;
      data[offset + 2] = 255;
      data[offset + 3] = Math.round(alpha * 255);
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function createStarFlareTexture(): THREE.DataTexture {
  const size = 96;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) / 2;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const dist = Math.hypot(dx, dy);
      const edgeMask = Math.max(0, 1 - dist);

      const core = Math.exp(-dist * dist * 22.0);
      const aura = Math.pow(edgeMask, 2.7) * 0.56;
      const crossH =
        Math.exp(-Math.abs(dy) * 19.0) * Math.exp(-Math.abs(dx) * 3.8);
      const crossV =
        Math.exp(-Math.abs(dx) * 19.0) * Math.exp(-Math.abs(dy) * 3.8);
      const flare = (crossH + crossV) * 0.44;

      const alpha = Math.min(
        1,
        (core + aura + flare) * Math.pow(edgeMask, 0.35),
      );

      const offset = (y * size + x) * 4;
      data[offset] = 255;
      data[offset + 1] = 255;
      data[offset + 2] = 255;
      data[offset + 3] = Math.round(alpha * 255);
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function sampleEdgePoint(
  edge: DirectedConduitEdge,
  t: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const inv = 1 - t;
  out.set(
    inv * inv * edge.start.x +
      2 * inv * t * edge.control.x +
      t * t * edge.end.x,
    inv * inv * edge.start.y +
      2 * inv * t * edge.control.y +
      t * t * edge.end.y,
    0,
  );
  return out;
}

function edgeWarmWeight(edge: DirectedConduitEdge, t: number): number {
  if (edge.warmFrom && edge.warmTo) return 1;
  if (!edge.warmFrom && !edge.warmTo) return 0;
  return t;
}

/**
 * Builds hub wave orders from back/base (0.0) to frontal tip (1.0) and orients
 * every neural pathway strictly forward along that wave direction.
 */
function buildWavePropagationGraph(rand: () => number): {
  readonly hubs: readonly IndexedHub[];
  readonly edges: readonly DirectedConduitEdge[];
  /** hub index -> indices of edges that leave that hub (forward direction) */
  readonly outgoing: readonly (readonly number[])[];
} {
  const rawDistances = ANATOMICAL_HUBS.map((hub) =>
    Math.hypot(
      (hub.u - WAVE_ORIGIN_U) * BG_IMAGE_ASPECT,
      hub.v - WAVE_ORIGIN_V,
    ),
  );
  const minDist = Math.min(...rawDistances);
  const maxDist = Math.max(...rawDistances);
  const span = Math.max(maxDist - minDist, 0.001);

  const hubs: IndexedHub[] = ANATOMICAL_HUBS.map((hub, idx) => ({
    ...hub,
    localPos: new THREE.Vector3(
      (hub.u - BRAIN_U_CENTER) * BG_IMAGE_ASPECT,
      BRAIN_V_CENTER - hub.v,
      0,
    ),
    waveOrder: ((rawDistances[idx] ?? minDist) - minDist) / span,
  }));

  const edges: DirectedConduitEdge[] = [];
  const outgoing: number[][] = hubs.map(() => []);

  for (const [a, b] of CONDUIT_PAIRS) {
    const hubA = hubs[a];
    const hubB = hubs[b];
    if (!hubA || !hubB) continue;

    // Orient edge strictly from back/base -> front so every bolt flows with the wave
    const aFirst = hubA.waveOrder <= hubB.waveOrder;
    const fromIdx = aFirst ? a : b;
    const toIdx = aFirst ? b : a;
    const fromHub = aFirst ? hubA : hubB;
    const toHub = aFirst ? hubB : hubA;

    const mid = fromHub.localPos.clone().lerp(toHub.localPos, 0.5);
    const inwardOffset = mid.clone().multiplyScalar(-0.04 * (0.5 + rand()));
    const control = mid.add(inwardOffset);

    outgoing[fromIdx]?.push(edges.length);
    edges.push({
      from: fromIdx,
      to: toIdx,
      start: fromHub.localPos.clone(),
      control,
      end: toHub.localPos.clone(),
      startOrder: fromHub.waveOrder,
      endOrder: Math.max(fromHub.waveOrder + 0.06, toHub.waveOrder),
      warmFrom: fromHub.warm,
      warmTo: toHub.warm,
    });
  }

  return { hubs, edges, outgoing };
}

/**
 * Asymmetric wave illumination envelope: sharp luminous rise as the wave front
 * arrives at `order`, followed by a smooth glowing afterimage trail.
 */
function evaluateWaveEnvelope(waveFront: number, order: number): number {
  const delta = waveFront - order;
  if (delta < -0.14 || delta > 0.6) {
    return 0;
  }
  if (delta < 0) {
    const t = (delta + 0.14) / 0.14;
    return t * t;
  }
  const decay = 1 - delta / 0.6;
  return Math.pow(decay, 1.75);
}

export function NeuralBrainCanvas({
  isInputFocused = false,
  className,
}: NeuralBrainCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const focusRef = useRef<boolean>(isInputFocused);

 const webglSupported = hasBrowserWebGLSupport();

 

  useEffect(() => {
    focusRef.current = isInputFocused;
  }, [isInputFocused]);

  useEffect(() => {
    if (!webglSupported) {
      return;
    }

    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) {
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
    } catch {
      canvas.style.display = "none";
      return;
    }

    const reducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const rootStyles =
      typeof window.getComputedStyle === "function"
        ? window.getComputedStyle(document.documentElement)
        : null;

    const goldColor = resolveTokenColor(
      rootStyles,
      "--ag-color-brand-gold-500",
      [212, 175, 122],
    );
    const ivoryColor = resolveTokenColor(
      rootStyles,
      "--ag-color-brand-ivory-50",
      [248, 246, 240],
    );
    const iceBlueColor = new THREE.Color().setRGB(
      128 / 255,
      204 / 255,
      255 / 255,
      THREE.SRGBColorSpace,
    );
    const warmGoldPeakColor = new THREE.Color().setRGB(
      255 / 255,
      224 / 255,
      166 / 255,
      THREE.SRGBColorSpace,
    );

    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    const scene = new THREE.Scene();

    const CAMERA_FOV = 35;
    const CAMERA_Z = 10;
    const initialWidth = Math.max(container.clientWidth, 320);
    const initialHeight = Math.max(container.clientHeight, 320);
    const camera = new THREE.PerspectiveCamera(
      CAMERA_FOV,
      initialWidth / initialHeight,
      0.1,
      40,
    );
    camera.position.set(0, 0, CAMERA_Z);

    const brainRoot = new THREE.Group();
    scene.add(brainRoot);

    const rand = createSeededRandom(20261202);
    const glowTexture = createRadialGlowTexture();
    const starFlareTexture = createStarFlareTexture();
    const { hubs, edges, outgoing } = buildWavePropagationGraph(rand);

    const hubCount = hubs.length;
    const edgeCount = edges.length;

    // 0. Faint resting "wiring" so the network stays readable during the calm pause
    const baseLinePositions = new Float32Array(edgeCount * BASE_SEGMENTS * 6);
    const baseLineColors = new Float32Array(edgeCount * BASE_SEGMENTS * 6);
    {
      const a = new THREE.Vector3();
      const b = new THREE.Vector3();
      for (let i = 0; i < edgeCount; i += 1) {
        const edge = edges[i];
        if (!edge) continue;
        for (let s = 0; s < BASE_SEGMENTS; s += 1) {
          sampleEdgePoint(edge, s / BASE_SEGMENTS, a);
          sampleEdgePoint(edge, (s + 1) / BASE_SEGMENTS, b);
          const o = (i * BASE_SEGMENTS + s) * 6;
          baseLinePositions[o] = a.x;
          baseLinePositions[o + 1] = a.y;
          baseLinePositions[o + 3] = b.x;
          baseLinePositions[o + 4] = b.y;
        }
      }
    }
    const baseLineColorAttr = new THREE.BufferAttribute(baseLineColors, 3);
    baseLineColorAttr.setUsage(THREE.DynamicDrawUsage);
    const baseLineGeometry = new THREE.BufferGeometry();
    baseLineGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(baseLinePositions, 3),
    );
    baseLineGeometry.setAttribute("color", baseLineColorAttr);
    const baseLineMaterial = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    brainRoot.add(new THREE.LineSegments(baseLineGeometry, baseLineMaterial));

    // 1. Soft additive lobe illumination (sweeps from back -> front with the wave)
    const hubPositions = new Float32Array(hubCount * 3);
    const lobeGlowColors = new Float32Array(hubCount * 3);
    const hubFlareColors = new Float32Array(hubCount * 3);

    for (let i = 0; i < hubCount; i += 1) {
      const hub = hubs[i];
      if (!hub) continue;
      hubPositions[i * 3] = hub.localPos.x;
      hubPositions[i * 3 + 1] = hub.localPos.y;
      hubPositions[i * 3 + 2] = 0;
    }

    const lobeGlowColorAttr = new THREE.BufferAttribute(lobeGlowColors, 3);
    lobeGlowColorAttr.setUsage(THREE.DynamicDrawUsage);
    const lobeGlowGeometry = new THREE.BufferGeometry();
    lobeGlowGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(hubPositions, 3),
    );
    lobeGlowGeometry.setAttribute("color", lobeGlowColorAttr);

    const lobeGlowMaterial = new THREE.PointsMaterial({
      size: 1.0,
      map: glowTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    brainRoot.add(new THREE.Points(lobeGlowGeometry, lobeGlowMaterial));

    // 2. Crisp starburst node flares igniting as the wave passes each hub
    const hubFlareColorAttr = new THREE.BufferAttribute(hubFlareColors, 3);
    hubFlareColorAttr.setUsage(THREE.DynamicDrawUsage);
    const hubFlareGeometry = new THREE.BufferGeometry();
    hubFlareGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(hubPositions, 3),
    );
    hubFlareGeometry.setAttribute("color", hubFlareColorAttr);

    const hubFlareMaterial = new THREE.PointsMaterial({
      size: 0.32,
      map: starFlareTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    brainRoot.add(new THREE.Points(hubFlareGeometry, hubFlareMaterial));

    // 3. Synchronized wave-front electrical surges firing strictly back -> front
    const boltLinePositions = new Float32Array(edgeCount * TAIL_SEGMENTS * 6);
    boltLinePositions.fill(OFF_SCREEN);
    const boltLineColors = new Float32Array(edgeCount * TAIL_SEGMENTS * 6);
    const boltLinePosAttr = new THREE.BufferAttribute(boltLinePositions, 3);
    boltLinePosAttr.setUsage(THREE.DynamicDrawUsage);
    const boltLineColorAttr = new THREE.BufferAttribute(boltLineColors, 3);
    boltLineColorAttr.setUsage(THREE.DynamicDrawUsage);

    const boltLineGeometry = new THREE.BufferGeometry();
    boltLineGeometry.setAttribute("position", boltLinePosAttr);
    boltLineGeometry.setAttribute("color", boltLineColorAttr);

    const boltLineMaterial = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const boltLines = new THREE.LineSegments(boltLineGeometry, boltLineMaterial);
    boltLines.frustumCulled = false;
    brainRoot.add(boltLines);

    const boltHeadPositions = new Float32Array(edgeCount * 3);
    boltHeadPositions.fill(OFF_SCREEN);
    const boltHeadColors = new Float32Array(edgeCount * 3);
    const boltHeadPosAttr = new THREE.BufferAttribute(boltHeadPositions, 3);
    boltHeadPosAttr.setUsage(THREE.DynamicDrawUsage);
    const boltHeadColorAttr = new THREE.BufferAttribute(boltHeadColors, 3);
    boltHeadColorAttr.setUsage(THREE.DynamicDrawUsage);

    const boltHeadGeometry = new THREE.BufferGeometry();
    boltHeadGeometry.setAttribute("position", boltHeadPosAttr);
    boltHeadGeometry.setAttribute("color", boltHeadColorAttr);

    const boltHeadMaterial = new THREE.PointsMaterial({
      size: 0.22,
      map: starFlareTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.98,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    const boltHeads = new THREE.Points(boltHeadGeometry, boltHeadMaterial);
    boltHeads.frustumCulled = false;
    brainRoot.add(boltHeads);

    // 4. Idle "thought" sparks: small signals that hop hub -> hub through the
    //    network, mostly during the calm pause between waves
    const sparkEdge = new Int32Array(MAX_SPARKS).fill(-1);
    const sparkT = new Float32Array(MAX_SPARKS);
    const sparkSpeed = new Float32Array(MAX_SPARKS);
    const sparkAge = new Float32Array(MAX_SPARKS);
    const sparkHops = new Int8Array(MAX_SPARKS);
    const sparkPositions = new Float32Array(MAX_SPARKS * 3);
    sparkPositions.fill(OFF_SCREEN);
    const sparkColors = new Float32Array(MAX_SPARKS * 3);
    const sparkPosAttr = new THREE.BufferAttribute(sparkPositions, 3);
    sparkPosAttr.setUsage(THREE.DynamicDrawUsage);
    const sparkColorAttr = new THREE.BufferAttribute(sparkColors, 3);
    sparkColorAttr.setUsage(THREE.DynamicDrawUsage);
    const sparkGeometry = new THREE.BufferGeometry();
    sparkGeometry.setAttribute("position", sparkPosAttr);
    sparkGeometry.setAttribute("color", sparkColorAttr);
    const sparkMaterial = new THREE.PointsMaterial({
      size: 0.03,
      map: starFlareTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    const sparks = new THREE.Points(sparkGeometry, sparkMaterial);
    sparks.frustumCulled = false;
    brainRoot.add(sparks);

    const tempColor = new THREE.Color();
    const segStart = new THREE.Vector3();
    const segEnd = new THREE.Vector3();
    const headPos = new THREE.Vector3();

    // Subtle pointer proximity glow
    let pointerU = BRAIN_U_CENTER;
    let pointerV = BRAIN_V_CENTER;
    let pointerActive = false;

    function handlePointerMove(event: PointerEvent) {
      if (!container || window.innerWidth < 1024) {
        pointerActive = false;
        return;
      }
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const viewAspect = rect.width / rect.height;
      const nx = (event.clientX - rect.left) / rect.width;
      const ny = (event.clientY - rect.top) / rect.height;

      if (viewAspect > BG_IMAGE_ASPECT) {
        const visibleVFraction = BG_IMAGE_ASPECT / viewAspect;
        pointerU = nx;
        pointerV = 0.5 + (ny - 0.5) * visibleVFraction;
      } else {
        const visibleUFraction = viewAspect / BG_IMAGE_ASPECT;
        pointerU = 0.5 + (nx - 0.5) * visibleUFraction;
        pointerV = ny;
      }
      pointerActive = true;
    }

    function resetPointer() {
      pointerActive = false;
    }

    function updateSize() {
      if (!container) return;
      const width = Math.max(container.clientWidth, 1);
      const height = Math.max(container.clientHeight, 1);
      const viewAspect = width / height;

      camera.aspect = viewAspect;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);

      const visH = 2 * CAMERA_Z * Math.tan((CAMERA_FOV * Math.PI) / 360);
      const visW = visH * viewAspect;

      let imgWorldW: number;
      let imgWorldH: number;
      if (viewAspect > BG_IMAGE_ASPECT) {
        imgWorldW = visW;
        imgWorldH = visW / BG_IMAGE_ASPECT;
      } else {
        imgWorldH = visH;
        imgWorldW = visH * BG_IMAGE_ASPECT;
      }

      brainRoot.position.set(
        (BRAIN_U_CENTER - 0.5) * imgWorldW,
        (0.5 - BRAIN_V_CENTER) * imgWorldH,
        0,
      );
      brainRoot.scale.setScalar(imgWorldH);

      lobeGlowMaterial.size = 0.28 * imgWorldH;
      hubFlareMaterial.size = 0.062 * imgWorldH;
      boltHeadMaterial.size = 0.044 * imgWorldH;
      sparkMaterial.size = 0.03 * imgWorldH;
    }

    updateSize();

    // ---------- animation state ----------
    let rafId: number | null = null;
    let disposed = false;
    let contextIsLost = false;
    let cycleTime = 0;
    let totalTime = 0;
    let lastTimestamp = performance.now();
    let focusLevel = 0;
    let wasFocused = false;
    let pointerLevel = 0;
    let sparkSpawnAcc = 0;

    function spawnSpark() {
      if (edgeCount === 0) return;
      for (let k = 0; k < MAX_SPARKS; k += 1) {
        if (sparkEdge[k] === -1) {
          sparkEdge[k] = Math.floor(rand() * edgeCount);
          sparkT[k] = 0;
          sparkAge[k] = 0;
          sparkSpeed[k] = 0.9 + rand() * 0.9;
          sparkHops[k] = 2 + Math.floor(rand() * 4);
          return;
        }
      }
    }

    function step(dt: number) {
      const isFocused = focusRef.current;

      // Smooth transitions instead of abrupt jumps when the input gains focus
      focusLevel += ((isFocused ? 1 : 0) - focusLevel) * (1 - Math.exp(-dt * 4));
      pointerLevel +=
        ((pointerActive ? 1 : 0) - pointerLevel) * (1 - Math.exp(-dt * 6));

      const speedMult = 1 + 0.3 * focusLevel;
      const glowMult = 1 + 0.25 * focusLevel;

      totalTime += dt;
      cycleTime = (cycleTime + dt * speedMult) % WAVE_CYCLE_SEC;

      // Focusing the input fires an immediate wave if we are in the calm pause
      if (isFocused && !wasFocused && cycleTime > WAVE_SWEEP_SEC) {
        cycleTime = 0;
      }
      wasFocused = isFocused;

      const sweeping = cycleTime < WAVE_SWEEP_SEC;
      const sweepProgress = Math.min(1, cycleTime / WAVE_SWEEP_SEC);
      const easedSweep = 0.5 - 0.5 * Math.cos(Math.PI * sweepProgress);
      // Sweeps from -0.15 (back/base) -> 1.45 (past frontal tip)
      const waveFront = sweeping ? -0.15 + easedSweep * 1.6 : 1.45;

      // 1. Illuminate hubs & lobes sequentially as the wave sweeps across the brain
      for (let i = 0; i < hubCount; i += 1) {
        const hub = hubs[i];
        if (!hub) continue;

        const waveEnergy = evaluateWaveEnvelope(waveFront, hub.waveOrder);
        const breath =
          0.5 + 0.5 * Math.sin(totalTime * 0.9 + hub.waveOrder * 5.0 + i);

        let pointerBoost = 0;
        if (pointerLevel > 0.001) {
          const du = (hub.u - pointerU) * BG_IMAGE_ASPECT;
          const dv = hub.v - pointerV;
          const dist = Math.hypot(du, dv);
          pointerBoost = Math.max(0, 1 - dist / 0.22) * 0.45 * pointerLevel;
        }

        const flareStrength =
          (0.26 + breath * 0.12 + waveEnergy * 0.95 + pointerBoost * 0.6) *
          glowMult;
        const lobeStrength =
          (0.24 + breath * 0.1 + waveEnergy * 0.6 + pointerBoost * 0.38) *
          glowMult;

        const offset = i * 3;
        tempColor
          .copy(hub.warm ? warmGoldPeakColor : iceBlueColor)
          .lerp(ivoryColor, Math.min(1, waveEnergy * 0.65))
          .multiplyScalar(flareStrength);
        hubFlareColors[offset] = tempColor.r;
        hubFlareColors[offset + 1] = tempColor.g;
        hubFlareColors[offset + 2] = tempColor.b;

        tempColor
          .copy(hub.warm ? goldColor : iceBlueColor)
          .multiplyScalar(lobeStrength);
        lobeGlowColors[offset] = tempColor.r;
        lobeGlowColors[offset + 1] = tempColor.g;
        lobeGlowColors[offset + 2] = tempColor.b;
      }
      hubFlareColorAttr.needsUpdate = true;
      lobeGlowColorAttr.needsUpdate = true;

      // 2. Resting wiring + electrical surges along each conduit
      for (let i = 0; i < edgeCount; i += 1) {
        const edge = edges[i];
        if (!edge) continue;

        // --- resting wiring: dim, brightens as the wave front passes ---
        const edgeEnergy = evaluateWaveEnvelope(
          waveFront,
          (edge.startOrder + edge.endOrder) * 0.5,
        );
        tempColor
          .copy(iceBlueColor)
          .lerp(goldColor, edgeWarmWeight(edge, 0.5))
          .multiplyScalar((0.24 + edgeEnergy * 0.5) * glowMult);
        const baseStart = i * BASE_SEGMENTS * 6;
        for (let k = 0; k < BASE_SEGMENTS * 2; k += 1) {
          const o = baseStart + k * 3;
          baseLineColors[o] = tempColor.r;
          baseLineColors[o + 1] = tempColor.g;
          baseLineColors[o + 2] = tempColor.b;
        }

        // --- travelling bolt ---
        const lineBase = i * TAIL_SEGMENTS * 6;
        const headBase = i * 3;
        const edgeSpan = Math.max(0.09, edge.endOrder - edge.startOrder + 0.08);
        const rawProgress = (waveFront - edge.startOrder) / edgeSpan;

        if (rawProgress <= 0 || rawProgress >= 1.35) {
          for (let k = 0; k < TAIL_SEGMENTS * 6; k += 1) {
            boltLinePositions[lineBase + k] = OFF_SCREEN;
            boltLineColors[lineBase + k] = 0;
          }
          boltHeadPositions[headBase] = OFF_SCREEN;
          boltHeadPositions[headBase + 1] = OFF_SCREEN;
          boltHeadPositions[headBase + 2] = 0;
          boltHeadColors[headBase] = 0;
          boltHeadColors[headBase + 1] = 0;
          boltHeadColors[headBase + 2] = 0;
          continue;
        }

        const headT = Math.min(1, rawProgress);
        const fadeOut =
          rawProgress > 1 ? Math.max(0, 1 - (rawProgress - 1) / 0.35) : 1;
        const tailSpan = 0.55;

        for (let s = 0; s < TAIL_SEGMENTS; s += 1) {
          const frac0 = s / TAIL_SEGMENTS;
          const frac1 = (s + 1) / TAIL_SEGMENTS;
          const t0 = Math.max(0, headT - tailSpan * (1 - frac0));
          const t1 = Math.max(0, headT - tailSpan * (1 - frac1));

          sampleEdgePoint(edge, t0, segStart);
          sampleEdgePoint(edge, t1, segEnd);

          const jitterAmp = 0.0018 * Math.sin(frac1 * Math.PI);
          const crackle = Math.sin(totalTime * 26.0 + i * 2.9 + s * 2.1);
          segStart.y += crackle * jitterAmp;
          segEnd.x -= crackle * jitterAmp;

          const segOffset = lineBase + s * 6;
          boltLinePositions[segOffset] = segStart.x;
          boltLinePositions[segOffset + 1] = segStart.y;
          boltLinePositions[segOffset + 2] = 0;
          boltLinePositions[segOffset + 3] = segEnd.x;
          boltLinePositions[segOffset + 4] = segEnd.y;
          boltLinePositions[segOffset + 5] = 0;

          const warmWeight = edgeWarmWeight(edge, headT);
          const intensity0 = Math.pow(frac0, 1.8) * fadeOut * glowMult;
          const intensity1 = Math.pow(frac1, 1.45) * fadeOut * glowMult;

          tempColor
            .copy(iceBlueColor)
            .lerp(warmGoldPeakColor, warmWeight)
            .lerp(ivoryColor, frac0 * 0.52)
            .multiplyScalar(intensity0);
          boltLineColors[segOffset] = tempColor.r;
          boltLineColors[segOffset + 1] = tempColor.g;
          boltLineColors[segOffset + 2] = tempColor.b;

          tempColor
            .copy(iceBlueColor)
            .lerp(warmGoldPeakColor, warmWeight)
            .lerp(ivoryColor, frac1 * 0.72)
            .multiplyScalar(intensity1);
          boltLineColors[segOffset + 3] = tempColor.r;
          boltLineColors[segOffset + 4] = tempColor.g;
          boltLineColors[segOffset + 5] = tempColor.b;
        }

        sampleEdgePoint(edge, headT, headPos);
        boltHeadPositions[headBase] = headPos.x;
        boltHeadPositions[headBase + 1] = headPos.y;
        boltHeadPositions[headBase + 2] = 0;

        const headPulse = Math.sin(Math.PI * headT) * fadeOut;
        tempColor
          .copy(iceBlueColor)
          .lerp(warmGoldPeakColor, edgeWarmWeight(edge, headT))
          .lerp(ivoryColor, 0.75)
          .multiplyScalar(headPulse * 0.95 * glowMult);
        boltHeadColors[headBase] = tempColor.r;
        boltHeadColors[headBase + 1] = tempColor.g;
        boltHeadColors[headBase + 2] = tempColor.b;
      }

      baseLineColorAttr.needsUpdate = true;
      boltLinePosAttr.needsUpdate = true;
      boltLineColorAttr.needsUpdate = true;
      boltHeadPosAttr.needsUpdate = true;
      boltHeadColorAttr.needsUpdate = true;

      // 3. Idle sparks hopping through the network (more of them while calm)
      sparkSpawnAcc += dt * (sweeping ? 4 : 8) * (1 + focusLevel);
      while (sparkSpawnAcc >= 1) {
        sparkSpawnAcc -= 1;
        spawnSpark();
      }

      for (let k = 0; k < MAX_SPARKS; k += 1) {
        const o = k * 3;
        const edgeIdx = sparkEdge[k] ?? -1;
        const edge = edgeIdx >= 0 ? edges[edgeIdx] : undefined;
        if (!edge) {
          sparkEdge[k] = -1;
          sparkPositions[o] = OFF_SCREEN;
          sparkPositions[o + 1] = OFF_SCREEN;
          sparkPositions[o + 2] = 0;
          sparkColors[o] = 0;
          sparkColors[o + 1] = 0;
          sparkColors[o + 2] = 0;
          continue;
        }

        sparkAge[k] = (sparkAge[k] ?? 0) + dt;
        let t = (sparkT[k] ?? 0) + (sparkSpeed[k] ?? 1) * dt;
        let current = edge;

        if (t >= 1) {
          sparkHops[k] = (sparkHops[k] ?? 0) - 1;
          const next = outgoing[edge.to];
          if ((sparkHops[k] ?? 0) <= 0 || !next || next.length === 0) {
            sparkEdge[k] = -1;
            sparkPositions[o] = OFF_SCREEN;
            sparkPositions[o + 1] = OFF_SCREEN;
            sparkPositions[o + 2] = 0;
            sparkColors[o] = 0;
            sparkColors[o + 1] = 0;
            sparkColors[o + 2] = 0;
            continue;
          }
          const nextIdx = next[Math.floor(rand() * next.length)] ?? 0;
          const nextEdge = edges[nextIdx];
          if (!nextEdge) {
            sparkEdge[k] = -1;
            sparkPositions[o] = OFF_SCREEN;
            sparkPositions[o + 1] = OFF_SCREEN;
            sparkPositions[o + 2] = 0;
            sparkColors[o] = 0;
            sparkColors[o + 1] = 0;
            sparkColors[o + 2] = 0;
            continue;
          }
          sparkEdge[k] = nextIdx;
          current = nextEdge;
          t = 0;
        }
        sparkT[k] = t;

        sampleEdgePoint(current, t, headPos);
        sparkPositions[o] = headPos.x;
        sparkPositions[o + 1] = headPos.y;
        sparkPositions[o + 2] = 0;

        const fadeIn = Math.min(1, (sparkAge[k] ?? 0) / 0.35);
        const fadeTail = (sparkHops[k] ?? 0) === 1 ? 1 - t : 1;
        const intensity =
          (0.55 + 0.45 * Math.sin(Math.PI * t)) * fadeIn * fadeTail;
        tempColor
          .copy(iceBlueColor)
          .lerp(warmGoldPeakColor, edgeWarmWeight(current, t))
          .lerp(ivoryColor, 0.5)
          .multiplyScalar(intensity * 0.85 * glowMult);
        sparkColors[o] = tempColor.r;
        sparkColors[o + 1] = tempColor.g;
        sparkColors[o + 2] = tempColor.b;
      }
      sparkPosAttr.needsUpdate = true;
      sparkColorAttr.needsUpdate = true;
    }

    function drawOnce() {
      // Reduced-motion: a single, static, mid-sweep frame
      cycleTime = WAVE_SWEEP_SEC * 0.6;
      step(0);
      renderer.render(scene, camera);
    }

    function onResize() {
      updateSize();
      if (reducedMotion && !contextIsLost) drawOnce();
    }

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(onResize)
        : null;
    resizeObserver?.observe(container);
    if (!resizeObserver) {
      window.addEventListener("resize", onResize);
    }
    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.addEventListener("mouseleave", resetPointer);
    window.addEventListener("blur", resetPointer);

    function renderFrame(now: number) {
      if (disposed || document.hidden || contextIsLost) {
        rafId = null;
        return;
      }

      const rawDelta = (now - lastTimestamp) / 1000;
      lastTimestamp = now;
      const dt = Math.min(Math.max(rawDelta, 0), 0.05);

      step(dt);
      renderer.render(scene, camera);
      rafId = window.requestAnimationFrame(renderFrame);
    }

    function startLoop() {
      if (reducedMotion) {
        if (!disposed && !contextIsLost) drawOnce();
        return;
      }
      if (!disposed && !document.hidden && !contextIsLost && rafId === null) {
        lastTimestamp = performance.now();
        rafId = window.requestAnimationFrame(renderFrame);
      }
    }

    function stopLoop() {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function handleVisibilityChange() {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    }

    // Context loss is recoverable: pause, then resume when the browser restores it
    // (three.js re-uploads GPU resources automatically).
    function handleContextLost(event: Event) {
      event.preventDefault();
      contextIsLost = true;
      stopLoop();
    }

    function handleContextRestored() {
      contextIsLost = false;
      startLoop();
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    canvas.addEventListener("webglcontextlost", handleContextLost, false);
    canvas.addEventListener("webglcontextrestored", handleContextRestored, false);

    startLoop();

    return () => {
      disposed = true;
      stopLoop();

      resizeObserver?.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("mouseleave", resetPointer);
      window.removeEventListener("blur", resetPointer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      canvas.removeEventListener("webglcontextlost", handleContextLost, false);
      canvas.removeEventListener(
        "webglcontextrestored",
        handleContextRestored,
        false,
      );

      baseLineGeometry.dispose();
      baseLineMaterial.dispose();
      lobeGlowGeometry.dispose();
      lobeGlowMaterial.dispose();
      hubFlareGeometry.dispose();
      hubFlareMaterial.dispose();
      boltLineGeometry.dispose();
      boltLineMaterial.dispose();
      boltHeadGeometry.dispose();
      boltHeadMaterial.dispose();
      sparkGeometry.dispose();
      sparkMaterial.dispose();
      glowTexture.dispose();
      starFlareTexture.dispose();
      renderer.dispose();
    };
  }, [webglSupported]);

  if (!webglSupported) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      data-testid="neural-brain-stage"
      className={className ?? "pointer-events-none relative h-full w-full"}
    >
      <canvas
        ref={canvasRef}
        className="pointer-events-none block h-full w-full"
      />
    </div>
  );
}

export default NeuralBrainCanvas;
