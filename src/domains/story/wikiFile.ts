/**
 * 同一张立绘在 wiki 上的文件名。条目里的 `nottitleregexp` 是按 wiki 文件名写的，
 * 排除规则照旧对它匹配。叠图表情（名字以数字开头，如 `1$1`）是 `Avg_<base>-<表情>.png`，
 * 其余是 `Avg_<名字>.png`；文件名里不能有 `#`，上传时换成了 `-`。
 */
export function wikiFileName(base: string, name: string): string {
  const stem = /^\d/.test(name) ? `${base}-${name}` : name;
  return `Avg_${stem.replaceAll("#", "-")}.png`;
}
