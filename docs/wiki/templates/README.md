# 高调用量模板的皮肤适配

一段 CSS，贴到 [`MediaWiki:Arknights.css`](https://prts.wiki/w/MediaWiki:Arknights.css) 就能统一调用量超过 500 的模板的边距、宽度、字号和窄屏排版。**不用改任何模板源码**，只影响 Arknights 皮肤，Vector 等其他皮肤不变。

| 文件                                                   | 用途                                                 |
| ------------------------------------------------------ | ---------------------------------------------------- |
| [`arknights-templates.css`](./arknights-templates.css) | 要贴到 wiki 的样式，全部内容                         |
| [`usage.md`](./usage.md)                               | 101 个模板的调用量、现状问题、对应组件、由哪一段处理 |
| [`count-usage.mjs`](./count-usage.mjs)                 | 重新统计调用量的脚本，只读公开 API                   |

## 怎么贴

需要能编辑 `MediaWiki:` 命名空间的权限（界面管理员）。

1. 打开 `MediaWiki:Arknights.css`，把 `arknights-templates.css` 的全部内容贴到文件末尾。首行 `layout:begin template-modules` 和末行 `layout:end template-modules` 一起贴，回退时靠它们定位。
2. 保存后按下面「看哪些页面」逐页核对，网址后加 `?useskin=arknights`。
3. 样式有缓存，没变化时等几分钟再强制刷新。

想先试再贴：在浏览器里用 Stylus 之类的扩展，对 `prts.wiki` 加上这段 CSS，只有自己能看到。

**不要贴进模板的 `styles.css`。** TemplateStyles 会过滤掉 `margin`、`font-size` 里的 `var()`，也不认 `:has()` 和 `:is()`，规则会整条失效。

**回退**：删掉 `layout:begin template-modules` 到 `layout:end template-modules` 之间的内容，或者直接撤销那次编辑。没有别的页面要还原。

## 想调整时改哪里

第 0 段是全部模块的配置，改这几个变量就行：

| 变量                 | 默认值               | 作用                                            |
| -------------------- | -------------------- | ----------------------------------------------- |
| `--prts-module-w`    | `100%`               | 信息表宽度。觉得太宽可以改成 `825px`            |
| `--prts-module-gap`  | `--ak-space-4`，16px | 信息表、敌方情报、Navbox、上一个 / 下一个的间距 |
| `--prts-count-fs`    | `--ak-fs-sm`，14px   | 道具图标上的数量                                |
| `--prts-count-fs-lg` | `--ak-fs-h4`，17px   | 材料消耗里的大号数量                            |

只想让某一个模板例外，给它的类单独设变量：

```css
.skin-arknights .mw-parser-output .itemInfo {
  --prts-module-w: 700px;
}
```

## 改了什么

截图是把线上页面的 HTML 和图片放进本地的 Arknights 皮肤里渲染的，不是线上实拍。

### 信息表宽度和间距（第 1、2 段）

原来有 500、567、600、700、800、825、1000px 七种宽度，同一页里右边缘有好几条。现在都和标题、提示框、Navbox 对齐，上下间距都是 16px。

![1280px 宽的关卡页，改前改后](./images/stage-1280.webp)

涉及模板：普通关卡信息、突袭关卡信息、关卡装置、关卡模组任务、IngameStory、敌人信息/common2、敌人信息/levelcontent、道具信息、家具信息、装置信息、装置技能、装置出场关卡、收藏品/common、Navbox、剧情跳转。干员页里同样写法的表（天赋、属性、潜能等）也会一起对齐，否则同一页里又会出现两种宽度。

### 敌方情报（第 5 段）

16 列的表头不再一字一行，排序箭头移到文字下面，「普通」不再折行。放不下时在表内横滑，名称列留在左侧。整表标题靠左，手机上不再是一条空的深色条。

![1280px 宽的敌方情报，改前改后](./images/enemy-table-1280.webp)

![390px 宽的敌方情报，改前改后](./images/enemy-table-390.webp)

### 上一个 / 下一个（第 6 段）

Navigator/item 和 Navigator/enemy 原来在手机上整条隐藏，道具页和敌人页没法翻页。现在改成跟正文一样宽的三栏，手机上也显示。灰底加深了一档，白字对比度从 3.9:1 提到 6:1。

![390px 宽的敌人页，改前改后](./images/enemy-390.webp)

### 手机上的表格（第 7、8 段）

单元格内边距收到 4px，多列表头用 12px。装置信息的 8 列属性不再一字一行，装置技能的「初始 / 消耗 / 持续」不再竖排。

![390px 宽的装置页，改前改后](./images/device-390.webp)

### 字号、字体、标签（第 3、4 段）

- 道具数量的 `10pt`、`13pt`、`smaller` 归到 14 / 17 / 12px；编队单位的 `6pt`（8px）提到 10px。
- 敌人编号的 `monospace` 换成设计系统的标签字体。
- 关卡内剧情的行高从写死的 40px 改成正文行高。
- 掉落标签、技能类型、收藏品角标、活动标签的 2 / 3 / 20px 圆角统一成直角。

## 看哪些页面

这些页面合起来用到了 101 个模板里的 98 个，剩下的寻访信息、Ads/normal、Ads/mobile 没有可见输出。

| 页面                                                                                                                     | 重点看                                                     | 段号       |
| ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- | ---------- |
| [1-7 暴君](https://prts.wiki/w/1-7_暴君?useskin=arknights)、[1-12 代价](https://prts.wiki/w/1-12_代价?useskin=arknights) | 关卡信息、敌方情报、模组任务、关卡内剧情、装置、支援干员表 | 1–5、7、8  |
| [CE-6 实验原件押运](https://prts.wiki/w/CE-6_实验原件押运?useskin=arknights)                                             | 关卡导航展开后在手机上不撑宽页面                           | 2、8       |
| [源石虫](https://prts.wiki/w/源石虫?useskin=arknights)、[爱国者](https://prts.wiki/w/爱国者?useskin=arknights)           | 上一个 / 下一个、敌人信息表、级别卡片                      | 1、3、6、8 |
| [源岩](https://prts.wiki/w/源岩?useskin=arknights)、[提纯源岩](https://prts.wiki/w/提纯源岩?useskin=arknights)           | 上一个 / 下一个、道具信息、图标数量                        | 1、3、6    |
| [大号货架](https://prts.wiki/w/大号货架?useskin=arknights)                                                               | 家具信息                                                   | 1、8       |
| [盾卫](https://prts.wiki/w/盾卫?useskin=arknights)                                                                       | 装置信息、装置技能、出场关卡                               | 1、4、7、8 |
| [国王的新枪](https://prts.wiki/w/国王的新枪?useskin=arknights)                                                           | 收藏品表、角标                                             | 1、4、8    |
| [陈](https://prts.wiki/w/陈?useskin=arknights)、[阿米娅](https://prts.wiki/w/阿米娅?useskin=arknights)                   | 干员页各表右边缘对齐                                       | 1、7、8    |
| [0-1 坍塌/BEG](https://prts.wiki/w/0-1_坍塌/BEG?useskin=arknights)                                                       | 剧情页应该没有变化                                         | 无         |

## 验证情况

用皮肤仓库编译出的样式、线上的 `MediaWiki:Common.css` 和 `MediaWiki:Arknights.css`、上面这些页面的线上 HTML 在 Chromium 里渲染：

- 亮色看了 360、390、768、1120、1280、1440px，除干员页外都没有横向撑宽页面。暗色看了 390 和 1280px。
- 干员页在本地会被干员立绘的画布撑宽，改前改后一样。那是没有运行小部件脚本造成的，线上不一定有。

还没有在线上验证：

- 折叠、排序、Navbox 折叠是照着核心脚本的结果模拟的，小部件（材料掉落、剧情导航、模型）没有运行。
- 只在 Chromium 里看过。`text-wrap-style: balance` 在旧浏览器上不生效，只影响表头折行是否匀称。

## 会顺带影响到的地方

宽度规则认的是行内写法 `width:min(…)`、`max-width:800px`、`max-width:1000px`。条目里手写同样样式的 `wikitable` 也会变成正文宽。单元格里的嵌套表、浮动表、首页 `.mp` 和 `.ak-not-prose` 里的表不受影响。某个表要保留原宽，在它的 `style` 里加 `--prts-module-w:600px` 就行。

## 以后可以改的模板源码

不做也不影响上面的效果，等模板本来就要改时顺手处理：

- **敌方情报**：prts-design 的关卡页设计稿把 16 列并成 13 列，窄屏改成一个敌人一张卡。这要改模板结构，只靠 CSS 做不到。
- **Navigator/item、Navigator/enemy**：去掉行内的定位和宽度，只留类名，第 6 段的 `!important` 就能去掉。
- **信息表**：删掉行内的 `width:min(…)`，改用一个公共类，第 1 段就不用再匹配行内写法。
