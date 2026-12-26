import { createApp, nextTick, type App } from "vue";

import { useQueryCache } from "@pinia/colada";
import { createPinia, disposePinia, type Pinia } from "pinia";
import { pinyin } from "pinyin-pro";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStores } from "@/utils/pinia";
import {
  buildCVListData,
  byName,
  fetchCVListData,
  filterTabCvs,
  foldText,
  groupCvs,
  hashOfCv,
  ModuleLoadError,
  normalizeSearchQuery,
  resolveHash,
  splitHighlight,
} from "@/widgets/CVList/data";
import CVList from "@/widgets/CVList/index.vue";
import type {
  CharaCargoRow,
  CharWordTable,
  CvListData,
  SkinTable,
} from "@/widgets/CVList/types";

import { installQuery, settleQueries } from "./helpers/queries";

function makeBaseTables() {
  const words: CharWordTable = {
    displayGroupTypeList: ["CN_MANDARIN", "JP", "EN", "KR", "CUSTOM"],
    voiceLangGroupTypeDict: {
      CN_MANDARIN: { name: "中文-普通话", members: ["CN_MANDARIN"] },
      JP: { name: "日文", members: ["JP"] },
      EN: { name: "英文", members: ["EN"] },
      KR: { name: "韩文", members: ["KR"] },
      CUSTOM: {
        name: "个性化",
        members: ["CN_TOPOLECT", "ITA", "GER", "RUS", "FRE", "SPA"],
      },
      LINKAGE: { name: "联动", members: ["LINKAGE"] },
    },
    voiceLangTypeDict: {
      CN_MANDARIN: { name: "中文-普通话", groupType: "CN_MANDARIN" },
      CN_TOPOLECT: { name: "中文-方言", groupType: "CUSTOM" },
      JP: { name: "日文", groupType: "JP" },
      EN: { name: "英文", groupType: "EN" },
      KR: { name: "韩文", groupType: "KR" },
      LINKAGE: { name: "联动", groupType: "LINKAGE" },
      ITA: { name: "意大利语", groupType: "CUSTOM" },
      GER: { name: "德文", groupType: "CUSTOM" },
      RUS: { name: "俄文", groupType: "CUSTOM" },
      FRE: { name: "法语", groupType: "CUSTOM" },
      SPA: { name: "西班牙语", groupType: "CUSTOM" },
    },
    voiceLangDict: {
      char_002_amiya: {
        charId: "char_002_amiya",
        dict: {
          CN_MANDARIN: { voiceLangType: "CN_MANDARIN", cvName: ["陶典"] },
          JP: { voiceLangType: "JP", cvName: ["黑泽朋世"] },
          EN: { voiceLangType: "EN", cvName: ["Emma\u00A0Ballantine"] },
          KR: { voiceLangType: "KR", cvName: ["\uF9E1明嬉"] },
        },
      },
      char_1001_amiya2: {
        charId: "char_1001_amiya2",
        dict: {
          CN_MANDARIN: { voiceLangType: "CN_MANDARIN", cvName: ["陶典"] },
          JP: { voiceLangType: "JP", cvName: ["黑泽朋世"] },
          KR: { voiceLangType: "KR", cvName: ["李明嬉"] },
        },
      },
      "char_1001_amiya2_sale#16": {
        charId: "char_1001_amiya2_sale#16",
        dict: {
          JP: { voiceLangType: "JP", cvName: ["黑泽朋世"] },
        },
      },
      char_1037_amiya3: {
        charId: "char_1037_amiya3",
        dict: {
          JP: { voiceLangType: "JP", cvName: ["黑泽朋世"] },
        },
      },
      char_113_cqbw: {
        charId: "char_113_cqbw",
        dict: {
          JP: { voiceLangType: "JP", cvName: ["竹达彩奈"] },
        },
      },
      "char_113_cqbw_epoque#7": {
        charId: "char_113_cqbw_epoque#7",
        dict: {
          JP: { voiceLangType: "JP", cvName: ["竹达彩奈"] },
        },
      },
      char_311_mudrok: {
        charId: "char_311_mudrok",
        dict: {
          JP: { voiceLangType: "JP", cvName: ["内田真礼"] },
        },
      },
      "char_311_mudrok#1": {
        charId: "char_311_mudrok#1",
        dict: {
          JP: { voiceLangType: "JP", cvName: ["内田真礼"] },
        },
      },
      char_4025_aprot2: {
        charId: "char_4025_aprot2",
        dict: {
          CN_MANDARIN: { voiceLangType: "CN_MANDARIN", cvName: ["曾彤"] },
          JP: { voiceLangType: "JP", cvName: ["折笠富美子"] },
          KR: { voiceLangType: "KR", cvName: ["曾秀妍"] },
          LINKAGE: { voiceLangType: "LINKAGE", cvName: ["折笠爱"] },
        },
      },
      char_512_aprot: {
        charId: "char_512_aprot",
        dict: {
          JP: { voiceLangType: "JP", cvName: ["折笠富美子"] },
        },
      },
      char_293_thorns: {
        charId: "char_293_thorns",
        dict: {
          EN: {
            voiceLangType: "EN",
            cvName: ["Stephen Spencer & Georgia Cudby"],
          },
          SPA: { voiceLangType: "SPA", cvName: ["Javier Bañas"] },
          CN_TOPOLECT: { voiceLangType: "CN_TOPOLECT", cvName: ["包少爷"] },
        },
      },
      char_294_phantom: {
        charId: "char_294_phantom",
        dict: {
          JP: { voiceLangType: "JP", cvName: ["石田彰"] },
          LINKAGE: { voiceLangType: "LINKAGE", cvName: ["石田彰"] },
        },
      },
      char_4198_christ: {
        charId: "char_4198_christ",
        dict: {
          CN_MANDARIN: { voiceLangType: "CN_MANDARIN", cvName: ["-"] },
          JP: { voiceLangType: "JP", cvName: ["-"] },
        },
      },
      ac_s_closur: {
        charId: "ac_s_closur",
        dict: {
          JP: { voiceLangType: "JP", cvName: ["瑞泽溪"] },
        },
      },
    },
  };

  const skins: SkinTable = {
    charSkins: {
      "char_311_mudrok#2": {
        skinId: "char_311_mudrok#2",
        charId: "char_311_mudrok",
        avatarId: "char_311_mudrok_2",
        voiceId: "char_311_mudrok#1",
        displaySkin: { skinName: null },
      },
      "char_311_mudrok@summer#6": {
        skinId: "char_311_mudrok@summer#6",
        charId: "char_311_mudrok",
        avatarId: "char_311_mudrok_summer#6",
        voiceId: "char_311_mudrok#1",
        displaySkin: { skinName: "黑曜石" },
      },
      "char_113_cqbw@epoque#7": {
        skinId: "char_113_cqbw@epoque#7",
        charId: "char_113_cqbw",
        avatarId: "char_113_cqbw_epoque#7",
        voiceId: "char_113_cqbw_epoque#7",
        displaySkin: { skinName: "恍惚" },
      },
      "char_1001_amiya2@sale#16": {
        skinId: "char_1001_amiya2@sale#16",
        charId: "char_002_amiya",
        tmplId: "char_1001_amiya2",
        avatarId: "char_1001_amiya2_sale#16",
        voiceId: "char_1001_amiya2_sale#16",
        displaySkin: { skinName: "于万千宇宙之中" },
      },
      "char_1001_amiya2#2": {
        skinId: "char_1001_amiya2#2",
        charId: "char_002_amiya",
        tmplId: "char_1001_amiya2",
        avatarId: "char_1001_amiya2_2",
        voiceId: null,
        displaySkin: { skinName: null },
      },
      "char_1037_amiya3#2": {
        skinId: "char_1037_amiya3#2",
        charId: "char_002_amiya",
        tmplId: "char_1037_amiya3",
        avatarId: "char_1037_amiya3_2",
        voiceId: null,
        displaySkin: { skinName: null },
      },
      // 模拟旧数据里 skin.voiceId 指向另一干员 charId 的情况（暮落 vs 暮落(集成战略)）
      "char_512_aprot#1": {
        skinId: "char_512_aprot#1",
        charId: "char_512_aprot",
        avatarId: "char_512_aprot",
        voiceId: "char_4025_aprot2",
        displaySkin: { skinName: null },
      },
    },
    buildinPatchMap: {
      char_002_amiya: {
        char_1001_amiya2: "char_1001_amiya2#2",
        char_1037_amiya3: "char_1037_amiya3#2",
      },
    },
  };

  const rows: CharaCargoRow[] = [
    { charId: "char_002_amiya", pageName: "阿米娅", rarity: "4" },
    { charId: "char_1001_amiya2", pageName: "阿米娅(近卫)", rarity: "4" },
    { charId: "char_1037_amiya3", pageName: "阿米娅(医疗)", rarity: "4" },
    { charId: "char_113_cqbw", pageName: "W", rarity: "5" },
    { charId: "char_311_mudrok", pageName: "泥岩", rarity: "5" },
    { charId: "char_4025_aprot2", pageName: "暮落", rarity: "4" },
    { charId: "char_512_aprot", pageName: "暮落(集成战略)", rarity: "4" },
    { charId: "char_293_thorns", pageName: "棘刺", rarity: "5" },
    { charId: "char_294_phantom", pageName: "傀影", rarity: "5" },
    { charId: "char_4198_christ", pageName: "Miss.Christine", rarity: "4" },
  ];

  return { words, skins, rows };
}

