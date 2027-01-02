import { h, nextTick, render } from "vue";

import { describe, expect, it, onTestFinished, vi } from "vitest";

import { readSpineMeta } from "@/apps/SpineViewer/data";
import {
  chainMembers,
  chainOf,
  defaultAnim,
  groupAnims,
  nextInChain,
  sortModels,
  sortSkins,
  summarize,
} from "@/apps/SpineViewer/engine/anims";
import {
  AnimationBounds,
  FALLBACK_BOUNDS,
  isValidBounds,
  mergeBounds,
  sampleAnimationBounds,
} from "@/apps/SpineViewer/engine/bounds";
import {
  hexToHsv,
  hsvToHex,
  normalizeHex,
} from "@/apps/SpineViewer/engine/color";
import { encodeGif, planGif } from "@/apps/SpineViewer/engine/gif";
import spine from "@/apps/SpineViewer/engine/runtime/spine-webgl";
import { parseZoomPercent } from "@/apps/SpineViewer/engine/zoom";
import Transport from "@/apps/SpineViewer/ui/Transport.vue";

const anim = (name: string, duration = 1) => summarize(name, duration, []);
const names = (list: { name: string }[]) => list.map((a) => a.name);

describe("Spine 骨骼下载", () => {
  it.each([
    { handler: "onload", status: 404, body: "<Code>NoSuchKey</Code>" },
    { handler: "onerror", status: 0, body: "" },
  ] as const)(
    "$handler 时把状态 $status 和响应正文交给错误回调",
    ({ handler, status, body }) => {
      const request = vi
        .spyOn(XMLHttpRequest.prototype, "send")
        .mockImplementation(function (this: XMLHttpRequest) {
          Object.defineProperty(this, "status", { value: status });
          Object.defineProperty(this, "response", {
            value: body ? new TextEncoder().encode(body).buffer : null,
          });
          this[handler]?.(new ProgressEvent(handler.slice(2)));
        });
      const assets = new spine.AssetManager(vi.fn());
      const success = vi.fn();
      const error = vi.fn();

      try {
        assets.loadBinary("model.skel", success, error);
        expect(success).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledExactlyOnceWith(
          "model.skel",
          `Couldn't load binary model.skel: status ${status}${body ? `, ${body}` : ""}`,
        );
        expect(assets.isLoadingComplete()).toBe(true);
      } finally {
        request.mockRestore();
      }
    },
  );
});

