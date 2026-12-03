import { createServer } from "node:http";
import { Readable } from "node:stream";
import worker from "./worker.mjs";

createServer(async (req, res) => {
  try {
    const origin = "http://127.0.0.1:8788";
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
