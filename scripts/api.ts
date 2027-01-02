import { setTimeout as sleep } from "node:timers/promises";

interface RequestOptions {
  method?: string;
  body?: Record<string, string>;
  query?: Record<string, string>;
}

interface WikiApiResponse {
  query?: {
    tokens?: {
      csrftoken?: string;
      logintoken?: string;
    };
    pages?: {
      title: string;
      missing?: boolean;
      revisions?: { slots: { main: { content: string } } }[];
    }[];
  };
  login?: {
    result?: string;
  };
  edit?: {
    result?: string;
    nochange?: string;
    newrevid?: number;
  };
  continue?: Record<string, string>;
  error?: {
    code: string;
    info: string;
  };
}

export interface EditResult {
  nochange: boolean;
  newrevid?: number;
}

const entry = "https://prts.wiki/api.php";
const REQUEST_TIMEOUT_MS = 60_000;

let csrfToken: string | undefined;

const cookies = new Map<string, string>();

function setCookieFromResponse(response: Response): void {
  const setCookieHeader = response.headers.get("set-cookie");
  if (setCookieHeader) {
    const cookieStrings = setCookieHeader.split(",");
    for (const cookieString of cookieStrings) {
      const [nameValue] = cookieString.trim().split(";");
      const [name, value] = nameValue.split("=");
      if (name && value) {
        cookies.set(name.trim(), value.trim());
      }
    }
  }
}

function getCookieHeader(): string {
  const cookieArray: string[] = [];
  for (const [name, value] of cookies) {
    cookieArray.push(`${name}=${value}`);
  }
  return cookieArray.join("; ");
}

