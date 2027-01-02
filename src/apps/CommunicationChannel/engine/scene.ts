import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  EdgesGeometry,
  Group,
  LinearSRGBColorSpace,
  type Matrix4,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

import rook from "../assets/rook.json";
import modelUrl from "../assets/scene.glb?url";

// 场景参数与频道网页一致。模型和棋子线框是网页自带资源。
const INK = 0x5e5e5e;
const ACCENT = 0x29ddd7;
const LINE_OPACITY = 0.46;
const GROUND_OPACITY = 0.45;
const INTRO = 2200;
const STAGE = 250;
// 入场先把顶点吸附到由粗到细的网格上，再还原成完整线框。
const STAGES = [
  { cell: 2.4, sides: 4, levels: 2 },
  { cell: 1.2, sides: 6, levels: 3 },
  { cell: 0.6, sides: 8, levels: 6 },
];
const EYE = { x: 4, y: -1.3, z: 20 };

/** 镜头从侧上方推近，随后只保留两组周期不同的缓慢漂移。 */
export function camera(time: number) {
  const intro = Math.max(0, 1 - time / INTRO) ** 4;
  const panX = 0.45 * Math.sin((Math.PI * 2 * time) / 31000);
  const panY = Math.sin((Math.PI * 2 * time) / 23000);
  const yaw = -0.35 * intro;
  const zoom = 1 + 0.9 * intro;
  return {
    panX,
    panY,
    x: (EYE.x * Math.cos(yaw) + EYE.z * Math.sin(yaw)) * zoom + panX,
    y: EYE.y * zoom + 7 * intro + panY,
    z: (EYE.z * Math.cos(yaw) - EYE.x * Math.sin(yaw)) * zoom,
  };
}

function groundHeight(x: number, z: number) {
  return (
    1.9 *
    (Math.sin(0.08 * x + 1.3) * Math.cos(0.06 * z + 0.7) +
      Math.sin(0.15 * x + 4.1) * Math.cos(0.12 * z + 2.3) * 0.5 +
      Math.sin(0.3 * x + 0.5) * Math.cos(0.25 * z + 5.1) * 0.25 +
      Math.sin(0.6 * x + 3.7) * Math.cos(0.5 * z + 1.9) * 0.1)
  );
}

function ground(columns: number, rows: number) {
  const width = 5.2;
  const depth = 2.9;
  const points: Vector3[][] = [];
  for (let row = 0; row <= rows; row++) {
    points.push([]);
    for (let col = 0; col <= columns; col++) {
      const edge = !row || !col || row === rows || col === columns;
      const jitter = () => (edge ? 0 : (Math.random() - 0.5) * 2);
      const x = (col - columns / 2) * width + jitter() * width * 0.1;
      const z = (row - rows / 2) * depth + jitter() * depth * 0.03;
      const y = groundHeight(x, z) - 2.2 - (row / rows - 0.5) * 2 * 9.6;
      points[row].push(new Vector3(x, y, z));
    }
  }
  const position: number[] = [];
  const barycentric: number[] = [];
  const alpha: number[] = [];
  const reach = (rows * depth) / 2;
  const triangle = (corners: Vector3[], bary: number[]) => {
    for (const p of corners) {
      position.push(p.x, p.y, p.z);
      const far = Math.abs(p.z) / reach;
      alpha.push(Math.max(0, far < 0.78 ? 1 : 1 - (far - 0.78) / 0.22));
    }
    barycentric.push(...bary);
  };
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < columns; col++) {
      const a = points[row][col];
      const b = points[row][col + 1];
      const c = points[row + 1][col];
      const d = points[row + 1][col + 1];
      // 第三个分量让对角线始终不可见，只画出四边形的边。
      triangle([a, b, d], [1, 1, 0, 0, 1, 0, 0, 1, 1]);
      triangle([a, d, c], [1, 0, 1, 0, 1, 1, 0, 0, 1]);
    }
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(position), 3),
  );
  geometry.setAttribute(
    "barycentric",
    new BufferAttribute(new Float32Array(barycentric), 3),
  );
  geometry.setAttribute(
    "alpha",
    new BufferAttribute(new Float32Array(alpha), 1),
  );
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      uColor: { value: new Color(INK) },
      uOpacity: { value: GROUND_OPACITY },
      uBoost: { value: 1 },
    },
    vertexShader: `
      attribute vec3 barycentric;
      attribute float alpha;
      varying vec3 vBary;
      varying float vAlpha;
      varying float vDist;
      void main() {
        vBary = barycentric;
        vAlpha = alpha;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vDist = -view.z;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uBoost;
      varying vec3 vBary;
      varying float vAlpha;
      varying float vDist;
      void main() {
        float far = smoothstep(8.0, 59.0, vDist);
        vec3 inside = step(fwidth(vBary) * 0.5 * (1.0 - far * 0.8), vBary);
        float edge = 1.0 - min(min(inside.x, inside.y), inside.z);
        float a = uOpacity * vAlpha * edge * (1.0 - far * 0.5);
        if (a < 0.005) discard;
        gl_FragColor = vec4(uColor, clamp(a * uBoost, 0.0, 1.0));
      }`,
  });
  return new Mesh(geometry, material);
}