function buildSampleData(): CvListData {
  const { words, skins, rows } = makeBaseTables();
  return buildCVListData(words, skins, rows, pinyin);
}

describe("配音一览数据整理与排序分组", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("按设计稿规则整理干员、时装、双人拆条、NFC 归一、未注明与缺失页面", () => {
    const data = buildSampleData();
    expect(data.tabs.map((t) => [t.key, t.name, t.multi])).toEqual([
      ["CN_MANDARIN", "普通话", false],
      ["JP", "日文", false],
      ["EN", "英文", false],
      ["KR", "韩文", false],
      ["CUSTOM", "其他语言", true],
      ["LINKAGE", "联动", false],
    ]);

    const jp = data.tabs.find((t) => t.key === "JP")!;
    // 取不到干员页的 ac_s_closur（瑞泽溪）不列出
    expect(jp.cvs.find((cv) => cv.name === "瑞泽溪")).toBeUndefined();

    // 泥岩精英二取第一套时装头像与「精英二」，不取后出的「黑曜石」；同一干员两套语音只算 1 名干员
    const uchida = jp.cvs.find((cv) => cv.name === "内田真礼")!;
    expect(uchida.count).toBe(1);
    expect(uchida.list).toHaveLength(2);
    expect(uchida.list[0]).toMatchObject({
      name: "泥岩",
      rarity: 6,
      avatar: "char_311_mudrok",
    });
    expect(uchida.list[0].skin).toBeUndefined();
    expect(uchida.list[1]).toMatchObject({
      name: "泥岩",
      rarity: 6,
      avatar: "char_311_mudrok_2",
      skin: "精英二",
    });

    // W 与 W 时装「恍惚」挨在一起，本体在前、时装在后
    const taketatsu = jp.cvs.find((cv) => cv.name === "竹达彩奈")!;
    expect(taketatsu.count).toBe(1);
    expect(taketatsu.list.map((op) => [op.name, op.skin])).toEqual([
      ["W", undefined],
      ["W", "时装「恍惚」"],
    ]);

    // 阿米娅三种形态按编号依次为术师、近卫、医疗；近卫时装按 tmplId 链到阿米娅(近卫)并紧随近卫本体之后
    const kurosawa = jp.cvs.find((cv) => cv.name === "黑泽朋世")!;
    expect(kurosawa.count).toBe(3);
    expect(kurosawa.list.map((op) => [op.name, op.avatar, op.skin])).toEqual([
      ["阿米娅", "char_002_amiya", undefined],
      ["阿米娅(近卫)", "char_1001_amiya2_2", undefined],
      ["阿米娅(近卫)", "char_1001_amiya2_sale#16", "时装「于万千宇宙之中」"],
      ["阿米娅(医疗)", "char_1037_amiya3_2", undefined],
    ]);

    // 语音编号本身是干员的（char_4025_aprot2），直接用「暮落」而非「暮落(集成战略)」
    const orikasa = jp.cvs.find((cv) => cv.name === "折笠富美子")!;
    expect(orikasa.list.map((op) => [op.id, op.name, op.skin])).toEqual([
      ["char_512_aprot", "暮落(集成战略)", undefined],
      ["char_4025_aprot2", "暮落", undefined],
    ]);

    // EN 双人拆条 + 不间断空格归一
    const en = data.tabs.find((t) => t.key === "EN")!;
    expect(en.cvs.map((cv) => cv.name).sort()).toEqual([
      "Emma Ballantine",
      "Georgia Cudby",
      "Stephen Spencer",
    ]);

    // KR 兼容字形 U+F9E1 经 NFC 归并成一位「李明嬉」
    const kr = data.tabs.find((t) => t.key === "KR")!;
    const lee = kr.cvs.find((cv) => cv.name === "李明嬉")!;
    expect(lee.count).toBe(2);

    // 「-」映射为空串（未注明）
    const unknownJp = jp.cvs.find((cv) => cv.name === "")!;
    expect(unknownJp.hash).toBe("");
    expect(unknownJp.list.map((op) => op.name)).toEqual(["Miss.Christine"]);

    // 跨语言「另见」映射
    expect(data.speaks.get("石田彰")?.map((l) => l.key)).toEqual([
      "JP",
      "LINKAGE",
    ]);
  });

  it("中文与韩文开姓氏读音、日文与联动不开姓氏读音", () => {
    const data = buildSampleData();
    const cn = data.tabs.find((t) => t.key === "CN_MANDARIN")!;
    const kr = data.tabs.find((t) => t.key === "KR")!;
    const jp = data.tabs.find((t) => t.key === "JP")!;
    const linkage = data.tabs.find((t) => t.key === "LINKAGE")!;

    const zengCn = cn.cvs.find((cv) => cv.name === "曾彤")!;
    expect(zengCn.letter).toBe("Z");
    expect(zengCn.reading?.[0]).toMatch(/^zeng/);

    const zengKr = kr.cvs.find((cv) => cv.name === "曾秀妍")!;
    expect(zengKr.letter).toBe("Z");
    expect(zengKr.reading?.[0]).toMatch(/^zeng/);

    const orikasaJp = jp.cvs.find((cv) => cv.name === "折笠富美子")!;
    expect(orikasaJp.letter).toBe("Z");
    expect(orikasaJp.reading?.[0]).toMatch(/^zhe/);

    const orikasaLinkage = linkage.cvs.find((cv) => cv.name === "折笠爱")!;
    expect(orikasaLinkage.letter).toBe("Z");
    expect(orikasaLinkage.reading?.[0]).toMatch(/^zhe/);
  });

  it("39 位具名加未注明不分组，40 位具名及以上按首字母合并或按干员数分组；其他语言始终按语言分段", () => {
    const small = buildSampleData();
    const custom = small.tabs.find((t) => t.key === "CUSTOM")!;
    expect(
      groupCvs(custom, custom.cvs, "name").map((g) => [g.key, g.count]),
    ).toEqual([
      ["方言", 1],
      ["西班牙语", 1],
    ]);

    // 39 位具名 + 1 项未注明 → 按「未注明不计人数」不足 40 位，不分组
    const buildCnWithCount = (namedCount: number) => {
      const { words, skins, rows } = makeBaseTables();
      words.voiceLangDict = {};
      const pool = [
        ...Array.from({ length: 3 }, (_, i) => `安${i}`), // A
        ...Array.from({ length: 4 }, (_, i) => `白${i}`), // B
        ...Array.from({ length: 5 }, (_, i) => `陈${i}`), // C
        ...Array.from({ length: 15 }, (_, i) => `丁${i}`), // D
        ...Array.from({ length: 15 }, (_, i) => `赵${i}`), // Z
      ].slice(0, namedCount);
      [...pool, "-"].forEach((cv, i) => {
        const charId = `char_${1000 + i}_test`;
        rows.push({ charId, pageName: `干员${i}`, rarity: "4" });
        words.voiceLangDict[charId] = {
          charId,
          dict: {
            CN_MANDARIN: { voiceLangType: "CN_MANDARIN", cvName: [cv] },
          },
        };
      });
      return { words, skins, rows };
    };

    const g39 = buildCnWithCount(39);
    const data39 = buildCVListData(g39.words, g39.skins, g39.rows, pinyin);
    const cn39 = data39.tabs.find((t) => t.key === "CN_MANDARIN")!;
    expect(groupCvs(cn39, cn39.cvs, "name").map((g) => g.key)).toEqual([""]);

    // 42 位具名 + 1 项未注明，且安0配 2 名干员
    const g42 = buildCnWithCount(42);
    g42.rows.push({
      charId: "char_2000_extra",
      pageName: "额外干员",
      rarity: "5",
    });
    g42.words.voiceLangDict.char_2000_extra = {
      charId: "char_2000_extra",
      dict: {
        CN_MANDARIN: { voiceLangType: "CN_MANDARIN", cvName: ["安0"] },
      },
    };
    const data42 = buildCVListData(g42.words, g42.skins, g42.rows, pinyin);
    const cn42 = data42.tabs.find((t) => t.key === "CN_MANDARIN")!;

    expect(
      groupCvs(cn42, cn42.cvs, "name").map((g) => [
        g.key,
        g.count,
        Boolean(g.unknown),
      ]),
    ).toEqual([
      ["A–C", 12, false],
      ["D", 15, false],
      ["Z", 15, false],
      ["未注明", 0, true],
    ]);

    expect(
      groupCvs(cn42, cn42.cvs, "count").map((g) => [
        g.key,
        g.unit,
        g.count,
        Boolean(g.unknown),
      ]),
    ).toEqual([
      ["2", "名干员", 1, false],
      ["1", "名干员", 41, false],
      ["未注明", undefined, 0, true],
    ]);
  });

  it("搜索归一化统一处理 NFD 变音符、不间断空格、连续空白、补充平面字符且不误伤韩文", () => {
    expect(foldText("Javier Bañas")).toBe("javier banas");
    expect(normalizeSearchQuery("Ban\u0303as")).toBe("banas");
    expect(normalizeSearchQuery("Emma\u00A0\u00A0Ballantine")).toBe(
      "emma ballantine",
    );
    // 韩文音节不拆成初声，避免「한민」与「현명」误命中
    expect(foldText("한민")).not.toBe(foldText("현명"));

    expect(splitHighlight("Javier Bañas", "Ban\u0303as")).toEqual({
      before: "Javier ",
      hit: "Bañas",
      after: "",
    });
    expect(splitHighlight("Emma Ballantine", "Emma  Ballantine")).toEqual({
      before: "",
      hit: "Emma Ballantine",
      after: "",
    });
    expect(splitHighlight("A😀Bañas", "banas")).toEqual({
      before: "A😀",
      hit: "Bañas",
      after: "",
    });

    const data = buildSampleData();
    const custom = data.tabs.find((t) => t.key === "CUSTOM")!;
    expect(filterTabCvs(custom, "Ban\u0303as").map((cv) => cv.name)).toEqual([
      "Javier Bañas",
    ]);
    const en = data.tabs.find((t) => t.key === "EN")!;
    expect(
      filterTabCvs(en, "Emma\u00A0 Ballantine").map((cv) => cv.name),
    ).toEqual(["Emma Ballantine"]);
    const jp = data.tabs.find((t) => t.key === "JP")!;
    expect(filterTabCvs(jp, "阿米娅").map((cv) => cv.name)).toEqual([
      "黑泽朋世",
    ]);
  });

  it("解析新旧锚点、带下划线的新语言键，且未知语言前缀不会误跳他语同名配音", () => {
    const { words, skins, rows } = makeBaseTables();
    // 新增一条无元数据且 key 带下划线的语言，配音与英文同名
    words.voiceLangDict.char_293_thorns.dict.NEW_KEY = {
      voiceLangType: "NEW_KEY",
      cvName: ["Emma Ballantine"],
    };
    const { tabs } = buildCVListData(words, skins, rows, pinyin);

    expect(resolveHash(tabs, "#日文：黑泽朋世")).toMatchObject({
      tab: { key: "JP" },
      target: "#日文：黑泽朋世",
    });
    expect(resolveHash(tabs, "#英文：Emma_Ballantine")).toMatchObject({
      tab: { key: "EN" },
      target: "#英文：Emma_Ballantine",
    });
    expect(resolveHash(tabs, "#英文：Emma Ballantine")).toMatchObject({
      tab: { key: "EN" },
      target: "#英文：Emma_Ballantine",
    });
    expect(resolveHash(tabs, "#中文-方言：包少爷")).toMatchObject({
      tab: { key: "CUSTOM" },
      target: "#中文-方言：包少爷",
    });
    expect(resolveHash(tabs, "#NEW_KEY：Emma_Ballantine")).toMatchObject({
      tab: { key: "CUSTOM" },
      target: "#NEW_KEY：Emma_Ballantine",
    });
    expect(resolveHash(tabs, "#NEW_KEY")).toMatchObject({
      tab: { key: "CUSTOM" },
      target: "",
    });
    // 明确写了未知语言前缀时不能误跳到英文页的 Emma Ballantine
    expect(resolveHash(tabs, "#未知语言：Emma_Ballantine")).toBeNull();
    expect(resolveHash(tabs, "#英文：Stephen_Spencer_&_Georgia_Cudby")).toEqual(
      {
        tab: tabs.find((t) => t.key === "EN"),
        target: "#英文：Stephen_Spencer",
      },
    );
    expect(resolveHash(tabs, "#韩文：\uF9E1明嬉")).toMatchObject({
      tab: { key: "KR" },
      target: "#韩文：李明嬉",
    });
    expect(resolveHash(tabs, "#日文")).toMatchObject({
      tab: { key: "JP" },
      target: "",
    });
    expect(resolveHash(tabs, "#石田彰")).toMatchObject({
      tab: { key: "JP" },
      target: "#日文：石田彰",
    });
    expect(resolveHash(tabs, "#%E0%A4%A")).toBeNull();
    expect(resolveHash(tabs, "#不存在的章节")).toBeNull();
    expect(hashOfCv("英文", "Emma Ballantine")).toBe("#英文：Emma_Ballantine");
  });

  it("按姓名字母排序时拉丁字母排在同首字母汉字前，未注明始终在最后", () => {
    const { words, skins, rows } = makeBaseTables();
    words.voiceLangDict = {
      char_002_amiya: {
        charId: "char_002_amiya",
        dict: { JP: { voiceLangType: "JP", cvName: ["安野希世乃"] } },
      },
      char_113_cqbw: {
        charId: "char_113_cqbw",
        dict: { JP: { voiceLangType: "JP", cvName: ["Aimer"] } },
      },
      char_311_mudrok: {
        charId: "char_311_mudrok",
        dict: { JP: { voiceLangType: "JP", cvName: ["-"] } },
      },
    };
    const data = buildCVListData(words, skins, rows, pinyin);
    const jp = data.tabs.find((t) => t.key === "JP")!;
    expect([...jp.cvs].sort(byName).map((cv) => cv.name)).toEqual([
      "Aimer",
      "安野希世乃",
      "",
    ]);
  });

  it("忽略脏嵌套数据、非法稀有度（空串/空白/布尔）返回 0 而非一星", () => {
    const { words, skins } = makeBaseTables();
    const rows: CharaCargoRow[] = [
      { charId: "char_002_amiya", pageName: "阿米娅", rarity: "" },
      { charId: "char_113_cqbw", pageName: "W", rarity: "   " },
      {
        charId: "char_311_mudrok",
        pageName: "泥岩",
        rarity: true as unknown as string,
      },
      { charId: "char_294_phantom", pageName: "傀影", rarity: "0" },
    ];
    words.voiceLangDict = {
      char_002_amiya: {
        charId: "char_002_amiya",
        dict: {
          BAD: { voiceLangType: "", cvName: ["空语言"] },
          EMPTY_CV: { voiceLangType: "JP", cvName: [] },
          JP: { voiceLangType: "JP", cvName: ["黑泽朋世"] },
        },
      },
      char_113_cqbw: {
        charId: "char_113_cqbw",
        dict: { JP: { voiceLangType: "JP", cvName: ["竹达彩奈"] } },
      },
      char_311_mudrok: {
        charId: "char_311_mudrok",
        dict: { JP: { voiceLangType: "JP", cvName: ["内田真礼"] } },
      },
      char_294_phantom: {
        charId: "char_294_phantom",
        dict: { JP: { voiceLangType: "JP", cvName: ["石田彰"] } },
      },
    };
    const data = buildCVListData(words, skins, rows, pinyin);
    const jp = data.tabs.find((t) => t.key === "JP")!;
    const rarityOf = (name: string) =>
      jp.cvs.flatMap((c) => c.list).find((op) => op.name === name)?.rarity;

    expect(rarityOf("阿米娅")).toBe(0);
    expect(rarityOf("W")).toBe(0);
    expect(rarityOf("泥岩")).toBe(0);
    expect(rarityOf("傀影")).toBe(1);
    expect(data.tabs.map((t) => t.key)).toEqual(["JP"]);
  });

  it("Cargo 分页覆盖恰好 500 行、多页翻页、第二页失败与重复满页防死循环", async () => {
    const { words, skins } = makeBaseTables();
    const makePage = (start: number, count: number, extra?: CharaCargoRow) =>
      Array.from({ length: count }, (_, i) => ({
        title:
          i === 0 && extra
            ? extra
            : {
                charId: `char_${start + i}_a`,
                pageName: `干员${start + i}`,
                rarity: "4",
              },
      }));

    // 1. 恰好 500 行 → 翻到 offset=500 收到空数组结束
    const offsets500: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("charword_table.json")) {
          return new Response(JSON.stringify(words));
        }
        if (url.includes("skin_table.json")) {
          return new Response(JSON.stringify(skins));
        }
        const offset = new URL(url, "https://prts.wiki").searchParams.get(
          "offset",
        )!;
        offsets500.push(offset);
        return new Response(
          JSON.stringify({
            cargoquery:
              offset === "0"
                ? makePage(1000, 500, {
                    charId: "char_002_amiya",
                    pageName: "阿米娅",
                    rarity: "4",
                  })
                : [],
          }),
        );
      }),
    );
    const data500 = await fetchCVListData({
      loadPinyin: async () => ({ pinyin }),
    });
    expect(offsets500).toEqual(["0", "500"]);
    expect(
      data500.tabs
        .find((t) => t.key === "JP")!
        .cvs.some((c) => c.name === "黑泽朋世"),
    ).toBe(true);

    // 2. 连续重复返回同一 500 行页面 → 识别无进展并及时报错（不再死循环）
    const repeatOffsets: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("charword_table.json")) {
          return new Response(JSON.stringify(words));
        }
        if (url.includes("skin_table.json")) {
          return new Response(JSON.stringify(skins));
        }
        const offset = new URL(url, "https://prts.wiki").searchParams.get(
          "offset",
        )!;
        repeatOffsets.push(offset);
        return new Response(
          JSON.stringify({
            cargoquery: makePage(1000, 500, {
              charId: "char_002_amiya",
              pageName: "阿米娅",
              rarity: "4",
            }),
          }),
        );
      }),
    );
    await expect(
      fetchCVListData({ loadPinyin: async () => ({ pinyin }) }),
    ).rejects.toThrow("pagination made no progress");
    expect(repeatOffsets).toEqual(["0", "500"]);

    // 3. 第二页 HTTP 500 明确失败
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("charword_table.json")) {
          return new Response(JSON.stringify(words));
        }
        if (url.includes("skin_table.json")) {
          return new Response(JSON.stringify(skins));
        }
        const offset = new URL(url, "https://prts.wiki").searchParams.get(
          "offset",
        )!;
        if (offset === "500") return new Response("", { status: 500 });
        return new Response(
          JSON.stringify({
            cargoquery: makePage(1000, 500, {
              charId: "char_002_amiya",
              pageName: "阿米娅",
              rarity: "4",
            }),
          }),
        );
      }),
    );
    await expect(
      fetchCVListData({ loadPinyin: async () => ({ pinyin }) }),
    ).rejects.toThrow("cargoquery(chara) HTTP 500");
  });

  it("分别校验 Cargo 空结果/无效行、charword_table 异常、skin_table 异常、零匹配及拼音分包加载失败", async () => {
    const { words, skins, rows } = makeBaseTables();
    const stubSources = (overrides: {
      words?: unknown;
      skins?: unknown;
      cargo?: unknown;
    }) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes("charword_table.json")) {
            return new Response(JSON.stringify(overrides.words ?? words));
          }
          if (url.includes("skin_table.json")) {
            return new Response(JSON.stringify(overrides.skins ?? skins));
          }
          return new Response(
            JSON.stringify(
              overrides.cargo ?? {
                cargoquery: rows.map((title) => ({ title })),
              },
            ),
          );
        }),
      );
    };

    // Cargo 空数组
    stubSources({ cargo: { cargoquery: [] } });
    await expect(
      fetchCVListData({ loadPinyin: async () => ({ pinyin }) }),
    ).rejects.toThrow("no valid operator pages");

    // Cargo 全是无效行
    stubSources({ cargo: { cargoquery: [{}, { title: {} }] } });
    await expect(
      fetchCVListData({ loadPinyin: async () => ({ pinyin }) }),
    ).rejects.toThrow("no valid operator pages");

    // charword_table 结构损坏
    stubSources({ words: {} });
    await expect(
      fetchCVListData({ loadPinyin: async () => ({ pinyin }) }),
    ).rejects.toThrow("Invalid charword_table payload");

    // skin_table 结构损坏
    stubSources({ skins: {} });
    await expect(
      fetchCVListData({ loadPinyin: async () => ({ pinyin }) }),
    ).rejects.toThrow("Invalid skin_table payload");

    // 所有 voiceId 都关联不到干员页面
    stubSources({
      cargo: {
        cargoquery: [
          {
            title: { charId: "char_9999_none", pageName: "无关", rarity: "4" },
          },
        ],
      },
    });
    await expect(
      fetchCVListData({ loadPinyin: async () => ({ pinyin }) }),
    ).rejects.toThrow("zero voice actor groups");

    // pinyin-pro 动态分包失败抛出 ModuleLoadError
    stubSources({});
    await expect(
      fetchCVListData({
        loadPinyin: async () => {
          throw new TypeError("Failed to fetch dynamically imported module");
        },
      }),
    ).rejects.toBeInstanceOf(ModuleLoadError);
  });
});

