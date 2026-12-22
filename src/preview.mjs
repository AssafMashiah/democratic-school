import { createServer } from "node:http";
import { Readable } from "node:stream";
import { readFile } from "node:fs/promises";
import worker from "./worker.mjs";

createServer(async (req, res) => {
  try {
    const origin = "http://127.0.0.1:8788";
    // Cloudflare serves static/ before the Worker runs.
    const download = req.url.match(/^\/downloads\/([\w-]+\.(?:potx|webp))$/);
    if (download) {
      const file = await readFile(new URL("../static/downloads/" + download[1], import.meta.url));
      res.writeHead(200, { "content-type": download[1].endsWith(".webp") ? "image/webp" : "application/vnd.openxmlformats-officedocument.presentationml.template" });
      return res.end(file);
    }
    const icon = req.url.match(/^\/(favicon\.ico|favicon-96\.png|apple-touch-icon\.png)$/);
    if (icon) {
      const file = await readFile(new URL("../static/" + icon[1], import.meta.url));
      res.writeHead(200, { "content-type": icon[1].endsWith(".ico") ? "image/x-icon" : "image/png" });
      return res.end(file);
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
