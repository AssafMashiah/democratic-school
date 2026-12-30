import { createServer } from "node:http";
import { Readable } from "node:stream";
import { readFile } from "node:fs/promises";
import worker from "./worker.mjs";

const staticTypes = {
  webp: "image/webp", svg: "image/svg+xml", jpg: "image/jpeg", png: "image/png", ico: "image/x-icon", woff2: "font/woff2",
  pdf: "application/pdf",
  potx: "application/vnd.openxmlformats-officedocument.presentationml.template",
};

createServer(async (req, res) => {
  try {
    const origin = "http://127.0.0.1:8788";
    // Cloudflare serves static/ before the Worker runs.
    const file = new URL(req.url, origin).pathname.match(/^\/(?:(?:downloads|deck\/meeting|images|fonts)\/)?[\w-]+\.(pdf|potx|webp|jpg|png|ico|woff2|svg)$/);
    const content = file && await readFile(new URL("../static" + file[0], import.meta.url)).catch(() => null);
    if (content) {
      res.writeHead(200, { "content-type": staticTypes[file[1]] });
      return res.end(content);
    }
    const body = ["GET", "HEAD"].includes(req.method) ? undefined : Readable.toWeb(req);
    const request = new Request(new URL(req.url, origin), {
      headers: req.headers,
      method: req.method,
      body,
      duplex: body ? "half" : undefined,
    });
    const response = await worker.fetch(request, {}, {});
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (!response.body) return res.end();
    Readable.fromWeb(response.body).pipe(res);
  } catch {
    res.writeHead(500);
    res.end();
  }
}).listen(8788, "127.0.0.1", () => process.stdout.write("http://127.0.0.1:8788\n"));
