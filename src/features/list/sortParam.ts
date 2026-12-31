/** 排序项 + 方向，方向 1 升序、-1 降序 */
export interface SortState<Key extends string> {
  key: Key;
  dir: 1 | -1;
}

/** 地址栏里的排序参数 `<排序项>-a` / `<排序项>-d`；认不出时是 undefined */
export function parseSortParam<Key extends string>(
  value: string,
  isKey: (key: string) => key is Key,
): SortState<Key> | undefined {
  const match = /^(\w+)-([ad])$/.exec(value);
  if (!match || !isKey(match[1])) return undefined;
  return { key: match[1], dir: match[2] === "a" ? 1 : -1 };
}

export const formatSortParam = ({ key, dir }: SortState<string>): string =>
  `${key}-${dir > 0 ? "a" : "d"}`;
