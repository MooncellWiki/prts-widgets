/**
 * Wiki 当前是否处于夜间模式。不依赖 Vue：src/site/ 的全站脚本也直接用它。
 * prefersDark 是系统偏好，只在读者选了「跟随系统」时起作用。
 */
export function isWikiNight(prefersDark: boolean): boolean {
  const { classList } = document.documentElement;
  if (classList.contains("skin-theme-clientpref-night")) return true;
  return classList.contains("skin-theme-clientpref-os") && prefersDark;
}
