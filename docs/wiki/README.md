# wiki 页面的样式改进方案

小部件的样式在这个仓库里，合并发布后就生效。首页和模板的样式在 prts.wiki 的页面上，仓库改不到，所以把方案和可以直接粘贴的内容放在这里，由有权限的编辑贴过去。

| 改哪里                | 贴到哪个 wiki 页面                                                                  | 需要的权限    | 看哪份文档                                   |
| --------------------- | ----------------------------------------------------------------------------------- | ------------- | -------------------------------------------- |
| 调用量超过 500 的模板 | [`MediaWiki:Arknights.css`](https://prts.wiki/w/MediaWiki:Arknights.css) 末尾       | 界面管理员    | [templates/README.md](./templates/README.md) |
| 首页                  | [`微件:Mpstyle/newskin`](https://prts.wiki/w/微件:Mpstyle/newskin) 的 `</style>` 前 | `editwidgets` | [home/README.md](./home/README.md)           |
| 干员一览等一览页      | 不用改。页面上只有提示框（Cbox2，已是设计系统组件）和小部件，版面由小部件负责       | 无            | 小部件的 PR                                  |

模板和首页两份互不依赖，可以只贴一份，也可以分开贴，对应的文件也在两个 PR 里。每份文档都写了怎么先试再贴、看哪些页面、怎么回退。

## 统一规则

小部件、首页和模板用同一套规则，数值都来自 [PRTS Design](https://github.com/MooncellWiki/prts-design) 的令牌（`--ak-*`），Arknights 皮肤已经加载，皮肤样式和微件里可以直接用。模板自己的 `styles.css` 不行：TemplateStyles 会过滤掉 `margin`、`font-size` 里的 `var()`。

### 边距

- `margin`、`padding`、`gap` 用 `--ak-space-1`（4px）到 `--ak-space-24`（96px），不写零散的像素值。
- 同类模块之间 16px（`--ak-space-4`），大区块之间用 `--ak-space-section`（桌面 32px，手机 24px）。
- 页面两侧的留白只由皮肤给。模块和小部件的最外层不再写左右外边距和最大宽度，否则会叠成双份，右边缘也对不齐。

### 字号和字体

| 用在哪           | 字号                                         | 字体                                                      |
| ---------------- | -------------------------------------------- | --------------------------------------------------------- |
| 正文             | `--ak-fs-body`（16px）、`--ak-fs-sm`（14px） | `--ak-font-body`                                          |
| 辅助说明、表头   | `--ak-fs-xs`（12px）                         | `--ak-font-body`                                          |
| 标题             | `--ak-fs-h1` 到 `--ak-fs-h4`，手机自动变小   | `--ak-font-body`                                          |
| 编号、英文小标签 | 跟所在位置                                   | `--ak-font-label`                                         |
| 表格和计数的数字 | 跟所在位置                                   | `--ak-font-body`，加 `font-variant-numeric: tabular-nums` |

中文不小于 12px。不用 `pt`、`smaller`，不直接写字体名。

### 模块配置

- 能用设计系统组件的直接用组件，例如提示框 `.ak-cbox`、道具图标 `.ak-item`、标签 `.ak-tag`。
- 要成批调整的数值写成变量，放在样式最前面，以后只改那一处。模板那份的变量表见 [templates/README.md](./templates/README.md#想调整时改哪里)。
- 小部件的公共分档在 `src/utils/useWidgetLayout.ts`，naive-ui 的公共主题在 `src/utils/theme.ts`，约定写在 [CONTRIBUTING.md](../../CONTRIBUTING.md#样式约定)。

### 响应式

| 范围             | 断点                                      | 用在哪                      |
| ---------------- | ----------------------------------------- | --------------------------- |
| 手机             | `@media (max-width: 639px)`               | 首页、模板、弹层            |
| 平板及以下       | `@media (max-width: 1119px)`              | 首页、模板、弹层            |
| 按容器自己的宽度 | 小于 640px 紧凑，小于 1000px 表格换成卡片 | 小部件（`useWidgetLayout`） |

360px 宽时页面不能横向滚动；宽表在自己的框里横滑，不撑宽整页。

## 建议的顺序

1. 合并并发布小部件的几个 PR。
2. 贴模板那份 CSS。它影响的页面最多，也最容易回退。
3. 贴首页那份 CSS，再把同样的改动合进 prts-design，免得下次生成微件时被覆盖。
