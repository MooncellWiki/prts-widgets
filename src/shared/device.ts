import { isClient } from "@vueuse/core";

export function isMobile(): boolean {
  if (!isClient) return false;
  return /(phone|pad|pod|iphone|ipod|ios|ipad|android|mobile|blackberry|iemobile|mqqbrowser|juc|fennec|wosbrowser|browserng|webos|symbian|windows phone)/i.test(
    window.navigator.userAgent,
  );
}
