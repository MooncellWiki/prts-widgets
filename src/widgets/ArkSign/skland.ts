import md5 from "md5";

import type {
  BindingListItem,
  Char,
  CharInfo,
  PlayerBindingResp,
  PlayerInfoResp,
} from "./types";

const HOST = "https://zonai.skland.com";
const DID =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:109.0) Gecko/20100101 Firefox/118.0";

export type SklandErrorCode = "format" | "denied" | "unbound" | "network";

export const SKLAND_ERROR_MESSAGES: Record<SklandErrorCode, string> = {
  format: "格式不对：应该是中间带一个逗号的一长串字符，逗号前后两段都要复制。",
  denied:
    "森空岛没有接受这份凭证，可能已经过期。退出森空岛重新登录，再取一次。",
  unbound:
    "这个森空岛账号没有绑定《明日方舟》角色。先在森空岛里绑定，再重新导入。",
  network: "暂时连不上森空岛，请检查网络后再试。",
};

export class SklandError extends Error {
  readonly code: SklandErrorCode;

  constructor(code: SklandErrorCode, message = SKLAND_ERROR_MESSAGES[code]) {
    super(message);
    this.name = "SklandError";
    this.code = code;
  }
}

export interface SklandCredentials {
  cred: string;
  secret: string;
}

/** 清理控制台输出可能带的引号与空白，并校验为 `cred,secret` 两段 */
export function parseCred(raw: string): SklandCredentials {
  const cleaned = raw.replaceAll(/\s+/g, "").replaceAll(/["']/g, "");
  const parts = cleaned.split(",");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new SklandError("format");
  }
  return { cred: parts[0], secret: parts[1] };
}

/** 选择默认角色：有官服优先官服，否则取第一个 */
export function pickDefaultBinding(
  bindingList: BindingListItem[],
): BindingListItem {
  return bindingList.find((v) => v.isOfficial) ?? bindingList[0];
}

/**
 * 重新导入时决定落到哪个角色：
 * 原来的角色还在就留在这个角色（保留已选和顺序），不在了才换到默认角色。
 */
export function resolveReimportTarget(
  bindingList: BindingListItem[],
  currentUid?: string,
): { target: BindingListItem; keptRole: boolean } {
  if (currentUid) {
    const same = bindingList.find((b) => b.uid === currentUid);
    if (same) return { target: same, keptRole: true };
  }
  return { target: pickDefaultBinding(bindingList), keptRole: false };
}

/** 重新导入留守同一角色时，保留仍在持有列表中的已选干员与顺序 */
export function filterKeptSelection(
  selected: readonly string[],
  chars: readonly Char[],
  charInfoMap: Readonly<Record<string, CharInfo>>,
): string[] {
  const owned = new Set(chars.map((c) => c.charId));
  return selected.filter((id) => owned.has(id) && Boolean(charInfoMap[id]));
}

async function hmacSHA256Hex(message: string, secret: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(message),
  );
  return Array.from(new Uint8Array(signature), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

async function getSign(path: string, requestParam = "", secret: string) {
  const timestamp = Math.floor(Date.now() / 1000 - 1).toString();
  const headers = {
    platform: "3",
    timestamp,
    dId: DID,
    vName: "1.2.0",
  };
  const message = path + requestParam + timestamp + JSON.stringify(headers);
  const sign = md5(await hmacSHA256Hex(message, secret));
  return { timestamp, sign };
}

async function requestSkland<T extends { code: number }>(
  path: string,
  requestParam: string,
  secret: string,
  cred: string,
): Promise<T> {
  const cleanCred = cred.replaceAll(/\s+/g, "").replaceAll(/["']/g, "");
  const cleanSecret = secret.replaceAll(/\s+/g, "").replaceAll(/["']/g, "");
  const { timestamp, sign } = await getSign(path, requestParam, cleanSecret);
  const url = requestParam
    ? `${HOST}${path}?${requestParam}`
    : `${HOST}${path}`;

  let resp: Response;
  try {
    resp = await fetch(url, {
      method: "get",
      headers: {
        platform: "3",
        timestamp,
        dId: DID,
        vName: "1.2.0",
        cred: cleanCred,
        sign,
      },
    });
  } catch {
    throw new SklandError("network");
  }

  let json: T | undefined;
  try {
    json = (await resp.json()) as T;
  } catch {
    if (resp.status === 401 || resp.status === 403) {
      throw new SklandError("denied");
    }
    throw new SklandError("network");
  }

  if (resp.status === 401 || resp.status === 403 || json.code !== 0) {
    throw new SklandError("denied");
  }

  return json;
}

export async function getPlayerBinding(
  requestParam = "",
  secret: string,
  cred: string,
) {
  const json = await requestSkland<PlayerBindingResp>(
    "/api/v1/game/player/binding",
    requestParam,
    secret,
    cred,
  );
  const list = json.data?.list ?? [];
  const bindingList =
    list.find((v) => v.appCode === "arknights")?.bindingList ?? [];
  if (bindingList.length === 0) {
    throw new SklandError("unbound");
  }
  const target = pickDefaultBinding(bindingList);
  return {
    bindingList,
    uid: target.uid,
    nickName: target.nickName,
    server: target.channelMasterId,
  };
}

export async function getPlayerInfo(
  requestParam = "",
  secret: string,
  cred: string,
  uid: string,
) {
  const json = await requestSkland<PlayerInfoResp>(
    "/api/v1/game/player/info",
    requestParam,
    secret,
    cred,
  );
  if (!json.data) {
    throw new SklandError("denied");
  }
  const {
    charInfoMap,
    equipmentInfoMap,
    chars,
    status: { name: nickName, avatar, level },
  } = json.data;
  return {
    nickName,
    avatar,
    level,
    uid,
    chars,
    charInfoMap,
    equipmentInfoMap,
  };
}