describe("配音一览组件交互", () => {
  const apps: App[] = [];
  const pinias: Pinia[] = [];
  const hosts: HTMLElement[] = [];

  afterEach(() => {
    for (const app of apps.splice(0)) app.unmount();
    for (const pinia of pinias.splice(0)) disposePinia(pinia);
    for (const host of hosts.splice(0)) host.remove();
    document.body.className = "";
    window.history.replaceState(null, "", "/");
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function mountWidget(
    state: { data: CvListData } | "pending" | "failed",
    clientWidth?: number,
  ) {
    if (clientWidth !== undefined) {
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(
        clientWidth,
      );
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    hosts.push(host);
    const app = createApp(CVList);
    const pinia = installQuery(app, ["cv-list"], state);
    pinias.push(pinia);
    app.mount(host);
    apps.push(app);
    return { host, pinia };
  }

  function readTabSummary(host: HTMLElement) {
    return Array.from(
      host.querySelectorAll<HTMLButtonElement>(".cv-tabs .ak-tab"),
    ).map((btn) => ({
      name: btn.querySelector("span:first-child")?.textContent?.trim(),
      count: btn.querySelector(".cv-tab__n")?.textContent?.trim(),
      active: btn.classList.contains("is-active"),
      selected: btn.getAttribute("aria-selected"),
      controls: btn.getAttribute("aria-controls"),
    }));
  }

  it("加载中显示骨架屏并标记 aria-busy", () => {
    const { host } = mountWidget("pending");
    const scope = host.querySelector<HTMLElement>(".cv")!;
    expect(scope.getAttribute("aria-busy")).toBe("true");
    expect(host.querySelectorAll(".ak-skeleton").length).toBeGreaterThan(0);
    expect(host.textContent).toContain("正在读取配音一览");
  });

  it("数据请求失败给出重新加载，动态分包失败给出刷新页面提示，空页签兜底不白屏", async () => {
    let fail = true;
    const { words, skins, rows } = makeBaseTables();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (fail) return new Response("", { status: 500 });
        const url = String(input);
        if (url.includes("charword_table.json")) {
          return new Response(JSON.stringify(words));
        }
        if (url.includes("skin_table.json")) {
          return new Response(JSON.stringify(skins));
        }
        return new Response(
          JSON.stringify({ cargoquery: rows.map((title) => ({ title })) }),
        );
      }),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});

    const host = document.createElement("div");
    document.body.appendChild(host);
    hosts.push(host);
    const pinia = createPinia();
    pinias.push(pinia);
    const app = createApp(CVList).use(createStores({ pinia }));
    app.mount(host);
    apps.push(app);
    await settleQueries();

    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "配音一览加载失败",
    );
    expect(host.querySelector("button")?.textContent?.trim()).toBe("重新加载");

    fail = false;
    host.querySelector<HTMLButtonElement>("button")!.click();
    await settleQueries();
    await nextTick();
    expect(host.querySelector(".cv-head")).not.toBeNull();

    // 模拟动态分包加载失败（ModuleLoadError）→ 显示刷新页面提示
    const { host: modHost, pinia: modPinia } = mountWidget("pending");
    const cache = useQueryCache(modPinia);
    const entry = cache.get(["cv-list"])!;
    entry.state.value = {
      status: "error",
      data: undefined,
      error: new ModuleLoadError("Failed to load pinyin-pro chunk"),
    };
    await nextTick();
    expect(modHost.querySelector('[role="alert"]')?.textContent).toContain(
      "配音一览脚本加载失败",
    );
    expect(modHost.querySelector("button")?.textContent?.trim()).toBe(
      "刷新页面",
    );

    // 兜底：若意外拿到空 tabs 不应渲染空白节点
    const { host: emptyHost } = mountWidget({
      data: { tabs: [], speaks: new Map() },
    });
    await nextTick();
    expect(emptyHost.querySelector('[role="alert"]')?.textContent).toContain(
      "配音一览暂无可用数据",
    );
  });

  it("页签 ARIA 与人数正确、随搜索更新；无结果时给出跨语言入口并恢复焦点", async () => {
    const { host } = mountWidget({ data: buildSampleData() });
    await nextTick();

    const panel = host.querySelector<HTMLElement>('[role="tabpanel"]')!;
    const summary = readTabSummary(host);
    expect(summary.map((t) => [t.name, t.count, t.active])).toEqual([
      ["普通话", "2", true],
      ["日文", "5", false],
      ["英文", "3", false],
      ["韩文", "2", false],
      ["其他语言", "2", false],
      ["联动", "2", false],
    ]);
    expect(summary.every((t) => t.controls === panel.id)).toBe(true);
    expect(panel.getAttribute("aria-labelledby")).toBe(
      host.querySelector(".cv-tabs .ak-tab.is-active")?.id,
    );
    expect(host.textContent).toContain("未注明");

    // 键盘方向键切换页签
    const tablist = host.querySelector<HTMLElement>('[role="tablist"]')!;
    tablist.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    await nextTick();
    expect(readTabSummary(host)[1].active).toBe(true);

    // 搜索 NFD 变音符「Bañas」：日文无结果，其他语言有 1 位
    const input = host.querySelector<HTMLInputElement>("input[type='search']")!;
    input.value = "Ban\u0303as";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();

    expect(host.textContent).toContain("「日文」里没有匹配的配音");
    const jumpBtn = Array.from(
      host.querySelectorAll<HTMLButtonElement>(".ak-empty button"),
    ).find((b) => b.textContent?.includes("其他语言 1 位"));
    expect(jumpBtn?.textContent?.trim()).toBe("其他语言 1 位");

    jumpBtn!.click();
    await nextTick();
    expect(host.querySelector(".cv-op__name")?.textContent?.trim()).toBe(
      "棘刺",
    );
    expect(host.querySelector(".cv-name mark")?.textContent).toBe("Bañas");
    expect(document.activeElement).toBe(
      host.querySelector(".cv-tabs .ak-tab.is-active"),
    );

    // 搜索不存在的内容时给出「清空搜索」，点击后焦点回到搜索框
    input.value = "不存在的配音";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();
    expect(host.textContent).toContain("没有匹配的配音或干员");
    host.querySelector<HTMLButtonElement>(".ak-empty button")!.click();
    await nextTick();
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
  });

  it("支持初始锚点、另见跳转、保留 history.state、后退清空搜索且完整可见目标不乱跳", async () => {
    window.history.replaceState({ hostKey: 42 }, "", "/#日文：黑泽朋世");
    const scrollIntoView = vi.fn();
    vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(
      scrollIntoView,
    );
    // 目标位于视口内（top=78, bottom=180），桌面 Arknights 页眉 56px 不遮挡 → 不应滚动
    document.body.className = "skin-arknights";
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 78, 300, 102),
    );

    const { host } = mountWidget({ data: buildSampleData() });
    await nextTick();
    await nextTick();

    const targetItem = () =>
      host.querySelector<HTMLElement>(".cv-item.is-target");
    expect(
      targetItem()?.querySelector(".cv-name > a")?.textContent?.trim(),
    ).toBe("黑泽朋世");
    expect(scrollIntoView).not.toHaveBeenCalled();

    // 切到「按干员数」排序保留高亮
    const countBtn = Array.from(
      host.querySelectorAll<HTMLButtonElement>(".ak-seg > button"),
    ).find((b) => b.textContent?.includes("按干员数"))!;
    countBtn.click();
    await nextTick();
    expect(countBtn.getAttribute("aria-pressed")).toBe("true");
    expect(targetItem()).not.toBeNull();

    // 输入搜索清除高亮并通过 replaceState 保留宿主 history.state
    const input = host.querySelector<HTMLInputElement>("input[type='search']")!;
    input.value = "傀影";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();
    expect(targetItem()).toBeNull();
    expect(decodeURIComponent(window.location.hash)).toBe("#日文");
    expect(window.history.state).toEqual({ hostKey: 42 });

    // 验证石田彰名字旁有「另见联动」链接并响应 hashchange（模拟被遮挡时触发 reveal）
    const alsoLink = host.querySelector<HTMLAnchorElement>(".cv-also");
    expect(alsoLink?.textContent?.trim()).toBe("另见联动");
    expect(alsoLink?.getAttribute("href")).toBe("#联动：石田彰");

    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 10, 300, 102),
    );
    window.location.hash = "#联动：石田彰";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await nextTick();
    await nextTick();
    expect(input.value).toBe("");
    expect(
      targetItem()?.querySelector(".cv-name > a")?.textContent?.trim(),
    ).toBe("石田彰");
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" });

    // 带着搜索词后退回空 hash：回到首个页签并同时清空残留搜索词
    input.value = "Emma";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();
    window.history.replaceState(window.history.state, "", "/");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await nextTick();
    expect(targetItem()).toBeNull();
    expect(input.value).toBe("");
    expect(readTabSummary(host)[0].active).toBe(true);
  });

  it("挂载即按真实宽度切换窄屏、支持无 ResizeObserver 降级并在宽度重排后保持焦点可见", async () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const { host } = mountWidget({ data: buildSampleData() }, 360);
    await nextTick();

    const scope = host.querySelector<HTMLElement>(".cv")!;
    expect(scope.classList.contains("cv--narrow")).toBe(true);
    expect(scope.style.getPropertyValue("--cv-cols")).toBe("3");

    // 聚焦列表内干员链接，模拟缩放到宽屏后该焦点移出视口上方 → 触发 scrollIntoView
    const opLink = host.querySelector<HTMLAnchorElement>(".cv-op")!;
    opLink.focus();
    const scrollIntoView = vi.fn();
    vi.spyOn(opLink, "scrollIntoView").mockImplementation(scrollIntoView);
    let linkTop = 240;
    vi.spyOn(opLink, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(0, linkTop, 120, 48),
    );

    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1060);
    linkTop = -400;
    // 在变更前先可见、变更后滚出视口
    let calls = 0;
    vi.spyOn(opLink, "getBoundingClientRect").mockImplementation(() => {
      calls++;
      return calls === 1
        ? new DOMRect(0, 240, 120, 48)
        : new DOMRect(0, -400, 120, 48);
    });
    window.dispatchEvent(new Event("resize"));
    await nextTick();
    await nextTick();

    expect(scope.classList.contains("cv--narrow")).toBe(false);
    expect(scope.style.getPropertyValue("--cv-cols")).toBe("6");
    expect(scrollIntoView).toHaveBeenCalledWith({
      block: "nearest",
      inline: "nearest",
    });

    // 头像失败仅隐藏该头像，保留稀有度底色框
    const img = host.querySelector<HTMLImageElement>(".cv-op img")!;
    img.dispatchEvent(new Event("error"));
    await nextTick();
    expect(img.classList.contains("is-broken")).toBe(true);
  });
});
