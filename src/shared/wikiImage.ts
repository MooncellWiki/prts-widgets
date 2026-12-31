import MD5 from "md5";

import { MEDIA_ENDPOINT } from "./endpoints";

/** 站内上传的图片的原图地址 */
export function getImagePath(filename: string) {
  const md5 = MD5(filename);
  return `${MEDIA_ENDPOINT}/${md5.slice(0, 1)}/${md5.slice(0, 2)}/${filename}`;
}

// 一页几十上百处要同一批图，md5 只算一次
const cache = new Map<string, string>();
export function media(filename: string) {
  let url = cache.get(filename);
  if (!url) cache.set(filename, (url = getImagePath(filename)));
  return url;
}
