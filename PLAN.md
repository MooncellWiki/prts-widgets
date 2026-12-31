# 项目架构改进方案

- **状态**：第 0 到 7 步已实施，与原计划不同的地方见[第 12 节](#12-实施记录)。日常开发看 [CONTRIBUTING.md](CONTRIBUTING.md#目录结构)，本文留作设计依据。
- **数据来源**：基于提交 `c4046b9`，由脚本扫描源码、实际构建和只读访问线上得出。
- **范围**：调整代码组织、构建和发布，不改微件的功能与外观。不考虑与进行中 PR 的冲突。

## 1. 要解决什么

项目有 29 个 Wiki 微件、3 个独立页、4 个全站脚本和 1 个剧情引擎，但没有统一的架构约定。方案做六件事：

1. 把 `widgets/` 和 `pages/` 合并为 `apps/`，一次迁完。
2. 所有子应用用同一套文件名和依赖方向，由测试强制执行。
3. 把 Wiki 和独立页的差异收进宿主层。
4. 每个子应用用一份清单登记，登记表、模板和 HTML 由它生成。
5. 分包规则改成声明式，并修复 `prts-design` 被 `common` 吞并的问题。
6. 线上旧文件退役满 30 天才删除，旧皮肤兼容文件永久保留。

## 2. 现状问题

### 2.1 整体架构

- **页面和微件是同一个功能，却分成两类**：3 个独立页都与微件同名。三份 `index.html` 只有标题、加载提示和 noscript 文案不同，`StageMap` 的四个数据请求在两边各写了一遍。`StoryPlayerDebugShell.vue` 反过来引用了 `pages/StoryPlayer/story.ts`。
- **宿主知识散在功能代码里**：
  - `window.RLQ`、`mw` 出现在 20 个微件目录中。
  - `SpineViewer.vue`、`CVList/index.vue` 直接检查 `body.skin-arknights`，`StoryNavigation/index.vue` 直接读 `wgPageName`。
  - `StageMap/enemies.ts` 的敌人链接写死为 `/w/...`，在独立页上会 404。
- **登记信息分散**：预渲染（8 个）、旧皮肤（4 个）、独立页（3 个）和 README 列表各自手工维护。
- **全站脚本混在主构建里**：`sw`、`DisplayController`、`Tooltip` 与微件一起打包，主配置因此要维护多处特判，`Tooltip` 还得复制一份 `isWikiNight()`。
- **`prts-design` 被 `common` 吞并**：列表组件引用了它，分包时整个库被带进 `common`，32 个 HTML 入口全部加载，其中 8 个根本不用。

### 2.2 微件内部

- **同一职责多种名字**：取数文件有 `data`、`source`、`utils`、`equipData`、`resolve`、`queries`、`store` 七种叫法。
- **根目录平铺**：`StageMap` 根目录有 28 个代码文件，`CommunicationChannel` 有 21 个。
- **挂载方式不统一**：29 个入口里，20 个用 RLQ 等待皮肤样式，8 个不等待。只有 `CVList` 处理了样式加载失败，但它往 RLQ 里放的是函数，startup 一结束就执行，这时 `mw.loader.using` 还不存在，等于没等：在 Vector 和 Minerva 皮肤上，配音一览一直缺少样式。
- **重复代码**：`FilterRow.vue` 有 5 份，`STYLE_MODULES` 有 18 份。
- **公共层依赖宿主**：`shared/legacy-naive/theme.ts` 依赖 Wiki 夜间模式判断。

### 2.3 发布与清理

- **发布会被打断**：`upload.yml` 设了 `cancel-in-progress: true`，连续推送会中断正在逐页更新 Wiki 的流程。
- **清理不可靠**：prune 可以从任意分支触发，靠重新构建推算保留列表，并立刻删除不在当前产物里的所有文件（旧皮肤清单除外）。
- **线上有失效页面**：19 个 `Widget:<Name>/dev/ssr` 页面共引用 37 个文件，35 个已经 404。
- **`/sw.js` 靠手工部署，没有提醒**：`https://prts.wiki/sw.js` 由维护者手工放到站点根目录，目前是 workbox 7.2.0，构建产物是 7.4.0。两者的缓存规则相同，不影响使用，但以后规则变了也没人会知道。

### 2.4 疑似安全问题

以下 5 处模板参数没有转义。[Widgets 扩展文档](https://www.mediawiki.org/wiki/Extension:Widgets)要求所有参数都转义，否则普通页面可能注入 HTML。尚未在线上验证。

| 模板          | 未转义的参数                 | 修复时注意                                          |
| ------------- | ---------------------------- | --------------------------------------------------- |
| `ItemDemand`  | `item`                       | 入口读 `dataset.item`，浏览器会自动解码             |
| `SpineViewer` | `data`、`id`、`disablePatch` | 读取 `#SPINEDATA` 要从 `innerHTML` 改 `textContent` |
| `XbMapViewer` | `data`                       | 顺带把 `!ele && !data` 改为 `!ele \|\| !data`       |

## 3. 目标架构

```
src/
  apps/<Name>/           # 子应用：一个功能，可以有多个宿主
  site/                  # 全站脚本，按固定文件名引用
  hosts/
    wiki/                # RLQ、皮肤样式、主题、mountWikiApp、legacy-naive/
    page/                # HTML 壳、page.css、usePageTheme、mountPageApp
  features/
    list/                # 筛选、分页、结果栏
  domains/
    operator/  medal/  shop/  story/
  engines/
    story-player/
  shared/                # 不含游戏知识，也不含宿主知识
build/                   # 读清单，生成入口、模板和 HTML
scripts/                 # 脚手架与发布
```

### 3.1 各层职责

| 层          | 放什么                         | 可以依赖                         |
| ----------- | ------------------------------ | -------------------------------- |
| `apps/`     | 子应用                         | 除 `site` 和其他子应用外的所有层 |
| `site/`     | 全站脚本                       | `hosts` 的纯函数、`shared`       |
| `features/` | 多个子应用共用的交互           | `domains`、`engines`、`shared`   |
| `domains/`  | 游戏知识：类型、规则、素材地址 | `engines`、`shared`              |
| `hosts/`    | 宿主环境的适配                 | `shared`                         |
| `engines/`  | 不依赖 Vue 和 Wiki 的运行时    | `shared`                         |
| `shared/`   | 与业务和宿主无关的基础代码     | 无                               |

### 3.2 不能改变的对外约定

- Wiki 页面名 `Widget:<Name>`、模板参数名和 DOM 选择器。
- 产物路径 `dist/templates/<Name>.html` 和 `dist/pages/<Name>.html`。
- 固定文件名入口 `sentry.js`、`sw.js`、`Tooltip.js`、`DisplayController.js`。
- 开发地址 `/widgets/<Name>.ts`，以及旧地址 `/src/entries/<Name>.ts`、`/src/entries/widgets/<Name>.ts`。
- 各列表微件现有的短链接 hash 格式。
- `SpineViewer` 的 `disablePatch` 参数。仓库里没有代码读取它，但先保留，照常转义。
- 全局变量 `window.Sentry`、`window.tippy6`、`window.SpineApi`、`window.charVoice`、`window.char_info`。
- 旧皮肤兼容，见 3.3 节。

### 3.3 旧皮肤兼容

`CharList`、`HrCalculator`、`EnemiesListV2`、`ItemList` 在旧皮肤上仍加载改版前的构建产物，由 `build/legacy-skin-gate` 分流。

- **线上文件永久保留**：`legacyFiles()` 列出的 21 个文件及其已有的 `.map`。已从线上追踪引用，清单没有遗漏。其中 6 个文件线上本来就没有 `.map`，校验时只要求 21 个主文件存在。
- **仓库文件不删**：`build/legacy-skin-gate/` 整个目录保留，包括两份快照。
- **模板分流不变**：这 4 个模板改由清单生成后，仍要经过 `legacySkinGate`。
- **`legacy-naive` 只移动不删除**：移到 `hosts/wiki/legacy-naive/`，还有 7 个微件依赖它。

### 3.4 不做的事

- **不拆 monorepo**：只有一套部署，也没有第二个仓库要用这些代码。
- **不改 `engines/story-player` 的内部结构**：只把它的测试移到模块旁边。
- **不做通用 hash 框架**：四份 `hash.ts` 的短链接格式不同，只抽出排序参数的编解码。

## 4. 子应用规范

### 4.1 文件与目录

```
src/apps/<Name>/
  manifest.ts     # 必有：静态清单
  App.vue         # 必有：根组件，不检查自己在哪个宿主
  wiki.ts         # 有 Wiki 宿主时：读页面参数并挂载
  Page.vue        # 有独立页时：读 URL 参数，处理加载和错误状态
  ui/             # 其余组件和样式
  state  data  engine  model    # 见 4.2 节，每种是一个文件或一个目录
  assets/  tests/
```

所有子应用遵守同一套规则，由架构测试强制执行：

- **一个目录对应一个子应用**，目录名就是微件名。
- **每种职责只有一个名字**：先用单个文件，如 `data.ts`。需要第二个文件时升级为同名目录 `data/`，两者不能并存。
- **小应用可以不建 `ui/`**：代码文件不超过 8 个时，组件可以放在根目录，文件名用 PascalCase。超过 8 个必须放进 `ui/`。
- **根目录不允许出现其他 `.ts` 文件**。
- **全局禁用 `utils.ts`、`common.ts`、`helpers.ts`**，在子目录里也不行。

### 4.2 职责与依赖方向

| 职责     | 放什么                         | 禁止               | 第二个子应用要用时移到                    |
| -------- | ------------------------------ | ------------------ | ----------------------------------------- |
| `ui`     | 组件和样式                     | 直接发请求         | 交互进 `features/`，游戏对象进 `domains/` |
| `state`  | store、`use*`、hash            | 引用 `ui`          | `features/` 或 `shared/`                  |
| `data`   | 请求接口或读取页面 DOM，并解析 | 引用 `ui`、`state` | `domains/`                                |
| `engine` | 画布、音频、WebGL              | Vue                | `src/engines/`                            |
| `model`  | 类型、常量、纯规则             | Vue、请求、DOM     | `domains/`                                |

依赖方向是 `ui → state → data / engine → model`。可以跳层，不能反向，`data` 和 `engine` 互不引用。

### 4.3 强制方式

- **架构测试**：检查文件名、依赖方向、跨应用引用和跨层引用，覆盖 Vue 文件、动态 `import()` 和仅类型引用。存量违规列入白名单，只减不增。
- **ESLint**：用 `import/no-restricted-paths` 在编辑器里实时报错。已试跑，3 秒完成，能查出现有违规。**必须给 `import-x` 配置 `@/` 别名解析，否则规则会静默通过，一条都不报。**

### 4.4 宿主层

- **`whenStylesReady()`**：等待皮肤样式，加载失败时记录错误并继续挂载。必须往 RLQ 里放数组 `[["mediawiki.base"], 回调]`，放函数会在 `mw.loader.using` 可用之前执行。这一点已对照线上 startup 源码，并有测试。
- **`mountWikiApp()`、`mountPageApp()`**：处理单个或多个实例、`idPrefix` 和预取。
- **不引用 Pinia**：需要的插件由调用方通过 `plugins` 传入。宿主层在 `common` 分包里，一旦引用 `shared/store`，`@pinia/colada` 就会进入 `common`，32 个 HTML 入口全部加载。这一点已构建验证。
- **`useHost()`**：提供 `wikiUrl()`。**不提供“当前是哪个宿主”的字段**，避免功能代码重新按宿主分支。只有 Wiki 上才有意义的 `isArknightsSkin()`、`wikiPageName()` 是 `hosts/wiki/` 里的普通函数。
- **`domains/` 需要站内链接时**，由调用方传入 `wikiUrl()`，不直接引用宿主层。
- **特殊入口保留手写**：`ISEvent`、`VoiceTable`、`NpcPortrait`、`PenguinWidget`，以及 `StoryPlayer` 的原型补丁。

### 4.5 清单

清单只包含静态数据，只允许仅类型引用，这样 Node 可以直接读取：

```ts
// src/apps/StageMap/manifest.ts
import type { AppManifest } from "@/hosts/manifest";

export default {
  title: "关卡地图",
  wiki: {
    root: { class: "stage-map-root" },
    params: [
      { name: "levelId", default: "" },
      { name: "stageId", default: "" },
    ],
  },
  page: {
    loading: "正在加载关卡地图…",
    noscript: "请启用 JavaScript 后查看关卡地图。",
  },
} satisfies AppManifest;
```

- 不用 `defineApp()` 函数，因为它需要运行时引用，而 Node 不认识 `@/` 别名。
- `prerender` 除布尔值外，还支持指定初始 props，供 `GachaSimulatorV2` 使用。
- `StoryPlayer`、`SpineViewer`、`ItemDemand`、`XbMapViewer`、`VoiceTable` 的模板结构特殊，用 `markup` 或 `noinclude` 字段手写。
- 无论生成还是手写，测试都要求每个模板参数已转义。

### 4.6 迁移前的违规

把规则套到现有 349 个文件上，732 条微件内部引用中有 10 条反向，全部是仅类型引用，移到 `model` 即可：

| 位置                                               | 原因                         |
| -------------------------------------------------- | ---------------------------- |
| `CharList` 的 `filter`、`filters`、`sort`、`stats` | `Char` 定义在 `utils.ts`     |
| `BaseSkillList` 的 `filter`、`room`、`sort`        | 类型定义在 `data.ts`         |
| `ItemList` 的 `query`                              | 类型定义在 `item.ts`         |
| `StageMap` 的 `store`                              | 引用了 `MapBoard.vue` 的类型 |
| `CommunicationChannel` 的 `source`                 | 引用了 `fluid.ts` 的类型     |

另有两处要单独处理：

- `CharList/filters.ts` 调用了 Vue 的 `markRaw()`，移到 `state`。
- `StoryPlayer` 的调试壳引用了 `naive-ui`，隔离到 `debug/`，只在开发环境异步加载。架构测试为它单独放行。

## 5. 声明式分包

### 5.1 规则

把 `vite.config.ts` 里的 `name(id)` 函数改为一张表，仍放在 `vite.config.ts`。每个分组会递归带走自己的依赖，所以**被依赖的一方必须排在前面**。

```ts
/** 匹配 node_modules 里的包（兼容 pnpm 的 .pnpm 目录与 Windows 分隔符） */
const pkg = (...names: string[]) =>
  `node_modules[\\\\/](?:${names.join("|").replaceAll(".", "\\.").replaceAll("/", "[\\\\/]")})[\\\\/]`;

/**
 * 分包表：自上而下优先级递减，底层先切。
 * 每组会递归带走自己的依赖，所以被依赖的一方必须排在依赖方前面。
 */
const CHUNKS: ReadonlyArray<readonly [name: string, ...patterns: string[]]> = [
  ["preload-helper", "vite[\\\\/]preload-helper"],
  ["runtime-helpers", "@oxc-project[\\\\/+]runtime"],
  ["vue", pkg("vue", "@vue", "@vueuse")],
  ["prts-design-css", pkg("@mooncellwiki/prts-design-css")],
  ["pinia", pkg("pinia")],
  // 必须先于 common 和 list，否则会被它们吞并
  ["prts-design", pkg("@mooncellwiki/prts-design-vue")],
  // 必须先于 naive-ui：legacy-naive 引用了夜间模式判断，反过来会让所有微件加载 naive-ui
  [
    "common",
    "[\\\\/]src[\\\\/](?:shared[\\\\/](?!store[\\\\/])|hosts[\\\\/]wiki[\\\\/](?!legacy-naive[\\\\/]))",
    // domains 里的查询依赖 Pinia Colada，整层不能进来。这两个文件不带依赖、又小又被很多微件用到，单独成块反而多一次请求
    "[\\\\/]src[\\\\/]domains[\\\\/]operator[\\\\/](?:images|professionNames)\\.ts",
  ],
  [
    "pinia-colada",
    pkg("@pinia/colada"),
    "[\\\\/]src[\\\\/]shared[\\\\/]store[\\\\/]",
  ],
  [
    "naive-ui",
    pkg("naive-ui"),
    "[\\\\/]src[\\\\/]hosts[\\\\/]wiki[\\\\/]legacy-naive[\\\\/]",
  ],
  // 不用列表的子应用不加载它
  ["list", "[\\\\/]src[\\\\/]features[\\\\/]list[\\\\/]"],
  ["howler", pkg("howler")],
  ["pixi", pkg("pixi.js", "@pixi")],
  ["pinyin-pro", pkg("pinyin-pro")],
  ["three", pkg("three")],
  // 白名单。要留着有 JS 的小依赖，否则变成纯 CSS 块，样式顺序会反
  ["vendor", pkg("mitt", "@vicons"), "__uno"],
];

const codeSplitting = {
  groups: CHUNKS.map(([name, ...patterns], index) => ({
    name,
    test: new RegExp(patterns.join("|")),
    priority: CHUNKS.length - index,
  })),
};
```

### 5.2 实测

| 写法               | 加载 naive-ui 的入口 | 加载 prts-design 的入口 | 各入口 JS 合计（gzip） | 文件请求合计 |
| ------------------ | -------------------- | ----------------------- | ---------------------- | ------------ |
| 现有函数           | 7                    | 32（在 `common` 里）    | 4646 KB                | 262          |
| 按原顺序直译       | 30                   | —                       | 8697 KB                | 317          |
| **上面的表，采用** | 7                    | 24                      | 4476 KB                | 293          |

- **8 个入口各少加载约 20 KB**：`AudioPlayerV2`、`GachaSimulatorV2`、`ISEvent`、`PenguinWidget`、`SOExpCalc`、`SkinGalleryV2`、`SkinShop`、`XbMapViewer`。
- **代价**：7 个列表类入口各多约 1 KB 和 2 个文件，其余 17 个各少约 1 KB、多 1 个文件。
- **直译不可用**：23 个入口各多加载约 180 KB，而且构建不报错。
- **不用 `entriesAware`**：体积只省 0.5%，请求多 47%。
- **口径**：在迁移前的目录上测得。共 36 个入口，不含每个 HTML 都会加载的 polyfills（约 40 KB），关闭了 sourcemap，未跑 sentry 单独构建和预渲染。

### 5.3 新目录的归属

- `shared/` 和 `hosts/wiki/` 进 `common`，其中 `shared/store` 归 `pinia-colada`，`hosts/wiki/legacy-naive` 归 `naive-ui`。
- **`hosts/page/` 不能进 `common`**：`page.css` 含 `body { margin: 0 }`。模拟并入后，29 个 Wiki 模板全部引用了它。
- **`domains/` 不能整层进 `common`**：其中的查询依赖 `@pinia/colada`，会扩散到所有入口。交给打包器自动拆分。例外是 `domains/operator` 的 `images.ts` 和 `professionNames.ts`，它们没有依赖，又被很多微件用到。

### 5.4 防回归

分包出错时构建仍会成功，所以要检查产物：

1. 加载 `naive-ui` 的入口只有 7 个：`AudioPlayerV2`、`GachaSimulatorV2`、`ISEvent`、`MedalList`、`PenguinWidget`、`SOExpCalc`、`XbMapViewer`。
2. 5.2 节列出的 8 个入口不加载 `prts-design`。`MedalList` 两个库都用，不在其中。
3. `common` 里没有 `@pinia/colada`，`CharList`、`ItemList` 不加载 `pinia-colada`。
4. Wiki 模板不引用 `page.css` 所在的样式表。
5. 预渲染注入的样式排在 `<link rel="stylesheet">` 之前。
6. 固定入口不引用其他 chunk，也不被引用。
7. 每个入口的体积和文件数不超过上限。

这些测试依赖 `dist/`，而 CI 目前先测试后构建。因此放在 `tests/bundle/`，用单独的 `pnpm test:dist` 在构建之后运行，普通的 `pnpm test` 不包含它。

## 6. 实施步骤

每一步单独提交，可以单独回退。

### 第 0 步：修复与基线

- 修 2.4 节的 5 处转义和 `XbMapViewer` 的判空。
- 更新 4 处过期路径：`.prettierignore:2`、`scripts/prerender.ts:13`、`build/fixed-entries.ts:238`、`src/site/sentry.ts:142`。
- 退役 `/dev/ssr`：删除 `scripts/deploy/update-ssr.ts` 和 `update:ssr` 命令，由有权限的维护者删除线上 19 个页面。
- 加入模板转义测试和 5.4 节的产物测试，先按现状建立基线。
- **验收**：在 `/dev` 页面用含引号和 `&` 的参数检查三个微件，显示正常且没有重复转义。

### 第 1 步：全站脚本单独构建

- 把 `build/vite.sentry.ts` 扩展为 `build/vite.site.ts`，由 `scripts/build-site.ts` 逐个构建 4 个全站脚本。
- 从 `vite.config.ts` 删除 `siteInput`、`tippyNamespace` 和针对 tippy、workbox、hammer 的特判。
- `Tooltip` 改为复用 `isWikiNight()`。该函数要先拆到不引用 Vue 的文件里。
- 发布后比较线上 `https://prts.wiki/sw.js` 与本次产物，内容不同时在 CI 里输出警告，提醒维护者手工更新，不阻断发布。README 写明手工部署的步骤。
- **验收**：`sw.js`、`DisplayController.js`、`Tooltip.js` 在复用改动之前与现状逐字节相同，这一点已试验通过。4 个文件都不引用其他文件。

### 第 2 步：声明式分包

- 用 5.1 节的表替换现有函数，按 5.4 节收紧产物测试。
- **验收**：完整 `pnpm build` 后，各入口的变化与 5.2 节一致。在三种皮肤的明暗模式下抽查列表类微件的样式。

### 第 3 步：发布与清理

放在目录迁移之前，让发布记录先积累。**这一步完成前，不要实际运行 prune，只用 dry-run。**

发布流程：

- `upload.yml` 和 `prune.yml` 使用同一个并发组，设置 `queue: max`，去掉 `cancel-in-progress: true`。默认只保留一个排队任务，后来的 prune 会顶掉排队中的发布。
- [GitHub 不保证排队任务的执行顺序](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)，所以部署前要检查自己是否仍是 `main` 的最新提交，不是就跳过，避免旧版本覆盖新版本。
- 上传顺序为：带 hash 的文件、`pending` 状态的发布记录、固定入口和独立页、Wiki 页面，全部成功后把记录改为 `committed`。
- 发布记录存为 `releases/<时间>-<提交号>.json`，包含文件清单，以及每个入口的完整依赖，动态加载的脚本、字体和音频也在内。

清理规则：

- **退役时间**：最后一个包含该文件的版本，被下一个 `committed` 版本替换的时间。
- **删除条件**：退役满 30 天，并且不在保留名单里。
- **保留名单**，无论多旧：
  1. 最新 `committed` 版本的全部文件。
  2. 旧皮肤兼容文件，见 3.3 节。
  3. 仓库管理的 29 个 `Widget:<Name>` 页面正在引用的入口，及其完整依赖。
  4. 其他 Widget 页面引用且仍然存在的文件，同时输出警告。
- **`pending` 记录**：被更新的 `committed` 版本取代后开始计算退役，避免失败的发布永久占用空间。
- **没有记录的文件**：首次运行时把存量文件登记为 `0000-baseline.json`，以该时间算退役。之后出现的无记录文件按上传时间满 30 天处理，并输出警告。

以下情况中止，一个文件都不删：

- 读不到最新的发布记录，或重试后仍读不到 29 个 Widget 页面。
- 这 29 个页面引用的入口既没有发布记录，也不在旧皮肤清单里。
- 旧皮肤清单为空，或 21 个主文件有任何一个在 OSS 上找不到。

中止条件只看这 29 个页面。线上还有引用失效文件的旧页面，例如 2024 年的 `Widget:DisplayController`，如果也算进去，清理会永远无法执行。

不直接按文件日期判断，有两个原因：

- 旧皮肤文件不随发布重新上传，已有 61 到 151 天，会被全部删掉。
- 过去一年 `main` 的提交间隔最长 42.7 天。隔这么久再发版，上一个版本刚被替换就已“超过 30 天”。

存储上限约 2.2 GB，按 30 天内最多 85 次提交估算。

- **验收**：单测覆盖旧皮肤文件、长间隔后刚下线的版本、多版本共用的文件、失败的发布、停留在旧版本的 Widget 页面、存量文件和旧提交后执行。线上 dry-run 稳定后再改为定时运行。

### 第 4 步：全量迁移到 `apps/`

- 用脚本一次移完全部微件和独立页，只改路径和文件名，不改逻辑。对照表见第 7 节。
- `MedalList` 拆成 `MedalList` 和 `MedalShowcase`，`Shop` 拆成 `HighShop` 和 `SkinShop`。
- `utils.ts` 的拆分涉及内容调整，在移动之后单独提交。
- 测试移到模块旁边，同步修改 7.4 节的配置。
- 加入 4.3 节的架构测试和 ESLint 规则。
- 同步修改构建发现逻辑、脚手架、README、CONTRIBUTING 和引擎文档。
- **验收**：类型检查、lint、全部测试和产物测试通过，分包归属和加载量不变。scoped 样式 id 会随路径变化，不要求逐字节相同。

### 第 5 步：建立宿主层

- 实现 4.4 节的内容，迁入 `legacy-naive`、`page.css` 和 `usePageTheme`。
- 各微件改用 `mountWikiApp()`，`App.vue` 不再检查宿主环境。
- `StageMap` 的重复请求合并到 `data`，敌人链接改用 `wikiUrl()`。
- `CommunicationChannel` 的 `standalone` 拆成具体能力的 props，如是否自动播放音乐。
- **验收**：每个改动的子应用都在 `/dev` 页面实际打开，三个独立页各打开一次，独立页的敌人链接可以访问。

### 第 6 步：清单与生成

- 先由清单生成登记信息：开发路由、预渲染列表和 README 列表。
- 再由清单生成模板和独立页 HTML。实现时先用 `StageMap`、`CVList`、`StoryPlayer` 跑通开发、构建、预渲染和旧皮肤分流，再全部切换。
- 预渲染的注入位置从正则匹配改为占位注释 `<!--PRTS_SSR-->`，`BaseSkillList` 就不再需要多套一层 `div`。
- **验收**：生成的模板和 HTML 与手写版本逐个对比，只有占位方式不同。

### 第 7 步：抽取公共层

- 按 7.3 节把跨应用代码移进 `domains/`。
- 抽出 `features/list`，按 `ItemList`、`BaseSkillList`、`EnemiesListV2`、`CharList`、`EquipList` 的顺序逐个接入。
- 拆开 `shared/utils/utils.ts`：图片路径、职业表、设备判断、皮肤判断和下载分别归位。
- **验收**：跨应用引用为 0，白名单清空，产物测试通过。用现有短链接核对筛选结果。

## 7. 迁移对照

### 7.1 文件归类

| 现在                                                                             | 迁移后                          |
| -------------------------------------------------------------------------------- | ------------------------------- |
| `index.vue`，没有时用与微件同名的 `.vue`                                         | `App.vue`                       |
| `entry.ts`、`<Name>.entry.ts`                                                    | `wiki.ts`                       |
| `pages/<Name>/App.vue`                                                           | `Page.vue`                      |
| `template.html`、`index.html`                                                    | 先随目录移动，第 6 步由清单生成 |
| `components/`、`filter/`、`result/` 和根目录的组件、样式                         | `ui/`，小应用可留在根目录       |
| `store.ts`、`hash.ts`、`use*.ts`、`hooks/`                                       | `state`                         |
| `data.ts`、`source.ts`、`queries.ts`、`equipData.ts`、`resolve.ts`、`observe.ts` | `data`                          |
| `types.ts`、`consts.ts`、`filter.ts`、`filters.ts`、`sort.ts`、`query.ts`        | `model`                         |
| `utils.ts`                                                                       | 按内容拆到上面几类              |

### 7.2 需要单独处理的子应用

| 子应用                       | 处理                                                                     |
| ---------------------------- | ------------------------------------------------------------------------ |
| `MedalList`、`MedalShowcase` | 共用的类型、查询和图片组件进 `domains/medal`                             |
| `HighShop`、`SkinShop`       | 共用部分进 `domains/shop`                                                |
| `StageMap`                   | 15 个纯规则文件进 `model/`，`store`、`replay`、`runes` 进 `state/`       |
| `CommunicationChannel`       | `scene`、`flight`、`fluid` 进 `engine/`                                  |
| `SpineViewer`                | 自研代码进 `engine/`，第三方文件留在 `engine/runtime/` 并继续忽略 lint   |
| `StoryPlayer`                | `story.ts` 进 `data`，调试壳和录制器进 `debug/`                          |
| `ISEvent`                    | 有两个根组件，`ISEventFramework` 改为 `App.vue`，两个都由 `wiki.ts` 挂载 |
| `ISEvent`、`VoiceTable`      | 入口里解析页面 DOM 的代码移到 `data.ts`                                  |

以下 10 个小应用可以保持平铺，但文件名要统一：

| 子应用            | 现在的 `.ts` 文件          | 迁移后                            |
| ----------------- | -------------------------- | --------------------------------- |
| `AudioPlayerV2`   | `useAudio`、`dl`、`time`   | `state.ts`、`data.ts`、`model.ts` |
| `CVList`          | `data`、`types`            | `data.ts`、`model.ts`             |
| `ItemDemand`      | `data`                     | `data.ts`                         |
| `NpcPortrait`     | `observe`、`resolve`       | `data/`                           |
| `PenguinWidget`   | 无                         | 无                                |
| `SOExpCalc`       | `consts`、`data`、`types`  | `data.ts`、`model/`               |
| `SkinGalleryV2`   | `data`、`model`、`types`   | `data.ts`、`model/`               |
| `StoryNavigation` | `source`                   | `data.ts`                         |
| `VoiceTable`      | `consts`、`types`、`voice` | `data.ts`、`model/`               |
| `XbMapViewer`     | `consts`、`types`          | `state.ts`、`model.ts`            |

### 7.3 跨应用依赖

| 现在的引用                                     | 移到                 |
| ---------------------------------------------- | -------------------- |
| `EquipList` 引用 `CharList/assets`（2 处）     | `domains/operator`   |
| `MemoryList` 引用 `MedalList/types`（2 处）    | `domains/medal`      |
| `NpcPortrait` 与 `StoryAssetExplorer` 互相引用 | `domains/story`      |
| `StoryPlayer` 调试壳引用 `pages/StoryPlayer`   | 合并后变为应用内引用 |

### 7.4 测试

共 105 个 spec 文件和 13 个辅助文件。

| 现在                                                 | 迁移后                                                                  |
| ---------------------------------------------------- | ----------------------------------------------------------------------- |
| `tests/widgets/StoryPlayer`（57 个 spec 及辅助文件） | 50 个只测引擎的，连同辅助文件和浏览器测试页，进引擎目录。其余进应用目录 |
| `tests/widgets/` 的其余文件                          | 对应子应用的 `tests/`                                                   |
| `tests/shared/`、`tests/site/`                       | 对应模块旁边                                                            |
| `tests/build/`、`tests/fixtures/`、`tests/helpers/`  | 不动，架构测试也放在 `tests/build/`                                     |

需要同步修改的配置：

- `tsconfig.app.json` 排除 `src/**/tests/**`。
- `tsconfig.test.json` 包含这些文件，并显式设置 `"exclude": []`，否则会继承上面的排除项，测试失去类型检查。
- `eslint.config.js` 里针对 `tests/**` 的规则改为同时匹配 `src/**/tests/**`，`StoryPlayer` 的规则改用新路径。
- `vitest.config.ts` 包含 `src/**/*.spec.ts`。
- `vitest.config.storylog.ts` 和 `story-log-corpus.spec.ts` 改为从仓库根目录定位，后者现在写死了四层 `../`。

## 8. 风险

| 风险                              | 应对                                             |
| --------------------------------- | ------------------------------------------------ |
| 分包出错但构建通过                | 第 0 步就加产物测试                              |
| 宿主层或 `domains/` 拖大 `common` | 宿主层不引用 Pinia，产物测试检查 `common` 的内容 |
| 一次移动全部文件，难以审查        | 只移动不改逻辑，由脚本完成，内容调整另行提交     |
| 统一挂载改变了时序                | 特殊入口保留手写，逐个在 `/dev` 页面检查         |
| 旧提交晚于新提交部署              | 部署前检查是否仍是最新提交                       |
| 清理时误删旧皮肤文件              | 独立于日期的白名单，清单异常时中止               |
| 清理条件过严，永远不执行          | 中止条件只看仓库管理的 29 个微件                 |
| 加转义后数据被重复转义            | 上线前在 `/dev` 页面验证                         |
| 短链接失效                        | 不改 hash 格式，用现有链接做回归测试             |
| 测试移动后失去检查                | 按 7.4 节同步修改配置                            |

## 9. 已确认的决定

1. `widgets/` 和 `pages/` 合并为 `apps/`，全量迁移，不做试点和分批。
2. 小应用可以平铺，但文件名和依赖方向与大应用一样严格。
3. 线上旧文件按日期清理，期限 30 天，从退役时间算起。
4. 旧皮肤兼容的微件和文件不能删除。
5. 19 个 `/dev/ssr` 页面退役。
6. 4 个全站脚本各自单独构建。
7. 站点根目录的 `/sw.js` 继续手工部署，由 CI 提醒是否需要更新。
8. `SpineViewer` 的 `disablePatch` 参数保留。

## 10. 参照项目

| 项目                                                                                      | 借鉴                                       |
| ----------------------------------------------------------------------------------------- | ------------------------------------------ |
| [Directus](https://github.com/directus/directus/tree/main/app/src/interfaces)             | 每个目录一个模块，声明式定义，自动扫描注册 |
| [Gutenberg](https://github.com/WordPress/gutenberg/tree/trunk/packages/block-library/src) | 静态清单与运行时代码分开                   |
| [VS Code](https://github.com/microsoft/vscode/tree/main/src/vs/workbench/contrib)         | 模块内固定分层，用工具限制引用方向         |
| [Home Assistant](https://github.com/home-assistant/frontend/tree/dev/src/panels/lovelace) | 反例：手写登记表随卡片数量增长             |
| [bulletproof-react](https://github.com/alan2207/bulletproof-react/)                       | 单向依赖                                   |

## 11. 评审记录

初版经 Gemini 和 Codex 评审，意见逐条对照源码、构建结果和线上状态核实。

**采纳**：修复 `prts-design` 被吞并、`page.css` 和 `domains/` 不进 `common`、全站脚本单独构建、发布记录包含完整依赖、宿主层拆成小函数、补全测试配置。

**采纳但有修正**：

- `mountWikiApp()` 不封装 Pinia，否则会造成新的吞并。
- 清理的中止条件从全部 Widget 页面收窄到仓库管理的 29 个。
- 并发组加上 `queue: max` 和最新提交检查。
- 清单改用 `satisfies`，原来的 `defineApp` 写法在 Node 里无法加载。
- 不加载 `prts-design` 的入口名单改为实测的 8 个。
- 产物测试改为在构建之后单独运行。

**未采纳**：

- 先试点再分批迁移。改为全量迁移，靠脚本和产物测试保证安全。
- 小应用只“鼓励”统一命名。改为强制。

## 12. 实施记录

### 12.1 与原计划不同的地方

- **等待皮肤样式的写法**：原计划照搬 `CVList`，实施中发现它在非 Arknights 皮肤上不起作用，改用数组形式，见 4.4 节。
- **职业表拆成两个文件**：`professions.ts` 较大，只要职业名的微件引用小的 `professionNames.ts`。合在一个文件里时，体积测试查出 3 个微件变大。
- **ESLint 只管跨层和跨应用**：应用内部的 `ui`、`state` 等职责由架构测试检查。
- **存量违规全部清零**：架构测试没有白名单。

### 12.2 结果

| 指标（36 个入口合计，gzip） | 迁移前  | 迁移后  |
| --------------------------- | ------- | ------- |
| 首屏 JS                     | 4599 KB | 4444 KB |
| 文件请求                    | 258     | 293     |

口径与 5.2 节略有不同：这里是完整构建，包含单独构建的 `sentry`。

用迁移前后的两份产物替换线上页面里的资源，在 Chromium 里逐个打开 29 个微件和 3 个独立页，比较节点、文字位置和计算样式。覆盖 Arknights 皮肤的宽屏、390px 和夜间模式，Vector 2022 宽屏，以及 Minerva 390px。看得见的变化只有：

- `CVList` 在 Vector 和 Minerva 上样式恢复正常。
- `StageMap` 独立页的敌人链接指向 `https://prts.wiki/w/…`，不再 404。
- `ItemList`、`BaseSkillList` 窄屏下筛选标签的间距从 10px 变为 12px，与其他列表一致。

`CharList`、`HrCalculator`、`EnemiesListV2`、`ItemList` 在 Vector 和 Minerva 上加载的仍是改版前的旧文件，没有变化。

### 12.3 需要手工完成

- 删除线上 19 个 `/dev/ssr` 页面。
- 在 `/dev` 页面用含引号和 `&` 的参数检查 `ItemDemand`、`SpineViewer`、`XbMapViewer`。
- 首次发布会登记存量文件，30 天内 prune 不会删除它们。运行前先看 dry-run 的结果。
