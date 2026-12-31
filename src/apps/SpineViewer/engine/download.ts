/** 保存导出的视频 */
export function downloadBlob(b: Blob, filename: string): void {
  const url = URL.createObjectURL(b);
  const ele = window.document.createElement("a");
  ele.href = url;
  ele.download = `${filename}.webm`;
  ele.click();
}
