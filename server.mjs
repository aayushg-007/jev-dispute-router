// Local dev server: serves index.html and /api/triage with the same handler Vercel runs.
//   TYPESAFE_API_KEY=... node server.mjs      (real Jev)
//   JEV_MOCK=1 node server.mjs                (fake answers, no key needed)
import http from "node:http";
import { readFile } from "node:fs/promises";
import handler from "./api/triage.js";

const PORT = Number(process.env.PORT ?? 3000);

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/api/triage") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const shim = {
        status(code) {
          res.statusCode = code;
          return shim;
        },
        setHeader: (k, v) => res.setHeader(k, v),
        json(obj) {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(obj));
        },
      };
      return handler({ method: req.method, headers: req.headers, body: raw }, shim);
    }
    if (url.pathname === "/" || url.pathname === "/index.html") {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.end(await readFile(new URL("./index.html", import.meta.url)));
    }
    res.statusCode = 404;
    res.end("Not found");
  })
  .listen(PORT, () => {
    const mode = process.env.JEV_MOCK ? "MOCK mode (not real Jev)" : "live Jev";
    console.log(`Jev Dispute Router on http://localhost:${PORT} using ${mode}`);
  });
