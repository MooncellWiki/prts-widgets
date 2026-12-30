# PRTS Widgets

## 推荐开发环境配置

- [VS Code](https://code.visualstudio.com/) + [Volar](https://marketplace.visualstudio.com/items?itemName=Vue.volar)

## 子应用列表

会逐步迁移一些没人会去搜，而且需要复杂 lua/smw 查询的模板过来

- 签名生成 [Widget:ArkSign/dev](https://prts.wiki/w/Widget:ArkSign/dev)
- 干员一览 [Widget:CharList/dev](https://prts.wiki/w/Widget:CharList/dev)
- 配音一览 [Widget:CVList/dev](https://prts.wiki/w/Widget:CVList/dev)
- 敌人一览 [Widget:EnemiesListV2/dev](https://prts.wiki/w/Widget:EnemiesListV2/dev)
- 模组一览 [Widget:EquipList/dev](https://prts.wiki/w/Widget:EquipList/dev)
- 抽卡模拟器 [Widget:GachaSimulatorV2/dev](https://prts.wiki/w/Widget:GachaSimulatorV2/dev)
- 公招计算 [Widget:HrCalculator/dev](https://prts.wiki/w/Widget:HrCalculator/dev)
- 不期而遇事件 [Widget:ISEvent/dev](https://prts.wiki/w/Widget:ISEvent/dev)
- 材料需求 [Widget:ItemDemand/dev](https://prts.wiki/w/Widget:ItemDemand/dev)
- 蚀刻章（光荣之路）[Widget:MedalList/dev](https://prts.wiki/w/Widget:MedalList/dev)
- 蚀刻章展示 [Widget:MedalShowcase/dev](https://prts.wiki/w/Widget:MedalShowcase/dev)
- 干员密录一览 [Widget:MemoryList/dev](https://prts.wiki/w/Widget:MemoryList/dev)
- 企鹅数据小组件 [Widget:PenguinWidget/dev](https://prts.wiki/w/Widget:PenguinWidget/dev)
- Spine [Widget:SpineViewer/dev](https://prts.wiki/w/Widget:SpineViewer/dev)
- 语音表格 [Widget:VoiceTable/dev](https://prts.wiki/w/Widget:VoiceTable/dev)
- 生息演算地图 [Widget:XbMapViewer/dev](https://prts.wiki/w/Widget:XbMapViewer/dev)
- 特勤经验表 [Widget:SOExpCalc/dev](https://prts.wiki/w/Widget:SOExpCalc/dev)
- AudioPlayerV2 [Widget:AudioPlayerV2/dev](https://prts.wiki/w/Widget:AudioPlayerV2/dev)
- 道具一览 [Widget:ItemList/dev](https://prts.wiki/w/Widget:ItemList/dev)
- 剧情播放器 [Widget:StoryPlayer/dev](https://prts.wiki/w/Widget:StoryPlayer/dev)
- 剧情导航 [Widget:StoryNavigation/dev](https://prts.wiki/w/Widget:StoryNavigation/dev)（默认定位当前页面，可用 `page=TW-ST-1 老栎树下/NBT` 指定剧情页）
- 剧情资源概览 [Widget:StoryAssetExplorer/dev](https://prts.wiki/w/Widget:StoryAssetExplorer/dev)
- 时装商店 [Widget:SkinShop/dev](https://prts.wiki/w/Widget:SkinShop/dev)
- 时装回廊 [Widget:SkinGalleryV2/dev](https://prts.wiki/w/Widget:SkinGalleryV2/dev)
- 高级凭证区 [Widget:HighShop/dev](https://prts.wiki/w/Widget:HighShop/dev)
- 泰拉人名录剧情立绘 [Widget:NpcPortrait/dev](https://prts.wiki/w/Widget:NpcPortrait/dev)
- 后勤技能一览 [Widget:BaseSkillList/dev](https://prts.wiki/w/Widget:BaseSkillList/dev)
- 关卡地图 [Widget:StageMap/dev](https://prts.wiki/w/Widget:StageMap/dev)
- 罗德岛动态频道 [Widget:CommunicationChannel/dev](https://prts.wiki/w/Widget:CommunicationChannel/dev)

## 罗德岛动态频道

Wiki 使用 `{{#widget:CommunicationChannel}}`。读取 WeedySecret 归档的 `https://weedy.prts.wiki/communication_channel/index.json` 和同目录的图片、音乐。官方 CDN 会拒绝其他网站引用，因此不能直接使用官方媒体地址。列表每批显示 20 条，详情复用列表数据。保留原帖中的干员点赞名单，不访问游戏账号、不写入点赞或已读记录。官方已删除的帖文只保存在归档的 `history` 中，不显示。

运行 `pnpm dev` 后打开独立页 `/pages/CommunicationChannel.html`，追加 `?still` 切换至静态背景。使用 `WEEDY_BACKUP_DIR=/path/to/WeedySecret/backup pnpm dev` 可预览本地导出的归档。

频道图标、背景模型、字体和 BGM 位于 `src/widgets/CommunicationChannel/assets`，由 Vite 随页面打包。独立页面尝试播放背景音乐，浏览器限制自动播放时会在第一次点击页面后重试。Wiki 内默认静音。将鼠标移到右上角或用 Tab 键聚焦可以开关背景音乐。媒体文件的权利归原权利人所有，字体许可文件见资源目录。

## 独立页面

### 开发与调试

运行 `pnpm dev`，按终端实际端口打开对应独立页：

```text
/pages/StoryPlayer.html?path=obt/main/level_main_00-01_beg.txt
/pages/StageMap.html?levelId=Obt/Main/level_main_01-07&stageId=main_01-07
/pages/CommunicationChannel.html
```

- **剧情播放器**：`path` 相对 `gamedata/latest/story`；也可用 `url` 传完整 HTTP(S) 地址，优先于 `path`。在同一地址后加 `&debug&line=9`，开启调试工具栏、原始脚本、行号跳转和 `window.__storyRec` 抓帧器。调试模式仅在 dev 可用，生产构建不包含调试代码。
- **关卡地图**：`levelId` 为 `stage_table` 中的关卡路径（大小写随意），`stageId` 可选（带 `#f#` 时默认选突袭，关卡文件取不到时用于回退预览图），`theme` 可选 `dark` / `light`（默认跟随系统）。

要预览本地产物，使用本地 base 构建，避免请求默认配置中的线上 OSS 资源：

```bash
pnpm exec vite build --base=/ --outDir dist-preview
pnpm exec vite preview --base=/ --outDir dist-preview
```

打开预览地址下的同一路径。生产字体有跨源限制，本地预览可能退回系统字体；字体效果使用 `pnpm dev` 的代理检查。

### 接入独立页模式

以 StoryPlayer 为例：

1. 在 `src/pages/<Name>/index.html` 创建 HTML 壳，包含 viewport、挂载节点及 `./main.ts` 入口。
2. 在 `src/pages/<Name>/main.ts` 创建入口，导入 `@mooncellwiki/prts-design-css/standalone.css` 和 `../shared/page.css`，页面 `body` 加 `ak-scope`。
3. 在 `src/pages/<Name>/App.vue` 编写 Vue 页面壳，调用 `usePageTheme()`，负责取数、加载与错误状态，通过 props 挂载 `src/widgets/` 中的共享组件。跨源数据接口须支持 CORS。
4. Wiki 微件的 `template.html` 与 `entry.ts` 内聚在 `src/widgets/<Name>/`（多微件目录使用 `<Name>.template.html` 与 `<Name>.entry.ts`），构建时自动产出到 `dist/templates/<Name>.html`。独立页的 `index.html`、`main.ts` 与 `App.vue` 内聚在 `src/pages/<Name>/`，Vite 自动收集并在 `pnpm dev` 映射到 `/pages/<Name>.html`、在 `pnpm build` 后产出到 `dist/pages/<Name>.html`。

参考 [StoryPlayer 入口](src/pages/StoryPlayer/main.ts) 和 [页面壳](src/pages/StoryPlayer/App.vue)。

## 贡献代码

[CONTRIBUTING.md](CONTRIBUTING.md)

## 全站脚本

`src/site/` 下是几个不对应 `Widget:` 页面的全站脚本，由站内按固定文件名引用，所以
产物不带 hash（见 `build/fixed-entries.ts` 的 `FIXED_ENTRIES`）：

| 入口                         | 产物                   | 引用位置               | 作用                                            |
| ---------------------------- | ---------------------- | ---------------------- | ----------------------------------------------- |
| `sentry.ts`                  | `sentry.js`            | `<head>`               | 前端错误上报                                    |
| `DisplayController/index.ts` | `DisplayController.js` | `<head>`               | 森空岛内嵌浏览器的显示调整                      |
| `Tooltip/index.ts`           | `Tooltip.js`           | `<head>`               | 全站 tippy（`tippy6`）+ `.mc-tooltips` 自动挂载 |
| `sw.ts`                      | `sw.js`                | wiki 根目录的 `/sw.js` | Service Worker                                  |

这些产物必须自包含（不 import 任何带 hash 的 chunk）：站内引用的是固定 URL，CDN 和浏览器
会缓存旧版，而退役的文件会被 `prune` 清理掉，一旦它们依赖了
带 hash 的 chunk，缓存里的旧产物就会指向已经被删掉的文件。反过来，带 hash 的 chunk 也不能 import 它们，否则
固定入口更新后导出对不上，旧页面会白屏。两个方向都由 `isolateFixedEntries` 插件在构建时检查
（覆盖构建器记录的同次构建 chunk 依赖、指向发布目录的显式 URL 引用及误被并入的固定入口源码；通过变量或常量间接传入
`import()` 的 URL、运行时拼接的动态 URL 及 `@vite-ignore` 可能未被构建器记录而漏检），违反时构建失败。

它们不参加主构建，由 `scripts/build-site.ts` 逐个单独构建（配置见 `build/vite.site.ts`），`pnpm build` 会在
主构建之后自动执行。用到的代码直接打进自己的文件，所以可以放心引用 `src/shared`、`src/hosts` 里的代码。

`sw.js` 例外：Service Worker 只能放在站点根目录，`https://prts.wiki/sw.js` 由维护者手工部署。每次发布后 CI 会拿它和
本次构建比较，不同时给出警告（不影响发布），这时把 OSS 上的 `sw.js` 复制到站点根目录即可。

## 发布

> [!WARNING]
> 发布和清理只由 GitHub Actions 执行，不要在本地运行 `upload` / `update` / `prune`：文件名里的 hash 一变，
> 其他线上页面就可能引用到不存在的文件。

PR 合并进 `main` 后，`upload.yml` 依次：

1. 确认自己还是 `main` 的最新提交，不是就跳过（GitHub 不保证排队的任务按顺序执行）。
2. 构建并上传带 hash 的文件，在 OSS 的 `releases/` 里写下一份 `pending` 的发布记录，再上传固定文件名的入口和独立页。
3. 逐个更新 `Widget:` 页面，全部成功后把记录改成 `committed`。

旧文件由 `prune.yml` 清理，手动触发，默认只列出不删除。一个文件**退役满 30 天**才会删：从包含它的最后一个版本被替换那天算起，
和文件本身的日期无关。下面这些不管多旧都保留：

- 当前版本的文件；
- 旧皮肤兼容用的文件（`build/legacy-skin-gate`）；
- `Widget:` 页面正在引用的文件，以及它们会动态加载的文件。

读不到发布记录、读不到 `Widget:` 页面或旧皮肤文件缺失时直接中止，一个都不删。规则见 `scripts/deploy/prune-plan.ts`。

## License

MIT
