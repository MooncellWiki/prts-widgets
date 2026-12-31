import type { DeviceKind } from "./devices";
import type { GridPos } from "./level";
import type { RoutePath } from "./routes";

export interface BoardRoute {
  path: RoutePath;
  /** active：当前选中的那组；dim：同时在场的其它路线 */
  state: "active" | "dim";
}

export interface BoardToken {
  id?: string;
  pos: GridPos;
  name: string;
  kind?: DeviceKind;
  icon?: string;
  /** 默认不出场（hidden 预设，由出兵动作激活） */
  hidden: boolean;
}
