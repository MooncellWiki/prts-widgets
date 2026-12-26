import type { Snapshot } from "@/widgets/CommunicationChannel/source";

import dusk from "./channel-demo/dusk.svg?no-inline";
import night from "./channel-demo/night.svg?no-inline";

// 仅 dev 的 ?demo 使用，验证多图、长文、无音源和空分类。
const deck = { name: "甲板值班员" };
const radio = { name: "广播站" };
const lab = { name: "温室小组" };

export const demo: Snapshot = {
  version: 1,
  categories: [
    { id: 1, name: "舰上日常", sortOrder: 1 },
    { id: 2, name: "远方来信", sortOrder: 2 },
    { id: 3, name: "音乐", sortOrder: 3 },
    { id: 4, name: "空分类", sortOrder: 4 },
  ],
  emojis: {},
  posts: [
    {
      id: "deck",
      type: "pic",
      categories: [1],
      author: deck,
      coverAspectRatio: 1.32,
      content:
        "换班前拍的两张。刚才还满是积云，太阳落下去的时候，整片甲板都亮了。",
      likedBy: [radio, lab],
      assets: [
        { type: "image", url: dusk },
        { type: "image", url: night },
      ],
    },
    {
      id: "lab",
      type: "text",
      categories: [1],
      title: "第三层温室的花\n今天开了",
      coverParams: { gradientColor: "#3d7182" },
      coverAspectRatio: 1.65,
      author: lab,
      content:
        "种了七个月，终于等到了第一朵花。\n**开放时间**  14:00 – 17:00\n[center][c=#31706b]欢迎来温室坐坐。[/c][/center]",
      likedBy: [deck],
      assets: [],
    },
    {
      id: "radio",
      type: "music",
      categories: [3, 1],
      author: radio,
      content: "今晚的点播留给还在路上的人。",
      likedBy: [lab],
      assets: [
        {
          type: "music",
          name: "深夜电台 · 风向标",
          artist: "舰内广播站",
          durationSec: 191,
        },
      ],
    },
    {
      id: "night",
      type: "pic",
      categories: [2],
      author: { name: "外勤记录组" },
      coverAspectRatio: 1.7,
      content: "这里的夜空比想象中更清澈。",
      likedBy: [],
      assets: [{ type: "image", url: night }],
    },
    {
      id: "lost",
      type: "text",
      categories: [1],
      title: "寻物启事",
      author: deck,
      coverParams: { gradientColor: "#a05246" },
      content: "有人在甲板见过一只~~全新~~已经磨得看不清刻度的罗盘吗？",
      likedBy: [],
      assets: [],
    },
  ],
};
