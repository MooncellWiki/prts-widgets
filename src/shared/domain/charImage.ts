import { getImagePath } from "../utils/utils";

import { TORAPPU_ENDPOINT } from "./consts";

// 一页几十上百处要同一批图，md5 只算一次
const cache = new Map<string, string>();
export function media(filename: string) {
  let url = cache.get(filename);
  if (!url) cache.set(filename, (url = getImagePath(filename)));
  return url;
}

// 头像 / 半身像按游戏内 ID 从 torappu 取；没有 ID 的（旧缓存页面、cargo 里没填）照旧按中文名走 media。
// torappu 上缺图的（新干员资源还没进来、升变阿米娅只有 _2）加载失败后由 onImageError 换回 media 那张
const fallbacks = new Map<string, string>();
function torappu(path: string, filename: string) {
  const url = `${TORAPPU_ENDPOINT}/assets/${path}`;
  fallbacks.set(url, media(filename));
  return url;
}

interface Portrayed {
  zh: string;
  charId?: string;
}
/** elite：要这一阶段的头像，同现网 模板:干员头像——只有精英二换图（精英零、精英一是同一张） */
export const avatar = ({ zh, charId }: Portrayed, elite?: number) => {
  const stage = elite === 2 ? "_2" : "";
  const file = `头像_${zh}${stage}.png`;
  return charId
    ? torappu(`char_avatar/${charId}${stage}.png`, file)
    : media(file);
};
export const halfPortrait = ({
  zh,
  charId,
  portraitId,
  skinIndex,
}: Portrayed & { portraitId?: string; skinIndex?: string }) => {
  const filename = `半身像_${zh}_${skinIndex ? `skin${skinIndex}` : "1"}.png`;
  // 游戏已收录、wiki 尚无时装序号时，不能退回干员默认服装冒充该时装。
  if (portraitId && !skinIndex)
    return `${TORAPPU_ENDPOINT}/assets/char_portrait/${encodeURIComponent(portraitId)}.png`;
  // 反过来：有时装序号但没有 portraitId，只有 wiki 那张。拿 charId_1 去 torappu 会取到默认服装且必然成功，
  // 回退不会触发，等于静默换了张图，所以直接走 media。
  if (skinIndex && !portraitId) return media(filename);
  const id = portraitId || (charId ? `${charId}_1` : "");
  return id
    ? torappu(`char_portrait/${encodeURIComponent(id)}.png`, filename)
    : media(filename);
};

/**
 * 挂在 <img> 上，或挂在图片的容器上（@error.capture，error 不冒泡）；同一张图只挂一处，
 * 不然外层先跑会把换过去的那张也当成没得换。
 * torappu 取不到时换成 media 的同一张；没得换（media 也还没上传）就藏掉破图，留下底框
 */
export function onImageError(e: Event) {
  const img = e.target;
  if (!(img instanceof HTMLImageElement)) return;
  const url = fallbacks.get(img.src);
  if (url) img.src = url;
  else img.style.visibility = "hidden";
}
