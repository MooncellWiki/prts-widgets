import { describe, expect, it } from "vitest";

import { buildNavigation, readScenes } from "@/apps/ISEvent/data";

function event(html: string) {
  const el = document.createElement("div");
  el.innerHTML = html;
  return readScenes(el);
}

describe("readScenes", () => {
  it("读出场景正文、层数和选项", () => {
    const [scene] = event(
      `<div data-name="密室" data-efloor="1,2" data-image="img"><p>正文</p>
         <div class="choose" data-title="离开" data-dest="3" data-iconid="i1"><span class="desc1">描述</span></div>
         <div class="choose" data-title="停留"></div>
       </div>`,
    );
    expect(scene).toMatchObject({
      name: "密室",
      efloor: ["1", "2"],
      image: "img",
      text: "正文",
    });
    expect(
      scene.options.map(({ title, dest, iconId, desc1, index }) => [
        title,
        dest,
        iconId,
        desc1,
        index,
      ]),
    ).toEqual([
      ["离开", 3, "i1", "描述", 0],
      ["停留", 0, undefined, undefined, 1],
    ]);
  });
});

describe("buildNavigation", () => {
  it("遇到带 etype 的事件开始新分类，层数去重排序，空事件不抛错", () => {
    const events = [
      event(""),
      event('<i data-etype="不期而遇" data-efloor="2,1" data-name="甲"></i>'),
      event('<i data-efloor="2" data-ename="乙（改）" data-name="乙"></i>'),
      event('<i data-etype="安全的角落"></i>'),
    ];
    expect(buildNavigation(events)).toEqual({
      tabList: ["不期而遇", "安全的角落"],
      eventNameList: [["甲", "乙（改）"], ["？？？"]],
      floorList: ["ALL", "1", "2"],
    });
  });
});
