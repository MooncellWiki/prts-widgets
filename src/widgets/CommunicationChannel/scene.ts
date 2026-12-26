// 背景以透视相机投影三维坐标。地形网格只生成一次，镜头运动时重新投影。
const tau = Math.PI * 2;
type Vertex = [number, number, number];
type Point = [number, number];

export function camera(time: number) {
  const intro = Math.max(0, 1 - time / 2200) ** 4;
  const panX = 0.45 * Math.sin((tau * time) / 31000);
  const panY = Math.sin((tau * time) / 23000);
  const yaw = -0.35 * intro;
  const distance = 1 + 0.9 * intro;
  return {
    panX,
    panY,
    x: (4 * Math.cos(yaw) + 20 * Math.sin(yaw)) * distance + panX,
    y: -1.3 * distance + 7 * intro + panY,
    z: (20 * Math.cos(yaw) - 4 * Math.sin(yaw)) * distance,
  };
}

function projector(
  view: ReturnType<typeof camera>,
  width: number,
  height: number,
) {
  const { x, y, z } = view;
  const xz = Math.hypot(x, z);
  const dist = Math.hypot(xz, y);
  const c = z / xz,
    s = x / xz,
    pitch = y / dist,
    tilt = xz / dist;
  const lens = height / (2 * Math.tan((37 * Math.PI) / 360));
  return ([px, py, pz]: Vertex): Point => {
    const depth = px * s + pz * c;
    const denominator = dist - depth * tilt - py * pitch;
    const scale = lens / denominator;
    if (denominator <= 0.1) return [NaN, NaN];
    return [
      width / 2 + (px * c - pz * s) * scale,
      height / 2 - (py * tilt - depth * pitch) * scale,
    ];
  };
}

function terrain() {
  const rows: Vertex[][] = [];
  for (let row = 0; row <= 41; row++) {
    const line: Vertex[] = [];
    for (let col = 0; col <= 114; col++) {
      const x = (col - 57) * 2.5 + 0.2 * Math.sin(row * 153 + col * 113);
      const z = (row - 20.5) * 1.4 + 0.04 * Math.cos(col * 131 + row * 97);
      const y =
        -4.4 -
        z * 0.2 +
        Math.sin(0.16 * x + 1.3) * Math.cos(0.13 * z + 0.7) * 0.92 +
        Math.sin(0.31 * x + 4.1) * Math.cos(0.25 * z + 2.3) * 0.46 +
        Math.sin(0.62 * x + 0.5) * Math.cos(0.52 * z + 5.1) * 0.23;
      line.push([x * 0.974 - z * 0.228, y, x * 0.228 + z * 0.974]);
    }
    rows.push(line);
  }
  return rows;
}

// 沿车形棋子的剖面旋转建模。入场只移动镜头，不改变棋子的拓扑。
const profile = [
  [-3.25, 1.18],
  [-3, 1.18],
  [-2.9, 1.02],
  [-2.64, 1.17],
  [-2.34, 0.98],
  [-2.08, 0.98],
  [-1.92, 0.79],
  [-0.96, 0.58],
  [-0.1, 0.56],
  [0.12, 0.77],
  [0.18, 0.71],
  [0.64, 0.75],
  [0.91, 0.76],
];

export function drawScene(ctx: CanvasRenderingContext2D) {
  const ground = terrain();
  return (time: number, w: number, h: number) => {
    const view = camera(time);
    const project = projector(view, w, h);
    const ink = "#5e5e5e";
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const v = Math.round(186 * (0.79 + 0.21 * t * t * (3 - 2 * t)));
      bg.addColorStop(t, `rgb(${v} ${v} ${v})`);
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.6, h / 1500);
    const grid = ground.map((row) => row.map(project));
    for (let row = 0; row < grid.length; row++) {
      ctx.beginPath();
      const line = grid[row];
      for (let col = 0; col < line.length; col++) {
        const [x, y] = line[col];
        if (!Number.isFinite(x) || x < -w * 0.4 || x > w * 1.4 || y > h * 1.4)
          continue;
        for (const dest of [line[col + 1], grid[row + 1]?.[col]]) {
          if (!dest || !Number.isFinite(dest[0])) continue;
          ctx.moveTo(x, y);
          ctx.lineTo(...dest);
        }
      }
      ctx.globalAlpha = Math.max(0, Math.min(0.72, (row - 2) * 0.034));
      ctx.stroke();
    }

    // 按字放到同一个斜向平面上，投影前后两层轮廓。
    const sign = (text: string, x: number, y: number, spacing: number) => {
      ctx.font = "500 100px RICCMono, monospace";
      ctx.textBaseline = "alphabetic";
      for (let i = 0; i < text.length; i++) {
        const u = x + i * spacing;
        const pos = (dx: number, dy: number, dz: number) =>
          project([u + dx, y + dy, 0.05 * u + dz]);
        const [a, b] = pos(0, 0, 0),
          [c, d] = pos(1, 0, 0.05),
          [e, f] = pos(0, 1, 0),
          [j, k] = pos(0, 0, -0.2);
        ctx.save();
        ctx.globalAlpha = 0.54;
        ctx.lineWidth = 1.08;
        const draw = (left: number, top: number) => {
          ctx.setTransform(
            (c - a) * 0.0138,
            (d - b) * 0.0138,
            (a - e) * 0.0138,
            (b - f) * 0.0138,
            left,
            top,
          );
          ctx.strokeText(text[i], 0, 0);
        };
        draw(j, k);
        draw(a, b);
        ctx.restore();
      }
    };
    sign("RHODES ISLAND COMMUNICATION CHANNEL", -13.2, 1.78, 0.78);
    sign("///******///", -4.05, 3.02, 0.78);
    const sides = 16;
    const loops = profile.map(([y, r], level) =>
      Array.from({ length: sides }, (_, side) => {
        const rad = (side * tau) / sides - 0.05;
        const crenel = level === profile.length - 1 && side % 4 >= 2 ? 0.23 : 0;
        return project([
          -0.5 + Math.cos(rad) * r,
          y - crenel,
          Math.sin(rad) * r,
        ]);
      }),
    );
    ctx.globalAlpha = 1;
    ctx.fillStyle = bg;
    ctx.lineWidth = h / 1150;
    for (let l = 1; l < loops.length; l++) {
      const row = loops[l],
        last = loops[l - 1];
      for (let i = 0; i < sides; i++) {
        const next = (i + 1) % sides;
        const a = row[i],
          b = row[next],
          d = last[i];
        if ((b[0] - a[0]) * (d[1] - a[1]) < (b[1] - a[1]) * (d[0] - a[0]))
          continue;
        ctx.beginPath();
        ctx.moveTo(...a);
        ctx.lineTo(...b);
        ctx.lineTo(...last[next]);
        ctx.lineTo(...d);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 0.48;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    return view;
  };
}