describe("Spine 动作取景", () => {
  function region(left: number, right: number) {
    const att = new spine.RegionAttachment("region");
    att.offset = [left, 2, left, 6, right, 6, right, 2];
    return att;
  }

  function scene(withEndSlot = true) {
    const data = new spine.SkeletonData();
    const root = new spine.BoneData(0, "root", null!);
    data.bones.push(root);
    for (const name of ["mask", "background", "end", "foreground"]) {
      data.slots.push(new spine.SlotData(data.slots.length, name, root));
    }
    const sk = new spine.Skeleton(data);
    sk.updateWorldTransform();
    const [mask, background, end, foreground] = sk.slots;
    const clip = new spine.ClippingAttachment("mask");
    clip.vertices = [0, 0, 0, 10, 10, 10, 10, 0];
    clip.worldVerticesLength = clip.vertices.length;
    if (withEndSlot) clip.endSlot = end.data;
    mask.setAttachment(clip);
    return { sk, mask, background, end, foreground };
  }

  it("只合并遮罩内的背景，遮罩结束插槽本身也要裁剪", () => {
    const { sk, mask, background, end } = scene();
    mask.color.a = 0;
    background.setAttachment(region(7000, 7100));
    end.setAttachment(region(2, 15));
    const bounds = new AnimationBounds();
    bounds.addPose(sk);
    background.setAttachment(region(-4500, -4400));
    bounds.addPose(sk);
    expect(bounds.value).toEqual({
      x0: expect.closeTo(2),
      y0: expect.closeTo(2),
      x1: expect.closeTo(10),
      y1: expect.closeTo(6),
    });
  });

  it("按网格三角形与遮罩的交集取景，空的结束插槽仍然解除遮罩", () => {
    const { sk, background, foreground } = scene();
    const mesh = new spine.MeshAttachment("mesh");
    mesh.vertices = [-5, 0, 5, 0, -5, 10];
    mesh.worldVerticesLength = mesh.vertices.length;
    mesh.triangles = [0, 1, 2];
    mesh.uvs = [0, 0, 1, 0, 0, 1];
    background.setAttachment(mesh);
    foreground.setAttachment(region(20, 25));
    const bounds = new AnimationBounds();
    bounds.addPose(sk);
    expect(bounds.value).toEqual({
      x0: expect.closeTo(0),
      y0: expect.closeTo(0),
      x1: expect.closeTo(25),
      y1: expect.closeTo(6),
    });
  });

  it("遮罩没有结束插槽时只持续到当帧末尾", () => {
    const { sk, background } = scene(false);
    background.setAttachment(region(2, 12));
    const bounds = new AnimationBounds();
    bounds.addPose(sk);
    sk.setSlotsToSetupPose();
    background.setAttachment(region(-20, -10));
    bounds.addPose(sk);
    expect(bounds.value.x0).toBeCloseTo(-20);
    expect(bounds.value.x1).toBeCloseTo(10);
  });

  it("非激活骨骼和透明结束插槽与 SkeletonRenderer.draw 行为一致", () => {
    const data = new spine.SkeletonData();
    const root = new spine.BoneData(0, "root", null!);
    const maskBone = new spine.BoneData(1, "maskBone", root);
    const endBone = new spine.BoneData(2, "endBone", root);
    data.bones.push(root, maskBone, endBone);
    data.slots.push(
      new spine.SlotData(0, "mask", maskBone),
      new spine.SlotData(1, "background", root),
      new spine.SlotData(2, "end", endBone),
      new spine.SlotData(3, "foreground", root),
    );
    const sk = new spine.Skeleton(data);
    sk.updateWorldTransform();
    const [mask, background, end, foreground] = sk.slots;
    const clip = new spine.ClippingAttachment("mask");
    clip.vertices = [0, 0, 0, 10, 10, 10, 10, 0];
    clip.worldVerticesLength = clip.vertices.length;
    clip.endSlot = end.data;
    mask.setAttachment(clip);
    background.setAttachment(region(100, 120));
    end.setAttachment(region(4, 15));
    foreground.setAttachment(region(20, 25));

    // 结束插槽骨骼未激活时：不计入结束插槽本身，但仍解除遮罩
    sk.bones[2].active = false;
    const b1 = new AnimationBounds();
    b1.addPose(sk);
    expect(b1.value).toEqual({
      x0: expect.closeTo(20),
      y0: expect.closeTo(2),
      x1: expect.closeTo(25),
      y1: expect.closeTo(6),
    });

    // 结束插槽透明时：跳过结束插槽本身，但仍解除遮罩
    sk.bones[2].active = true;
    end.color.a = 0;
    const b2 = new AnimationBounds();
    b2.addPose(sk);
    expect(b2.value).toEqual({
      x0: expect.closeTo(20),
      y0: expect.closeTo(2),
      x1: expect.closeTo(25),
      y1: expect.closeTo(6),
    });

    // 遮罩骨骼未激活时：不启动裁剪
    sk.bones[1].active = false;
    const b3 = new AnimationBounds();
    b3.addPose(sk);
    expect(b3.value).toEqual({
      x0: expect.closeTo(20),
      y0: expect.closeTo(2),
      x1: expect.closeTo(120),
      y1: expect.closeTo(6),
    });
  });

  it("按最终有效透明度乘积过滤不可见附件", () => {
    const { sk, background, foreground } = scene();
    sk.setSlotsToSetupPose();
    const hidden = region(5000, 5100);
    hidden.color.a = 0.1;
    background.color.a = 0.1; // 乘积 0.01 < 0.02
    background.setAttachment(hidden);
    foreground.setAttachment(region(10, 20));
    const bounds = new AnimationBounds();
    bounds.addPose(sk);
    expect(bounds.value).toEqual({
      x0: expect.closeTo(10),
      y0: expect.closeTo(2),
      x1: expect.closeTo(20),
      y1: expect.closeTo(6),
    });
  });

  it("凹多边形与嵌套遮罩的裁剪结果与 SkeletonRenderer.draw 一致", () => {
    const fakeRegion = {
      renderObject: { texture: {} },
    } as unknown as spine.TextureRegion;
    const { sk, mask, background, end, foreground } = scene();
    // L 形凹遮罩
    const concave = new spine.ClippingAttachment("concave");
    concave.vertices = [0, 0, 0, 10, 4, 10, 4, 4, 10, 4, 10, 0];
    concave.worldVerticesLength = concave.vertices.length;
    concave.endSlot = end.data;
    mask.setAttachment(concave);

    // 内层嵌套遮罩（按 Spine runtime 语义会被忽略）
    const innerClip = new spine.ClippingAttachment("inner");
    innerClip.vertices = [0, 0, 0, 2, 2, 2, 2, 0];
    innerClip.worldVerticesLength = innerClip.vertices.length;
    background.setAttachment(innerClip);

    const endReg = region(-5, 15);
    endReg.region = fakeRegion;
    end.setAttachment(endReg);

    const fgReg = region(20, 25);
    fgReg.region = fakeRegion;
    foreground.setAttachment(fgReg);

    const ab = new AnimationBounds();
    ab.addPose(sk);

    // 直接对照 SkeletonRenderer.draw 实际提交的裁剪顶点
    const renderer = new spine.webgl.SkeletonRenderer(
      null as unknown as spine.webgl.ManagedWebGLRenderingContext,
      true,
    );
    renderer.premultipliedAlpha = true;
    const drawn = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const batcher = {
      setBlendMode() {},
      draw(
        _tex: unknown,
        verts: ArrayLike<number>,
        triangles: ArrayLike<number>,
      ) {
        for (let i = 0; i < triangles.length; i++) {
          const base = triangles[i] * 12;
          if (verts[base + 5] < 0.02) continue;
          drawn.x0 = Math.min(drawn.x0, verts[base]);
          drawn.x1 = Math.max(drawn.x1, verts[base]);
          drawn.y0 = Math.min(drawn.y0, verts[base + 1]);
          drawn.y1 = Math.max(drawn.y1, verts[base + 1]);
        }
      },
    } as unknown as spine.webgl.PolygonBatcher;
    renderer.draw(batcher, sk);

    expect(ab.value.x0).toBeCloseTo(drawn.x0, 3);
    expect(ab.value.y0).toBeCloseTo(drawn.y0, 3);
    expect(ab.value.x1).toBeCloseTo(drawn.x1, 3);
    expect(ab.value.y1).toBeCloseTo(drawn.y1, 3);
  });

  it("采样显式覆盖末帧，异常时恢复 scaleX，空动作不污染连播包围盒", () => {
    const { sk, background } = scene();
    sk.scaleX = -1;
    // 91 帧在 samples=90 时 step=2，循环只走到 90，末帧 91 仍必须被采到
    const anim91 = new spine.Animation("Skill_91", [], 91 / 30);
    const sampled: number[] = [];
    const clipped = sampleAnimationBounds(
      sk,
      anim91,
      (_a, t) => {
        sampled.push(t);
        background.setAttachment(
          Math.abs(t - anim91.duration) < 1e-6
            ? region(3, 8)
            : region(7000, 7100),
        );
      },
      90,
    );
    expect(sampled.at(-1)).toBeCloseTo(anim91.duration);
    expect(sk.scaleX).toBe(-1);
    expect(clipped).toEqual({
      x0: expect.closeTo(3),
      y0: expect.closeTo(2),
      x1: expect.closeTo(8),
      y1: expect.closeTo(6),
    });

    // 全程被遮罩裁空返回 null；连播合并时忽略 null，仅全部为空时才回退到 FALLBACK_BOUNDS
    const empty = sampleAnimationBounds(
      sk,
      null,
      () => background.setAttachment(region(7000, 7100)),
      90,
    );
    expect(empty).toBeNull();
    expect(
      mergeBounds([empty, { x0: 3000, y0: 0, x1: 3100, y1: 100 }]),
    ).toEqual({ x0: 3000, y0: 0, x1: 3100, y1: 100 });
    expect(mergeBounds([empty])).toEqual(FALLBACK_BOUNDS);
    expect(isValidBounds({ x0: 0, x1: 10, y0: Number.NaN, y1: 5 })).toBe(false);

    // 采样过程抛出异常时，scaleX 仍然恢复
    expect(() =>
      sampleAnimationBounds(
        sk,
        null,
        () => {
          throw new Error("broken pose");
        },
        90,
      ),
    ).toThrow("broken pose");
    expect(sk.scaleX).toBe(-1);
  });
});