interface Snap {
  focus: Vector3;
  origin: Vector3;
  axis: Vector3;
  right: Vector3;
  forward: Vector3;
  height: number;
  radius: number;
}

function snapper(
  frame: Snap,
  { cell, sides, levels }: (typeof STAGES)[number],
) {
  const { focus, origin, axis, right, forward, height, radius } = frame;
  const layer = height / levels;
  const sector = (Math.PI * 2) / sides;
  const offset = new Vector3();
  return (p: Vector3, model: boolean) => {
    if (model) {
      offset.copy(p).sub(origin);
      const h = offset.dot(axis);
      const x = offset.dot(right);
      const y = offset.dot(forward);
      const r = Math.hypot(x, y);
      if (h > -0.05 * height && h < 1.05 * height && r < 1.1 * radius) {
        const level = Math.min(
          height,
          Math.max(0, Math.round(h / layer) * layer),
        );
        p.copy(origin).addScaledVector(axis, level);
        if (r < 1e-5) return p;
        // 扇区以朝向镜头的一侧为对称轴，正面是平面而不是棱角。
        const turn = Math.PI / 2;
        const angle =
          turn +
          (Math.floor((Math.atan2(y, x) - turn) / sector) + 0.5) * sector;
        return p
          .addScaledVector(right, r * Math.cos(angle))
          .addScaledVector(forward, r * Math.sin(angle));
      }
    }
    return p
      .sub(focus)
      .divideScalar(cell)
      .addScalar(0.5)
      .floor()
      .multiplyScalar(cell)
      .add(focus);
  };
}

function bake(source: ArrayLike<number>, matrix: Matrix4) {
  const result = new Float32Array(source.length);
  const p = new Vector3();
  for (let i = 0; i < source.length; i += 3)
    p.fromArray(source, i).applyMatrix4(matrix).toArray(result, i);
  return result;
}

