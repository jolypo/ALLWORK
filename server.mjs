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
async function main() {
  if (mock && env.RENDER) throw Error("Offline mode forbidden");
  if (!mock && config.missing.length) throw Error("Missing credentials");
  env.APP_URL = new URL(env.APP_URL || env.RENDER_EXTERNAL_URL).origin;
  if (
    env.SESSION_SECRET?.length < 32 ||
    !env.SESSION_SECRET ||
    env.SESSION_SECRET === env.DATA_ENCRYPTION_KEY
  )
    throw Error("Session settings");
  const io = mock ? await mockStore(env.MOCK_DIR || ".mock-data") : remote;
  const state = (process.__qrDocuments = await openState(io, env));
  for (const k of Object.keys(env)) if (k.startsWith("INITIAL_")) delete env[k];
  const app = next({ dev, port, hostname: "0.0.0.0" });
  await app.prepare();
  const handle = app.getRequestHandler();
  const stop = await startWorker();
  let closing = false,
    inbound = 0;
  const server = http.createServer(async (req, res) => {
    if (req.url === "/healthz") {
      res.writeHead(!closing && state.healthy ? 200 : 503, {
        "Cache-Control": "no-store",
      });
      return res.end(!closing && state.healthy ? "ok" : "unavailable");
    }
    if (closing || !state.healthy) {
      res.writeHead(503, { "Content-Type": "application/json" });
      return res.end(
        JSON.stringify({
          message: "تعذر تأكيد الحفظ، أعد تشغيل الخدمة بعد التحقق من الاتصال",
        }),
      );
    }
    if (
      req.method === "POST" &&
      (!Number.isFinite(Number(req.headers["content-length"])) ||
        Number(req.headers["content-length"]) > 22000000)
    ) {
      res.writeHead(413, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ message: "طلب كبير أو غير محدد الحجم" }));
    }
    const bytes = Number(req.headers["content-length"] || 0);
    if (inbound + bytes > 64000000) {
      res.writeHead(429, { "Content-Type": "application/json" });
      return res.end(
        JSON.stringify({ message: "الخدمة مشغولة. أعد المحاولة" }),
      );
    }
    inbound += bytes;
    try {
      await handle(req, res);
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    } finally {
      inbound -= bytes;
    }
  });
  server.listen(port, "0.0.0.0", () =>
    console.log("QR Documents V10 listening on", port),
  );
  async function close() {
    if (closing) return;
    closing = true;
    setTimeout(() => process.exit(1), 28000).unref();
    const drain = new Promise((r) => server.close(r));
    await Promise.all([drain, stop()]);
    await state.drain();
    await app.close();
    process.exit(0);
  }
  process.on("SIGINT", close);
  process.on("SIGTERM", close);
}
main().catch(() => {
  console.error(
    "V10 startup failed. Check environment, Cloudinary credentials, network, encryption key and revision integrity.",
  );
  process.exit(1);
});
