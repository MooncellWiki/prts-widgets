import { createApp, nextTick, type App } from "vue";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createStores } from "../src/utils/pinia";
import Channel from "../src/widgets/CommunicationChannel/index.vue";
import {
  duration,
  normalize,
  type Post,
  type Snapshot,
} from "../src/widgets/CommunicationChannel/source";

function sample(count = 1): Snapshot {
  const picture: Post = {
    id: "a",
    type: "pic",
    content:
      "[center]**测试** :hi: ~~旧~~[/center]\n[c=#123abc]标题[/c]<script>示例</script>",
    categories: [2, 1],
    author: { name: "值班员" },
    likedBy: [{ name: "广播员" }],
    assets: [
      {
        type: "image",
        url: "https://web.hycdn.cn/1.jpg",
        width: 300,
        height: 400,
      },
      { type: "image", url: "https://web.hycdn.cn/2.jpg" },
    ],
  };
  return {
    version: 1,
    emojis: { hi: "https://web.hycdn.cn/emoji.png" },
    categories: [
      { id: 2, name: "日常", sortOrder: 2 },
      { id: 1, name: "广播", sortOrder: 1 },
    ],
    posts: Array.from({ length: count }, (_, i) =>
      i
        ? {
            ...picture,
            id: String(i),
            type: "text",
            categories: [2],
            title: "公告",
            content: "正文",
            assets: [],
          }
        : picture,
    ),
  };
}
const root = document.createElement("div");
let app: App | undefined;
function mount(snapshot: Snapshot, source = "weedy") {
  const fetch = vi.fn().mockImplementation(async () => Response.json(snapshot));
  vi.stubGlobal("fetch", fetch);
  document.body.append(root);
  app = createApp(Channel, { source }).use(createStores());
  app.mount(root);
  return fetch;
}
afterEach(() => {
  app?.unmount();
  app = undefined;
  root.remove();
  vi.unstubAllGlobals();
});
const get = (selector: string) => root.querySelector<HTMLElement>(selector)!;
describe("罗德岛动态频道", () => {
  it("保留帖文顺序，按配置排序分类，详情复用列表资产", () => {
    const { posts } = normalize(sample(2));
    expect(posts.map((p) => p.id)).toEqual(["a", "1"]);
    expect(posts[0].labels).toBe("广播 · 日常");
    expect(posts[0].ratio).toBe(0.75);
    expect(posts[0].cover).toBe(posts[0].pictures[0]);
    expect(() =>
      normalize({ ...sample(), version: 0 } as unknown as Snapshot),
    ).toThrow("频道快照格式错误");
  });
  it("只使用可信的镜像相对路径，忽略不安全的图片与远程音频", () => {
    const data = sample();
    const key = "a".repeat(64);
    data.posts[0].type = "music";
    data.posts[0].coverUrl = "javascript:alert(1)";
    data.posts[0].assets = [
      {
        type: "music",
        coverUrl: `images/${key}.png`,
        url: "https://example.org/music.mp3",
      },
    ];
    const note = normalize(data).posts[0];
    expect(note.cover).toEqual(
      `https://torappu.prts.wiki/assets/communication_channel/images/${
        key
      }.png`,
    );
    expect(note.audio).toBe("");
    data.posts[0].assets[0].url = `audio/${key}.mp3`;
    expect(normalize(data).posts[0].audio).toContain(
      "/communication_channel/audio/",
    );
    expect(duration(125)).toBe("2:05");
  });
  it("批量显示、筛选和切换图片均不触发业务请求", async () => {
    const fetch = mount(sample(21));
    await vi.waitFor(() =>
      expect(root.querySelectorAll("article")).toHaveLength(20),
    );
    get(".end button").click();
    await nextTick();
    expect(root.querySelectorAll("article")).toHaveLength(21);
    const select = get("select") as HTMLSelectElement;
    select.value = "1";
    select.dispatchEvent(new Event("change"));
    await nextTick();
    expect(root.querySelectorAll("article")).toHaveLength(1);
    get(".open").click();
    await nextTick();
    expect(get(".copy .strong").textContent).toBe("测试");
    expect(get(".copy .emoji").getAttribute("alt")).toBe(":hi:");
    expect(get(".copy script")).toBeNull();
    expect(get(".copy").textContent).toContain("<script>示例</script>");
    get(".body [aria-label=下一张]").click();
    await nextTick();
    expect(get(".zoom img").getAttribute("src")).toContain("2.jpg");
    get(".bar button").click();
    await vi.waitFor(() => expect(get(".detail")).toBeNull());
    expect(select.value).toBe("1");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      "https://weedy.prts.wiki/communication_channel.json",
      expect.objectContaining({ credentials: "omit" }),
    );
  });
  it("Torappu 快照加载异常可重试，后续刷新失败保留已显示内容", async () => {
    const fetch = mount(
      { ...sample(), posts: null } as unknown as Snapshot,
      "torappu",
    );
    await vi.waitFor(() =>
      expect(get("[role=alert]")?.textContent).toContain("暂时无法加载频道"),
    );
    expect(fetch.mock.calls[0][0]).toBe(
      "https://torappu.prts.wiki/assets/communication_channel/index.json",
    );
    fetch.mockResolvedValueOnce(Response.json(sample()));
    get("[role=alert] button").click();
    await vi.waitFor(() =>
      expect(get("article")?.textContent).toContain("值班员"),
    );
    get(".refresh").click();
    await vi.waitFor(() =>
      expect(get(".notice")?.textContent).toContain("刷新失败"),
    );
    expect(get("article")?.textContent).toContain("值班员");
  });
});
