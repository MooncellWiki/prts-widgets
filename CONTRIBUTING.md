# 贡献指南

## 前置条件

- 有编辑 Widget 的权限（如果你希望加新的 Widget）

## AI 使用规范

使用 AI 工具（包括 ChatGPT、Claude、Copilot 等大语言模型及编码 Agent）为本项目做贡献时，请遵守以下规范：

- **请说明 AI 使用情况**，以减轻维护者的评审负担。
- **你对所有由 AI 协助或自动创建的 Issue 和 PR 负全部责任**。
- **低质量或未经人工审查的 AI 内容会被直接关闭**。
- **反复提交低质量（slop）PR 的贡献者将被直接封禁，恕不另行警告**。若承诺按照本规范继续贡献，可联系维护者申请解除封禁。

我们鼓励使用 AI 工具辅助开发（包括借助 AI 工具准备或创建 PR），但所有贡献在提交前都必须经过贡献者本人的充分审查与测试（包括 `pnpm test`、`pnpm lint` 及实际页面效果验证）。AI 生成的代码应当被完全理解、验证，并调整至符合本项目的代码与样式规范。

## 项目配置

1. fork 这个仓库，clone 到本地，并从 main 创建一个新的分支

   ```bash
   git checkout -b <WidgetName>
   ```

