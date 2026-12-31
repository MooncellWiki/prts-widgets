import path from "node:path";

import OSS from "ali-oss";
import { config as loadEnv } from "dotenv";

import { remotePrefix } from "./files.ts";

export const ROOT_DIR = path.resolve(import.meta.dirname, "../..");
export const BUILD_DIR = path.join(ROOT_DIR, "dist");

export interface Bucket {
  store: OSS;
  /** 发布目录前缀，末尾带 / */
  prefix: string;
}

/** 按环境变量（本地可写在 .env / .env.dev）连接发布用的 OSS 桶 */
export function openBucket(): Bucket {
  loadEnv({
    path: [path.join(ROOT_DIR, ".env.dev"), path.join(ROOT_DIR, ".env")],
    quiet: true,
  });

  const {
    REGION,
    ENDPOINT,
    ACCESS_KEY_ID,
    ACCESS_KEY_SECRET,
    BUCKET,
    REMOTE_PATH,
  } = process.env;
  if (
    !REGION ||
    !ACCESS_KEY_ID ||
    !ACCESS_KEY_SECRET ||
    !BUCKET ||
    !REMOTE_PATH
  ) {
    throw new Error(
      "Missing required environment variables: REGION, ACCESS_KEY_ID, ACCESS_KEY_SECRET, BUCKET, REMOTE_PATH",
    );
  }

  return {
    store: new OSS({
      region: REGION,
      // CI 跑在海外 runner 上，设 ENDPOINT 走传输加速域名；不设则按 REGION 走普通外网域名
      endpoint: ENDPOINT,
      secure: true,
      accessKeyId: ACCESS_KEY_ID,
      accessKeySecret: ACCESS_KEY_SECRET,
      bucket: BUCKET,
    }),
    prefix: remotePrefix(REMOTE_PATH),
  };
}
