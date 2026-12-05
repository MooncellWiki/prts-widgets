const THOUSANDS_DECIMAL_RE = /^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/;
const SIMPLE_DECIMAL_RE = /^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/;

/** 解析缩放百分比输入：只接受正十进制数（支持全角、末尾 %、千分位逗号或小数逗号），非法返回 null。 */
export function parseZoomPercent(
  raw: string | null | undefined,
): number | null {
  const text = raw?.normalize("NFKC").trim().replace(/\s*%$/, "");
  if (!text) return null;

  let normalized: string;
  if (THOUSANDS_DECIMAL_RE.test(text)) {
    normalized = text.replaceAll(",", "");
  } else if (SIMPLE_DECIMAL_RE.test(text)) {
    normalized = text.replace(",", ".");
  } else {
    return null;
  }

  const pct = Number(normalized);
  return Number.isFinite(pct) && pct > 0 ? pct : null;
}
