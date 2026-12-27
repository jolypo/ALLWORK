import { report, trace, traceId } from "./diagnostics.mjs";
process.on("uncaughtException", (error) => {
  report("FATAL", error);
  process.exit(1);
});
process.on("unhandledRejection", (error) => {
  report("FATAL", error);
  process.exit(1);
});
import http from "node:http";
import next from "next";
import { openState } from "./state.mjs";
import { config, remote, mockStore } from "./cloudStorage.mjs";
import { startWorker } from "./worker.mjs";
const dev = process.argv.includes("--dev");
process.env.NEXT_MANUAL_SIG_HANDLE = "true";
const port = Number(process.env.PORT || 3000);
const env = process.env;
const mock = process.argv.includes("--mock");
let phase = "ENVIRONMENT";
async function main() {
  if (mock && env.RENDER) throw Error("Offline mode forbidden");
  if (!mock && config.missing.length) {
    phase = "MISSING " + config.missing.join(", ");
    throw Error();
  }
  if (!mock)
    for (const name of [
      "CLOUDINARY_API_KEY",
      "CLOUDINARY_API_SECRET",
      "CLOUDINARY_CLOUD_NAME",
      "DATA_ENCRYPTION_KEY",
      "SESSION_SECRET",
    ]) {
      if (env[name]?.trim().endsWith("\\")) {
        phase = "TRAILING_BACKSLASH " + name;
        throw Error();
      }
    }
  phase = "APP_URL or RENDER_EXTERNAL_URL";
  env.APP_URL = new URL(env.APP_URL || env.RENDER_EXTERNAL_URL).origin;
  phase = "SESSION_SECRET (32+ characters, different from encryption key)";
  if (
    env.SESSION_SECRET?.length < 32 ||
    !env.SESSION_SECRET ||
    env.SESSION_SECRET === env.DATA_ENCRYPTION_KEY
  )
    throw Error("Session settings");
  phase = "DATA_ENCRYPTION_KEY (32+ characters)";
  if (!env.DATA_ENCRYPTION_KEY || env.DATA_ENCRYPTION_KEY.length < 32)
    throw Error();
  phase = "STORAGE_INIT";
  const io = mock ? await mockStore(env.MOCK_DIR || ".mock-data") : remote;
  const state = (process.__qrDocuments = await openState(
    io,
    env,
    undefined,
    undefined,
    (step) => {
      phase = step;
    },
  ));
  for (const k of Object.keys(env)) if (k.startsWith("INITIAL_")) delete env[k];
  phase = "NEXT_PREPARE";
  const app = next({ dev, port, hostname: "0.0.0.0" });
  await app.prepare();
  const handle = app.getRequestHandler();
  phase = "WORKER_RECOVERY";
  const stop = await startWorker();
  let closing = false,
    inbound = 0;
  const server = http.createServer((req, res) =>
    trace(async () => {
      res.setHeader("X-Request-ID", traceId());
      res.on("error", (e) => report("STREAM", e));
      req.on("error", (e) => report("HTTP", e));
      if (req.url === "/healthz" && (closing || !state.healthy))
        report("HEALTH", null, 503);
      if (!req.url?.startsWith("/api"))
        res.on("finish", () => {
          if (res.statusCode >= 400 && req.url !== "/healthz")
            report("HTTP", null, res.statusCode);
        });

      if (req.url === "/healthz") {
        res.writeHead(!closing && state.healthy ? 200 : 503, {
          "Cache-Control": "no-store",
        });
        return res.end(!closing && state.healthy ? "ok" : "unavailable");
      }
      if (closing || !state.healthy) {
        report("HTTP", null, 503);
        res.writeHead(503, { "Content-Type": "application/json" });
        return res.end(
          JSON.stringify({
            message: "تعذر تأكيد الحفظ، أعد تشغيل الخدمة بعد التحقق من الاتصال",
          }),
        );
      }
      const streaming =
        req.method === "POST" &&
        req.url === "/api" &&
        !!req.headers["x-file-meta"] &&
        req.headers["content-type"] === "application/octet-stream";
      if (
        req.method === "POST" &&
        (!Number.isFinite(Number(req.headers["content-length"])) ||
          Number(req.headers["content-length"]) >
            (streaming ? 104857600 : 64000000))
      ) {
        report("HTTP", null, 413);
        res.writeHead(413, { "Content-Type": "application/json" });
        return res.end(
          JSON.stringify({ message: "طلب كبير أو غير محدد الحجم" }),
        );
      }
      const bytes = streaming
        ? 32000000
        : Number(req.headers["content-length"] || 0);
      if (inbound + bytes > 64000000) {
        report("HTTP", null, 429);
        res.writeHead(429, { "Content-Type": "application/json" });
        return res.end(
          JSON.stringify({ message: "الخدمة مشغولة. أعد المحاولة" }),
        );
      }
      inbound += bytes;
      try {
        await handle(req, res);
      } catch (e) {
        report("HTTP", e, 500);
        if (!res.headersSent) res.writeHead(500);
        res.end();
      } finally {
        inbound -= bytes;
      }
    }),
  );
  phase = "LISTEN";
  server.on("error", (e) => {
    report("LISTEN", e);
    process.exit(1);
  });
  server.listen(port, "0.0.0.0", () => report("READY"));
  async function close() {
    if (closing) return;
    closing = true;
    setTimeout(() => {
      report("STOP", Error("SHUTDOWN_TIMEOUT"));
      process.exit(1);
    }, 28000).unref();
    const drain = new Promise((r) => server.close(r));
    await Promise.all([drain, stop()]);
    await state.drain();
    await app.close();
    process.exit(0);
  }
  process.on("SIGINT", close);
  process.on("SIGTERM", close);
}
main().catch((err) => {
  const [code, ...args] = phase.split(" ");
  report(code, err, 0, "", args.join(" "));
  process.exit(1);
});
