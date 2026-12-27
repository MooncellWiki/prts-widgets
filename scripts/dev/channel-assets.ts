import { readFile } from "node:fs/promises";
import path from "node:path";

import type { Plugin } from "vite";

/** 仅在本地显式指定目录时读取 WeedySecret 的 backup，只开放其中的频道归档。 */
export function channelAssets(raw = process.env.WEEDY_BACKUP_DIR): Plugin {
  return {
    name: "prts:channel-assets",
    apply: "serve",
    config() {
      if (raw)
        return {
          define: {
            "import.meta.env.VITE_CHANNEL_ASSETS": JSON.stringify("/__channel"),
          },
        };
    },
    configureServer(server) {
      if (!raw) return;
      server.middlewares.use("/__channel", (req, res, next) => {
        const rel = req.url?.split("?")[0].slice(1);
        if (
          !rel ||
          !/^communication_channel\/(?:index\.json|images\/[a-f0-9]{64}\.(?:webp|png|jpe?g|gif)|audio\/[a-f0-9]{64}\.mp3)$/.test(
            rel,
          )
        )
          return next();
        const ext = path.extname(rel).slice(1);
        const types: Record<string, string> = {
          mp3: "audio/mpeg",
          json: "application/json",
          jpg: "image/jpeg",
        };
        readFile(path.join(raw, rel)).then(
          (bytes) => {
            res.setHeader("Content-Type", types[ext] ?? `image/${ext}`);
            res.end(bytes);
          },
          () => {
            res.statusCode = 404;
            res.end();
          },
        );
      });
    },
  };
}