describe("summarize", () => {
  it("按时间排事件，帧数与判定帧按 30 帧 / 秒取整", () => {
    const a = summarize("Skill_3", 2.5, [
      { name: "OnAttack", time: 1.2 },
      { name: "OnStart", time: 0 },
      { name: "OnAttack", time: 0.4 },
    ]);
    expect(a.frames).toBe(75);
    expect(names(a.events)).toEqual(["OnStart", "OnAttack", "OnAttack"]);
    expect(a.hits).toEqual([12, 36]);
  });
});

describe("Transport 帧数与时间", () => {
  it.each([
    [6, [[0.13, "004 / 180 F · 0.13 / 6.00 s", ["00"]]]],
    [
      12,
      [
        [0.13, "004 / 360 F · 00.13 / 12.00 s", ["00", "0"]],
        [9.97, "299 / 360 F · 09.97 / 12.00 s", ["0"]],
        [10, "300 / 360 F · 10.00 / 12.00 s", []],
      ],
    ],
    [9.996, [[0.13, "004 / 300 F · 00.13 / 10.00 s", ["00", "0"]]]],
    [0, [[0, "0 / 0 F · 0.00 / 0.00 s", []]]],
  ] as const)("%s 秒动作按总值的显示位数补零", (duration, samples) => {
    const host = document.createElement("div");
    onTestFinished(() => render(null, host));
    const summary = anim("Idle", duration);
    for (const [t, text, padding] of samples) {
      render(
        h(Transport, {
          anim: summary,
          t,
          playing: false,
          canWebm: false,
          transparent: false,
          loop: false,
          chain: false,
          speed: 1,
        }),
        host,
      );
      const readout = host.querySelector(".sv__frame")!;
      expect(readout.textContent).toBe(text);
      const pads = Array.from(readout.querySelectorAll(".sv__pad"));
      expect(pads.map((pad) => pad.textContent)).toEqual(padding);
      for (const pad of pads)
        expect(pad.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("导出按钮提示响应非触屏悬停、键盘聚焦与 Esc，忽略触屏指针", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    onTestFinished(() => {
      render(null, host);
      host.remove();
    });
    render(
      h(Transport, {
        anim: anim("Idle", 1),
        t: 0,
        playing: false,
        canWebm: true,
        transparent: false,
        loop: false,
        chain: false,
        speed: 1,
      }),
      host,
    );
    await nextTick();

    const buttons = Array.from(
      host.querySelectorAll<HTMLButtonElement>(".sv__export button"),
    );
    expect(buttons.map((b) => b.textContent?.trim())).toEqual([
      "PNG",
      "WebM",
      "GIF",
      "GIF 2x",
    ]);

    const [pngBtn, , , gif2xBtn] = buttons;
    const pointerEvent = (
      type: string,
      pointerType: string,
      relatedTarget: EventTarget | null = null,
    ) => {
      const ev = new Event(type, { bubbles: true }) as PointerEvent;
      Object.defineProperty(ev, "pointerType", { value: pointerType });
      Object.defineProperty(ev, "relatedTarget", { value: relatedTarget });
      return ev;
    };

    // 触屏指针不弹提示
    gif2xBtn.dispatchEvent(pointerEvent("pointerover", "touch"));
    await nextTick();
    expect(host.querySelector(".sv__export-tip")).toBeNull();

    // 鼠标悬停显示提示并关联 aria-describedby，测量完成后可见
    gif2xBtn.dispatchEvent(pointerEvent("pointerover", "mouse"));
    await nextTick();
    await nextTick();
    const tip = host.querySelector<HTMLElement>(".sv__export-tip");
    expect(tip?.style.visibility).toBe("visible");
    expect(tip?.textContent?.trim()).toContain("导出文件大小约为 GIF 的 3 倍");
    expect(gif2xBtn.getAttribute("aria-describedby")).toBe(tip?.id);

    // 鼠标移出隐藏
    gif2xBtn.dispatchEvent(pointerEvent("pointerout", "mouse", null));
    await nextTick();
    expect(host.querySelector(".sv__export-tip")).toBeNull();
    expect(gif2xBtn.getAttribute("aria-describedby")).toBeNull();

    // 键盘 :focus-visible 触发显示，Escape 收起后移出鼠标或按钮内移动不再重新弹出
    const origMatches = pngBtn.matches.bind(pngBtn);
    vi.spyOn(pngBtn, "matches").mockImplementation((sel) =>
      sel === ":focus-visible" ? true : origMatches(sel),
    );
    pngBtn.focus();
    pngBtn.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    await nextTick();
    await nextTick();
    const focusTip = host.querySelector<HTMLElement>(".sv__export-tip");
    expect(focusTip?.style.visibility).toBe("visible");
    expect(focusTip?.textContent?.trim()).toContain("尺寸：");

    gif2xBtn.dispatchEvent(pointerEvent("pointerover", "mouse", null));
    await nextTick();
    await nextTick();
    expect(
      host.querySelector(".sv__export-tip")?.textContent?.trim(),
    ).toContain("导出文件大小约为 GIF 的 3 倍");

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await nextTick();
    expect(host.querySelector(".sv__export-tip")).toBeNull();

    // Escape 后按钮内部移动或移出按钮组不再复活提示
    gif2xBtn.dispatchEvent(pointerEvent("pointerover", "mouse", gif2xBtn));
    gif2xBtn.dispatchEvent(pointerEvent("pointerout", "mouse", null));
    await nextTick();
    expect(host.querySelector(".sv__export-tip")).toBeNull();
  });
});

describe("sortSkins / sortModels", () => {
  it("「默认」提到最前，其余照 meta.json 的次序", () => {
    expect(sortSkins(["岁红霞", "默认", "初晴"])).toEqual([
      "默认",
      "岁红霞",
      "初晴",
    ]);
  });

  it("模型按 正面 / 背面 / 基建 排，不认识的放最后", () => {
    expect(sortModels(["基建", "某某", "背面", "正面"])).toEqual([
      "正面",
      "背面",
      "基建",
      "某某",
    ]);
    expect(sortModels(["基建", "战斗"])).toEqual(["战斗", "基建"]);
  });
});

describe("defaultAnim", () => {
  it("战斗播 Idle，基建播 Relax，都没有就第一个", () => {
    expect(defaultAnim([anim("Attack"), anim("Idle")])?.name).toBe("Idle");
    expect(defaultAnim([anim("Move"), anim("Relax")])?.name).toBe("Relax");
    expect(defaultAnim([anim("Attack"), anim("Die")])?.name).toBe("Attack");
    expect(defaultAnim([])).toBeUndefined();
  });
});

describe("chainOf", () => {
  it("摘出段名当次序，剩下的当招式名", () => {
    expect(chainOf("Skill_2_Begin")).toEqual(["Skill_2", 0]);
    expect(chainOf("Skill_2_Loop")).toEqual(["Skill_2", 2]);
    expect(chainOf("Skill_2_End")).toEqual(["Skill_2", 6]);
    expect(chainOf("Attack_Down_Begin")).toEqual(["Attack_Down", 0]);
    expect(chainOf("Skill_2")).toEqual(["Skill_2", 1]);
    // 第一段是名字本身，不当段名
    expect(chainOf("Start")).toEqual(["Start", 1]);
    expect(chainOf("Idle")).toEqual(["Idle", 1]);
  });
});

describe("groupAnims", () => {
  it("不超过 8 个只排序不分组：按 入场 / 待机 / 攻击 / 技能 / 其它", () => {
    const groups = groupAnims(
      ["Die", "Skill", "Idle", "Attack", "Start", "Default"].map((n) =>
        anim(n, n === "Default" ? 0 : 1),
      ),
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].title).toBe("");
    // Default 是 0 帧的定格姿态，排到待机组最后
    expect(names(groups[0].items)).toEqual([
      "Start",
      "Idle",
      "Default",
      "Attack",
      "Skill",
      "Die",
    ]);
  });

  it("超过 8 个分组，一招的几段按出招顺序而不是字母序", () => {
    const groups = groupAnims(
      [
        "Attack",
        "Attack_Down_Begin",
        "Attack_Down_End",
        "Attack_Down_Loop",
        "Die",
        "Idle",
        "Skill_2_Begin",
        "Skill_2_End",
        "Skill_2_Loop",
        "Skill_10",
        "Start",
      ].map((n) => anim(n)),
    );
    expect(groups.map((g) => g.title)).toEqual([
      "入场",
      "待机",
      "攻击",
      "技能",
      "其它",
    ]);
    expect(names(groups[2].items)).toEqual([
      "Attack",
      "Attack_Down_Begin",
      "Attack_Down_Loop",
      "Attack_Down_End",
    ]);
    // 数字按数值比：Skill_2 在 Skill_10 前
    expect(names(groups[3].items)).toEqual([
      "Skill_2_Begin",
      "Skill_2_Loop",
      "Skill_2_End",
      "Skill_10",
    ]);
  });
});

describe("nextInChain", () => {
  const list = [
    "Idle",
    "Skill_2_End",
    "Skill_2_Begin",
    "Skill_2_Loop",
    "Default",
  ].map((n) => anim(n, n === "Default" ? 0 : 1));
  const find = (n: string) => list.find((a) => a.name === n)!;

  it("播完一段接同一招的下一段", () => {
    expect(nextInChain(list, find("Skill_2_Begin"), false)?.name).toBe(
      "Skill_2_Loop",
    );
    expect(nextInChain(list, find("Skill_2_Loop"), false)?.name).toBe(
      "Skill_2_End",
    );
  });

  it("最后一段播完：循环回到第一段，否则停住", () => {
    expect(nextInChain(list, find("Skill_2_End"), true)?.name).toBe(
      "Skill_2_Begin",
    );
    expect(nextInChain(list, find("Skill_2_End"), false)).toBeNull();
  });

  it("只有一段的动作不受影响", () => {
    expect(nextInChain(list, find("Idle"), true)).toBeNull();
    expect(nextInChain(list, find("Default"), true)).toBeNull();
  });

  it("取景按同一招的几段并起来，从哪一段点进来都一样", () => {
    const chain = ["Skill_2_Begin", "Skill_2_Loop", "Skill_2_End"];
    expect(names(chainMembers(list, find("Skill_2_End")))).toEqual(chain);
    expect(names(chainMembers(list, find("Skill_2_Begin")))).toEqual(chain);
    expect(names(chainMembers(list, find("Idle")))).toEqual(["Idle"]);
  });
});

describe("取色：HSV ↔ #rrggbb", () => {
  it("认 #rgb / #rrggbb（# 可省），统一成小写 6 位", () => {
    expect(normalizeHex("#18D1FF")).toBe("#18d1ff");
    expect(normalizeHex("18d1ff")).toBe("#18d1ff");
    expect(normalizeHex(" #fc0 ")).toBe("#ffcc00");
    expect(normalizeHex("#18d1f")).toBeNull();
    expect(normalizeHex("#ggg")).toBeNull();
  });

  it("来回换算不丢颜色", () => {
    for (const hex of [
      "#18d1ff",
      "#0098dc",
      "#ffd800",
      "#313131",
      "#000000",
      "#ffffff",
      "#ff00ff",
    ])
      expect(hsvToHex(hexToHsv(hex))).toBe(hex);
    expect(hsvToHex({ h: 0, s: 1, v: 1 })).toBe("#ff0000");
    expect(hsvToHex({ h: 120, s: 1, v: 1 })).toBe("#00ff00");
    expect(hsvToHex({ h: 360, s: 1, v: 1 })).toBe("#ff0000");
  });

  it("灰 / 黑没有色相，沿用传进来的色相", () => {
    expect(hexToHsv("#808080", 200)).toEqual({ h: 200, s: 0, v: 128 / 255 });
    expect(hexToHsv("#000000", 42).h).toBe(42);
    expect(hexToHsv("#18d1ff", 42).h).toBeCloseTo(191.95, 1);
  });
});

describe("planGif：GIF 的帧与帧时长（厘秒）", () => {
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

  it("30 帧 / 秒排成 3 4 3 3 4 3…，循环时不画最后一帧，总时长不漂", () => {
    const p = planGif(30, 1, true);
    expect(p.frames).toEqual([...Array(30).keys()]);
    expect(p.delays.slice(0, 6)).toEqual([3, 4, 3, 3, 4, 3]);
    expect(sum(p.delays)).toBe(100);
  });

  it("播一遍画到最后一帧，末帧停 1 秒", () => {
    const p = planGif(53, 1, false);
    expect(p.frames).toHaveLength(54);
    expect(p.frames.at(-1)).toBe(53);
    expect(sum(p.delays.slice(0, -1))).toBe(177);
    expect(p.delays.at(-1)).toBe(100);
  });

  it("慢放拉长每帧；快到一帧不足 2 厘秒就隔帧取，不足 2 厘秒的尾巴并进前一帧", () => {
    expect(planGif(30, 0.1, true).delays.slice(0, 3)).toEqual([33, 34, 33]);
    expect(planGif(30, 1.5, true).frames).toHaveLength(30);

    const fast = planGif(53, 2, true);
    expect(fast.frames).toEqual(Array.from({ length: 26 }, (_, i) => i * 2));
    expect(fast.delays.at(-1)).toBe(5);
    expect(sum(fast.delays)).toBe(88);
    expect(Math.min(...fast.delays)).toBeGreaterThanOrEqual(2);
  });
});

/** 按块走一遍 GIF：帧数、各帧时长（厘秒）与透明标记、循环次数（没有 NETSCAPE 扩展 = 播一遍）、带局部色表的帧数 */
function parseGif(b: Uint8Array) {
  const out = {
    header: String.fromCharCode(...b.subarray(0, 6)),
    frames: 0,
    delays: [] as number[],
    transparent: [] as boolean[],
    loops: null as number | null,
    local: 0,
  };
  let p = 13;
  if (b[10] & 0x80) p += 3 << ((b[10] & 7) + 1);
  const skipBlocks = () => {
    while (b[p]) p += b[p] + 1;
    p++;
  };
  while (b[p] !== 0x3b) {
    if (b[p] === 0x21) {
      if (b[p + 1] === 0xf9) {
        out.transparent.push(Boolean(b[p + 3] & 1));
        out.delays.push(b[p + 4] | (b[p + 5] << 8));
      } else if (
        String.fromCharCode(...b.subarray(p + 3, p + 14)) === "NETSCAPE2.0"
      ) {
        out.loops = b[p + 16] | (b[p + 17] << 8);
      }
      p += 2;
      skipBlocks();
    } else if (b[p] === 0x2c) {
      out.frames++;
      const packed = b[p + 9];
      p += 10;
      if (packed & 0x80) {
        out.local++;
        p += 3 << ((packed & 7) + 1);
      }
      p++;
      skipBlocks();
    } else {
      throw new Error(`第 ${p} 字节不是块开头：${b[p]}`);
    }
  }
  return out;
}

describe("encodeGif", () => {
  // 4 × 4：左半边随帧变色，右半边是底（透明底时 alpha 由参数给）
  const size = 4;
  const frame = (f: number, alpha: number) => {
    const px = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < size * size; i++)
      px.set(
        i % size < 2 ? [200, f * 20, 40, 255] : [10, 10, 10, alpha],
        i * 4,
      );
    return px;
  };
  const parse = async (blob: Blob) =>
    parseGif(new Uint8Array(await blob.arrayBuffer()));

  it("帧时长、一直循环写进文件，各帧共用全局色表", async () => {
    const plan = planGif(6, 1, true);
    const gif = await parse(
      await encodeGif({
        size,
        plan,
        loop: true,
        transparent: false,
        grab: (f) => frame(f, 255),
      }),
    );
    expect(gif.header).toBe("GIF89a");
    expect(gif.frames).toBe(6);
    expect(gif.delays).toEqual(plan.delays);
    expect(gif.loops).toBe(0);
    expect(gif.local).toBe(0);
    expect(gif.transparent).not.toContain(true);
  });

  it("播一遍不写循环；透明底每帧都带透明色", async () => {
    const gif = await parse(
      await encodeGif({
        size,
        plan: planGif(3, 1, false),
        loop: false,
        transparent: true,
        grab: (f) => frame(f, 60),
      }),
    );
    expect(gif.frames).toBe(4);
    expect(gif.loops).toBeNull();
    expect(gif.transparent).toEqual([true, true, true, true]);
  });
});

describe("parseZoomPercent", () => {
  it("解析正十进制百分比、全角字符、小数逗号与千分位逗号", () => {
    expect(parseZoomPercent("100")).toBe(100);
    expect(parseZoomPercent(" 150.5 % ")).toBe(150.5);
    expect(parseZoomPercent("１２５％")).toBe(125);
    expect(parseZoomPercent("150,5")).toBe(150.5);
    expect(parseZoomPercent("0,125")).toBe(0.125);
    expect(parseZoomPercent("1,000")).toBe(1000);
    expect(parseZoomPercent("1,200.5%")).toBe(1200.5);
  });

  it("拒绝零、负数、非十进制字面量与畸形逗号输入", () => {
    for (const bad of [
      null,
      undefined,
      "",
      "   ",
      "%",
      "0",
      "0.0",
      "-50",
      "0x64",
      "0b101000",
      "0o77",
      "1e2",
      "Infinity",
      "NaN",
      "1,2,3",
      "1.2.3",
      "abc",
    ]) {
      expect(parseZoomPercent(bad)).toBeNull();
    }
  });
});

describe("readSpineMeta", () => {
  it("读取 HTML 转义后的 JSON 并重写 spine38 前缀，缺失或空 skin 返回 null", () => {
    const el = document.createElement("span");
    el.innerHTML =
      "{&quot;prefix&quot;:&quot;https://static.prts.wiki/spine/a&amp;b/&quot;,&quot;name&quot;:&quot;test&quot;,&quot;skin&quot;:{&quot;默认&quot;:{&quot;正面&quot;:{&quot;file&quot;:&quot;char_002&quot;}}}}";
    expect(readSpineMeta(el)).toEqual({
      prefix: "https://static.prts.wiki/spine38/a&b/",
      name: "test",
      skin: { 默认: { 正面: { file: "char_002" } } },
    });

    const emptySkin = document.createElement("span");
    emptySkin.textContent = JSON.stringify({
      prefix: "https://static.prts.wiki/spine/x/",
      name: "test",
      skin: {},
    });
    expect(readSpineMeta(emptySkin)).toBeNull();

    expect(readSpineMeta(null)).toBeNull();
    const empty = document.createElement("span");
    expect(readSpineMeta(empty)).toBeNull();

    const broken = document.createElement("span");
    broken.textContent = "{not-json";
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(readSpineMeta(broken)).toBeNull();
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });
});