2. 安装项目依赖

   项目使用 [pnpm](https://pnpm.io/) 管理项目依赖，请使用 [pnpm](https://pnpm.io/) 安装本项目。

   ```bash
   pnpm install
   ```

3. 创建新应用

   ```bash
   pnpm run create <WidgetName> <username> <password>
   ```

   它会生成 `src/apps/<WidgetName>/`，并在 Wiki 上建好 `Widget:<WidgetName>` 及其 `/doc`、`/dev` 页面。

4. 把 `manifest.ts` 里的 `title` 改成中文名，再运行 `pnpm readme` 更新 [README.md](README.md) 中的子应用列表

## 目录结构

```
src/
  apps/<Name>/     # 子应用：一个功能，可以同时放在 Wiki 页面和独立页里
  site/            # 全站脚本，站内按固定文件名引用
  hosts/           # 宿主环境的适配：wiki/ 是 Wiki 页面，page/ 是独立页
  features/        # 多个子应用共用的交互，如列表的筛选和分页
  domains/         # 游戏知识：干员、蚀刻章、商店、剧情
  engines/         # 不依赖 Vue 和 Wiki 的运行时，如剧情引擎
  shared/          # 与游戏、宿主都无关的基础代码
build/             # 读清单，生成入口、模板和 HTML
scripts/           # 脚手架与发布
tests/             # 构建、产物和跨应用的测试，其余测试放在模块旁边的 tests/ 里
```

只能从上往下引用，子应用之间不能互相引用：

| 层         | 可以引用                                            |
| ---------- | --------------------------------------------------- |
| `apps`     | `features`、`domains`、`engines`、`hosts`、`shared` |
| `site`     | `hosts`、`shared`                                   |
| `features` | `domains`、`engines`、`shared`                      |
| `domains`  | `engines`、`shared`                                 |
| `hosts`    | `shared`                                            |
| `engines`  | `shared`                                            |

### 子应用

```
src/apps/<Name>/
  manifest.ts      # 必有：清单
  App.vue          # 必有：根组件
  wiki.ts          # Wiki 页面的入口：读页面参数并挂载
  page.ts          # 独立页的入口
  Page.vue         # 独立页的根组件：读 URL 参数，处理加载和错误状态
  ui/              # 其余组件和样式
  state.ts         # store、use*、短链接 hash
  data.ts          # 请求接口或读取页面 DOM，并解析
  engine.ts        # 画布、音频、WebGL，不能引用 Vue
  model.ts         # 类型、常量、纯规则，不能引用 Vue、发请求或访问 DOM
  assets/  tests/
```

- 目录名就是 Wiki 上的微件名，一个目录对应一个 `Widget:<Name>`。
- `state`、`data`、`engine`、`model` 按需要建。内容多了改成同名目录（`data.ts` 换成 `data/`），两者不能并存。
- 引用方向是 `ui → state → data / engine → model`，可以跳过中间层，不能反过来，`data` 和 `engine` 也不能互相引用。
- 代码文件不超过 8 个时，组件可以直接放在根目录。
- 文件名要写明内容，不用 `utils`、`common`、`helpers`。
- 第二个子应用也要用的代码，移到 `features/`（交互）、`domains/`（游戏知识）或 `shared/`。

这些规则由 `tests/build/architecture.spec.ts` 检查，跨层和跨应用的引用在编辑器里也会由 ESLint 报错。

### 清单

`manifest.ts` 是登记子应用的唯一地方，Wiki 模板、独立页 HTML、开发地址、骨架屏预渲染和 README 列表都由它生成，
不需要手写模板。字段说明见 [src/hosts/manifest.ts](src/hosts/manifest.ts)。

- 构建脚本用 Node 直接读它，所以只能写静态数据，`import` 只能用 `import type`。
- 模板参数写在 `params` 里会自动转义。结构特殊、要用 `markup` 手写时，每个参数都要自己加 `|escape:'html'`。

### 挂载

- **Wiki 页面**用 `mountWikiApp()`，它会等皮肤样式加载好再挂载。需要 Pinia 时通过 `plugins` 传入 `createStores()`。
- **独立页**用 `mountPageApp()`。
- 组件里不要判断自己在 Wiki 还是独立页。站内链接用 `useHost().wikiUrl()`，其他差异由 `Page.vue` 通过 props 传入。

### 分包

分包表在 `vite.config.ts` 的 `CHUNKS`，自上而下优先级递减。每一组会带走自己的依赖，所以被依赖的一方必须排在前面。
**排错了构建不会报错**，只会让很多微件多加载一整个组件库，改动后要运行 `pnpm build` 和 `pnpm test:dist`。

`tests/bundle/budgets.ts` 是每个入口的体积和文件数上限。确实需要增加时直接改数字，并在 PR 里说明原因。

## 独立页开发

独立页的开发、调试和接入步骤见 [README](README.md#独立页面)。

## 在 Wiki 页面里调试

运行 `pnpm dev`，打开 `https://prts.wiki/w/Widget:<WidgetName>/dev`。

`/dev` 页面按当前页面 URL 的 `vitePort` 参数连接本地 Vite，如 `?vitePort=8082`（已有查询参数时
用 `&vitePort=8082`），不带参数时连 `http://localhost:8080`。8080 被占用时 Vite 会自动换端口，
终端会列出带上实际端口的全部调试链接；同时开多个实例时各自用各自的链接即可。
加载失败的原因见控制台。旧的 `/src/entries/<Name>.ts` 与 `/src/entries/widgets/<Name>.ts` 加载 URL 由本地 Vite 插件兼容，新生成的片段使用 `/widgets/<Name>.ts`。

`/dev` 页面里加载 Vite 的片段由 `scripts/dev/widget.ts` 生成，新建应用时自动带上。
改了片段，或者还有页面写死端口时，运行：

```bash
pnpm exec tsx scripts/dev/sync.ts --dry-run  # 只列出会改哪些页面
pnpm exec tsx scripts/dev/sync.ts <username> <password>
```

它只替换页面里加载 Vite 的 `<script>`，根节点和 noinclude 里的测试数据不动；认不出的页面会跳过并列出来。

## 样式约定

小部件按 [PRTS Design](https://github.com/MooncellWiki/prts-design) 排版，颜色、字体、字号与间距使用设计系统令牌（`--ak-*`），组件优先使用 `@mooncellwiki/prts-design-vue`。

- **间距**：`margin` / `padding` / `gap` 命中设计系统已有间距令牌时统一使用对应变量（`--ak-space-1`–`6`、`8`、`10`、`12`、`16`、`20`、`24`，分别对应 `4 / 8 / 12 / 16 / 20 / 24 / 32 / 40 / 48 / 64 / 80 / 96px`），区块间距使用 `--ak-space-section`；没有对应令牌的局部微调数值（如 `2px`、`6px`、`10px`、`28px`）可直接保留像素字面量。
  小部件根节点不自带外边距、左右内边距和最大宽度：页面正文两侧留白由宿主皮肤提供，重复设置会导致留白叠加。
- **字号**：使用 `--ak-fs-*`（正文 `--ak-fs-body` / `--ak-fs-sm`，辅助文字 `--ak-fs-xs`）。中文原则上不小于 12px；确需更小字号时写成 `max(10px, var(--ak-fs-cjk-min))`（或 `max(11px, var(--ak-fs-cjk-min))`），低分屏下自动抬升至 12px，高分屏保持原字号。
- **字体**：正文、表格与计数用 `--ak-font-body`（对齐数字加 `font-variant-numeric: tabular-nums`），拉丁标签用 `--ak-font-label`，路径与代码用 `--ak-font-mono`，避免硬编码字体名。
- **响应式**：小部件可能嵌在整页正文、侧栏展开后的窄栏或子容器中，应按小部件根节点自身的 `border-box` 宽度分档（`< 640px` 手机紧凑排布、`< 1000px` 宽表切换卡片；挂载前与外壳预渲染默认按最宽排布，即初始宽度 `+Infinity`），不以视口宽度替代内容区宽度。
  仅弹窗、抽屉、独立页等跟随视口的场景使用媒体查询，断点与设计系统保持一致：`@media (max-width: 639px)` 与 `@media (max-width: 1119px)`。360px 窄屏下不能产生整页横向滚动。
- **组件**：新建或重构小部件时使用 `@mooncellwiki/prts-design-vue` 与 PRTS Design 令牌，不再引入新的 `naive-ui` 依赖。

## 测试

```bash
pnpm test        # 单元测试，CI 也跑这一条
pnpm lint        # ESLint
pnpm test:dist   # 检查构建产物（分包、体积上限、样式隔离），要先 pnpm build
```

## 多皮肤样式隔离约定

微件需要同时在 Arknights、Vector 2022、旧版 Vector 与 Minerva 皮肤中渲染。设计系统的通用宿主隔离由 `prts-design`（线上经 `skins.arknights.components` 分发）统一承担，微件侧只需遵守三条约定：

1. **根节点边界**：接入 PRTS Design 的微件根节点使用 `<AkScope class="... ak-not-prose" :theme="scopeTheme">`（`useHostTheme()`）；刻意混用 `.wikitable` 或宿主正文排版的微件（如 `HighShop`）不要盲目加 `ak-not-prose`。
2. **带类 `<p>` 字号写标签限定**：Minerva 的 `mobile.init.styles` 使用 `.mf-font-size-clientpref-* .content p`（特指度 `0,2,1`）覆盖段落字号。`scope.css` 会兜底无 class 的裸 `<p>`，组件在 `<style scoped>` 中给带 class 的 `<p>` 定字号时应写 `p.xxx { font-size: ... }`（编译后 `0,2,1`），非正文段落文案可直接用 `<div>` / `<span>`。
3. **表格与图片局部布局**：自带外层滚动容器的数据表（`.ak-table`）保持原生 `display: table`，不要依赖宿主窄屏 `display: block`；图片若需要消除基线空隙显式写 `display: block`，像素级画布（如签名导出）需显式固定 `vertical-align` 与像素尺寸。

### 剧情日志全语料回归（可选）

`src/engines/story-player/tests/story-log-corpus.spec.ts` 会把全部剧情脚本跑一遍 Log All 分析，并与
`src/engines/story-player/tests/helpers/storyOracle.ts` 里的独立解释器逐条选择路径对拍。它依赖游戏
文本语料，默认在仓库同级目录找：

```
../torappu/storage/asset/gamedata/latest/story
```

语料放在别处时用环境变量指定，跑起来约一分钟：

```bash
STORY_CORPUS_ROOT=/path/to/story pnpm test:story-log
```

语料目录不存在时该测试整组跳过，所以它不进 CI，改动
`src/engines/story-player/log/` 时请在本地跑一次。