export async function createScene(
  canvas: HTMLCanvasElement,
  grid = { columns: 114, rows: 41 },
) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false });
  renderer.autoClear = false;
  const { scene: model } = await new GLTFLoader()
    .loadAsync(modelUrl)
    .catch((error: unknown) => {
      renderer.dispose();
      throw error;
    });
  model.updateMatrixWorld(true);

  const lineMaterial = new LineMaterial({
    color: INK,
    linewidth: 1.3,
    transparent: true,
    opacity: LINE_OPACITY,
    depthWrite: false,
  });
  // 只写深度，用来遮住模型背面的线。
  const occluder = new MeshBasicMaterial({
    colorWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });

  const root = new Group();
  const lines: LineSegments2[] = [];
  const solids: Mesh<BufferGeometry>[] = [];
  const addLines = (positions: ArrayLike<number>, matrix?: Matrix4) => {
    const geometry = new LineSegmentsGeometry().setPositions(
      Float32Array.from(positions),
    );
    const object = new LineSegments2(geometry, lineMaterial);
    if (matrix) object.applyMatrix4(matrix);
    object.renderOrder = 1;
    root.add(object);
    lines.push(object);
    return object;
  };
  const tower = { origin: new Vector3(), axis: new Vector3(), size: 1 };
  let shape = new Box3();
  model.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const geometry = node.geometry as BufferGeometry;
    const solid = new Mesh(geometry, occluder);
    solid.applyMatrix4(node.matrixWorld);
    root.add(solid);
    solids.push(solid);
    if (node.name.toLowerCase().includes("text")) {
      const edges = new EdgesGeometry(geometry, 1);
      addLines(edges.getAttribute("position").array, node.matrixWorld);
      edges.dispose();
    } else {
      const turn = new Quaternion();
      const scale = new Vector3();
      node.matrixWorld.decompose(tower.origin, turn, scale);
      tower.axis.set(0, 1, 0).applyQuaternion(turn);
      tower.size = scale.x;
      geometry.computeBoundingBox();
      shape = geometry.boundingBox!;
    }
  });
  const rookLines = addLines(rook);

  const box = new Box3().setFromObject(root);
  const size = box.getSize(new Vector3());
  const fit = 32 / Math.max(size.x, size.y, size.z);
  root.scale.setScalar(fit);
  root.position.copy(box.getCenter(new Vector3()).multiplyScalar(-fit));
  root.position.x -= 0.5;
  root.position.y += 1.1;
  root.rotation.y = -0.05;
  const land = ground(grid.columns, grid.rows);
  land.position.y = box.min.y;
  land.rotation.y = -0.18;
  root.add(land);
  root.updateMatrixWorld(true);

  const rookBox = new Box3().setFromObject(rookLines);
  const center = rookBox.getCenter(new Vector3());
  const axis = tower.axis.clone().transformDirection(root.matrixWorld);
  const right = new Vector3(1, 0, 0)
    .addScaledVector(tower.axis, -tower.axis.x)
    .normalize()
    .transformDirection(root.matrixWorld);
  const frame: Snap = {
    focus: new Vector3(center.x, rookBox.min.y, center.z),
    origin: tower.origin.clone().applyMatrix4(root.matrixWorld),
    axis,
    right,
    forward: new Vector3().crossVectors(right, axis),
    height: (shape.max.y - shape.min.y) * tower.size * fit,
    radius: shape.max.x * tower.size * fit,
  };

  // 之后全部使用世界坐标，入场阶段只需替换顶点。
  const scene = new Scene();
  const parts = [
    ...lines.map((object) => {
      const start = object.geometry.getAttribute("instanceStart");
      const end = object.geometry.getAttribute("instanceEnd");
      const flat: number[] = [];
      for (let i = 0; i < start.count; i++)
        flat.push(
          start.getX(i),
          start.getY(i),
          start.getZ(i),
          end.getX(i),
          end.getY(i),
          end.getZ(i),
        );
      return { object, model: true, base: bake(flat, object.matrixWorld) };
    }),
    ...[...solids, land].map((object) => ({
      object,
      model: object !== land,
      base: bake(
        object.geometry.getAttribute("position").array,
        object.matrixWorld,
      ),
    })),
  ];
  for (const { object } of parts) {
    object.removeFromParent();
    object.position.set(0, 0, 0);
    object.rotation.set(0, 0, 0);
    object.scale.setScalar(1);
    object.frustumCulled = false;
    scene.add(object);
  }

  const point = new Vector3();
  let current: number | undefined;
  const setStage = (stage: number) => {
    if (stage === current) return;
    current = stage;
    const level = STAGES[stage];
    const snap = level && snapper(frame, level);
    for (const { object, model: isModel, base } of parts) {
      let positions = base;
      if (snap) {
        positions = new Float32Array(base.length);
        for (let i = 0; i < base.length; i += 3)
          snap(point.fromArray(base, i), isModel).toArray(positions, i);
      }
      if (!(object instanceof LineSegments2)) {
        object.geometry.setAttribute(
          "position",
          new BufferAttribute(positions, 3),
        );
        continue;
      }
      // 吸附后重合的线段没有方向，画出来会变成光点。
      const kept: number[] = [];
      for (let i = 0; i < positions.length; i += 6) {
        const segment = positions.subarray(i, i + 6);
        const [a, b, c, d, e, f] = segment;
        if (Math.hypot(a - d, b - e, c - f) > 1e-4) kept.push(...segment);
      }
      object.geometry.dispose();
      object.geometry = new LineSegmentsGeometry().setPositions(
        new Float32Array(kept),
      );
    }
  };

  // 画面顶部压暗，叠在线框之上。
  const veil = new Scene();
  const veilCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const veilMaterial = new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying float vTop;
      void main() {
        vTop = uv.y;
        gl_Position = vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying float vTop;
      void main() {
        gl_FragColor = vec4(0.0, 0.0, 0.0, smoothstep(0.0, 1.0, vTop) * 0.21);
      }`,
  });
  const veilGeometry = new PlaneGeometry(2, 2);
  veil.add(new Mesh(veilGeometry, veilMaterial));

  const eye = new PerspectiveCamera(37, 1, 0.1, 1000);
  const ink = new Color(INK);
  const accent = new Color(ACCENT);
  // 地面着色器直接输出线性值，因此比模型线条更深。
  const groundAccent = new Color().setHex(ACCENT, LinearSRGBColorSpace);
  const viewport = new Vector2();

  return {
    resize(width: number, height: number) {
      const ratio = Math.min(
        window.devicePixelRatio || 1,
        2,
        2560 / width,
        1440 / height,
      );
      renderer.setDrawingBufferSize(width, height, ratio);
      lineMaterial.resolution.copy(renderer.getSize(viewport));
      eye.aspect = width / height;
      eye.updateProjectionMatrix();
    },
    render(time: number) {
      const stage = Math.floor(time / STAGE);
      const glow = STAGES[stage] ? (1 - ((time / STAGE) % 1)) * 0.6 : 0;
      setStage(Math.min(stage, STAGES.length));
      lineMaterial.color.lerpColors(ink, accent, glow);
      lineMaterial.opacity = LINE_OPACITY * (1 + glow * 1.2);
      const { uColor, uBoost } = land.material.uniforms;
      uColor.value.lerpColors(ink, groundAccent, glow * 0.4);
      uBoost.value = 1 + glow * 0.4 * 1.6;
      const view = camera(time);
      eye.position.set(view.x, view.y, view.z);
      eye.lookAt(0, 0, 0);
      renderer.clear();
      renderer.render(scene, eye);
      renderer.render(veil, veilCamera);
      return view;
    },
    dispose() {
      for (const { object } of parts) object.geometry.dispose();
      for (const material of [
        lineMaterial,
        occluder,
        land.material,
        veilMaterial,
      ])
        material.dispose();
      veilGeometry.dispose();
      renderer.dispose();
    },
  };
}