async function request({
  method = "GET",
  body,
  query,
}: RequestOptions): Promise<WikiApiResponse> {
  const url = new URL(entry);

  if (query) {
    for (const [key, value] of Object.entries(query)) {
      url.searchParams.append(key, value);
    }
  }

  const headers: Record<string, string> = {};

  // Add cookies if we have any
  const cookieHeader = getCookieHeader();
  if (cookieHeader) {
    headers.Cookie = cookieHeader;
  }

  let requestBody: URLSearchParams | undefined;

  if (body && method === "POST") {
    const formData = new URLSearchParams(body);
    requestBody = formData;
    headers["Content-Type"] = "application/x-www-form-urlencoded";
  }

  const response = await fetch(url.href, {
    method,
    headers,
    body: requestBody,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const text = await response.text();
  const snippet = () => text.slice(0, 200).replaceAll(/\s+/g, " ");

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${snippet()}`);
  }

  setCookieFromResponse(response);

  try {
    return JSON.parse(text) as WikiApiResponse;
  } catch {
    throw new Error(`响应不是 JSON（HTTP ${response.status}）: ${snippet()}`);
  }
}

export async function getCsrfToken(): Promise<string> {
  const resp = await request({
    method: "GET",
    query: {
      action: "query",
      meta: "tokens",
      type: "csrf",
      format: "json",
    },
  });

  const token = resp.query?.tokens?.csrftoken;
  if (!token) {
    throw new Error("Failed to get CSRF token");
  }
  return token;
}

async function getLoginToken(): Promise<string> {
  const resp = await request({
    query: {
      action: "query",
      meta: "tokens",
      format: "json",
      type: "login",
    },
  });

  const token = resp.query?.tokens?.logintoken;
  if (!token) {
    throw new Error("Failed to get login token");
  }
  return token;
}

export async function login(name: string, password: string): Promise<void> {
  const token = await getLoginToken();

  const resp = await request({
    method: "POST",
    body: {
      action: "login",
      lgname: name,
      lgpassword: password,
      lgtoken: token,
      format: "json",
    },
  });

  if (resp.login?.result?.toLowerCase() !== "success") {
    throw new Error(`Login failed: ${resp}`);
  }
}

/** 创建失败（HTTP 错误、API 返回 error、result 不是 Success）时抛错。 */
export async function create(
  pagename: string,
  content: string,
  summary: string = "by prts-widgets script",
): Promise<EditResult> {
  csrfToken ??= await getCsrfToken();
  const resp = await request({
    method: "POST",
    body: {
      action: "edit",
      title: pagename,
      text: content,
      bot: "1",
      summary,
      token: csrfToken,
      format: "json",
      createonly: "1",
    },
  });
  if (resp.error) {
    if (resp.error.code === "badtoken") csrfToken = undefined;
    throw new Error(
      `创建 ${pagename} 失败：${resp.error.code}: ${resp.error.info}`,
    );
  }
  if (resp.edit?.result !== "Success") {
    throw new Error(
      `创建 ${pagename} 失败：${JSON.stringify(resp.edit ?? resp)}`,
    );
  }
  return {
    nochange: resp.edit.nochange !== undefined,
    newrevid: resp.edit.newrevid,
  };
}

/** 编辑失败（HTTP 错误、API 返回 error、result 不是 Success）时抛错。 */
export async function edit(
  pagename: string,
  content: string,
  summary: string = "by prts-widgets script",
): Promise<EditResult> {
  csrfToken ??= await getCsrfToken();
  const resp = await request({
    method: "POST",
    body: {
      action: "edit",
      title: pagename,
      text: content,
      bot: "1",
      summary,
      token: csrfToken,
      format: "json",
    },
  });

  if (resp.error) {
    // 会话被重置后旧 token 会失效，下次调用重新取
    if (resp.error.code === "badtoken") csrfToken = undefined;
    throw new Error(
      `编辑 ${pagename} 失败：${resp.error.code}: ${resp.error.info}`,
    );
  }
  if (resp.edit?.result !== "Success") {
    throw new Error(
      `编辑 ${pagename} 失败：${JSON.stringify(resp.edit ?? resp)}`,
    );
  }

  return {
    nochange: resp.edit.nochange !== undefined,
    newrevid: resp.edit.newrevid,
  };
}

/** 页面不存在时返回 undefined。 */
export async function getContent(
  pagename: string,
): Promise<string | undefined> {
  const resp = await request({
    query: {
      action: "query",
      prop: "revisions",
      rvprop: "content",
      rvslots: "main",
      titles: pagename,
      format: "json",
      formatversion: "2",
    },
  });
  return resp.query?.pages?.[0]?.revisions?.[0]?.slots.main.content;
}

/** Widget: 命名空间 */
const WIDGET_NAMESPACE = "274";

/** 站内全部 Widget 页面：名称（不带命名空间）→ 源码。请求或 API 报错都会重试，仍失败或响应不完整就抛错 */
export async function getWidgetPages(): Promise<Map<string, string>> {
  const pages = new Map<string, string>();
  const expected = new Set<string>();
  const seenTokens = new Set<string>();
  let next: Record<string, string> | undefined = {};
  while (next) {
    const query: Record<string, string> = {
      action: "query",
      generator: "allpages",
      gapnamespace: WIDGET_NAMESPACE,
      gaplimit: "50",
      prop: "revisions",
      rvprop: "content",
      rvslots: "main",
      format: "json",
      formatversion: "2",
      ...next,
    };
    const resp = await withRetry(async () => {
      const data = await request({ query });
      if (data.error)
        throw new Error(
          `读取 Widget 页面失败：${data.error.code}: ${data.error.info}`,
        );
      if (!Array.isArray(data.query?.pages))
        throw new Error("读取 Widget 页面失败：响应缺少 query.pages");
      return data;
    });
    for (const { title, missing, revisions } of resp.query!.pages!) {
      if (missing) continue;
      const name = title.slice(title.indexOf(":") + 1);
      expected.add(name);
      const content = revisions?.[0]?.slots.main.content;
      if (content !== undefined) pages.set(name, content);
    }
    if (!resp.continue) break;
    const tokenKey = JSON.stringify(
      Object.entries(resp.continue).sort(([a], [b]) => a.localeCompare(b)),
    );
    if (seenTokens.has(tokenKey))
      throw new Error(`读取 Widget 页面分页游标重复：${tokenKey}`);
    seenTokens.add(tokenKey);
    next = resp.continue;
  }
  const incomplete = [...expected].filter((name) => !pages.has(name));
  if (incomplete.length > 0)
    throw new Error(
      `读取 Widget 页面不完整，缺少正文：${incomplete.join("、")}`,
    );
  return pages;
}

async function withRetry<T>(run: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (attempt === attempts) throw error;
      await sleep(attempt * 2000);
    }
  }
}

async function view(pagename: string): Promise<Response> {
  return await fetch(`https://prts.wiki/w/${pagename}`);
}

export async function checkPageExist(pagename: string): Promise<boolean> {
  try {
    const response = await view(pagename);
    return response.ok;
  } catch (error) {
    console.log(error);
    return false;
  }
}
