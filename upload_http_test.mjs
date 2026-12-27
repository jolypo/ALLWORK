// Loopback only. Use the real Node multipart encoder and the SDK signer.
import { createServer } from "node:http";
import { once } from "node:events";
import { Readable } from "node:stream";
import { v2 as sdk } from "cloudinary";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createStore, storageConfig } from "./cloudStorage.mjs";
const config = storageConfig({
  CLOUDINARY_API_KEY: "test",
  CLOUDINARY_CLOUD_NAME: "example",
  CLOUDINARY_API_SECRET: randomUUID(),
});
const key = "QR_DOCUMENTS/system_data/revisions/000000000001.json";
const payload = Buffer.from("اختبار");
let count = 0;
const server = createServer(async (req, res) => {
  count++;
  assert.equal(req.method, "POST");
  assert.ok(Number(req.headers["content-length"]) > payload.length);
  const data = await new Response(Readable.toWeb(req), {
    headers: req.headers,
  }).formData();
  assert.deepEqual(Buffer.from(await data.get("file").arrayBuffer()), payload);
  assert.equal(data.get("public_id"), key);
  assert.equal(data.get("type"), "authenticated");
  assert.equal(data.get("overwrite"), "false");
  assert.ok(data.get("signature"));
  res.setHeader("Content-Type", "application/json");
  if (count === 3) {
    res.statusCode = 403;
    res.end(JSON.stringify({ error: { message: "Insufficient permissions" } }));
    return;
  }
  res.end(
    JSON.stringify({
      public_id: key,
      bytes: payload.length,
      type: "authenticated",
      resource_type: "raw",
    }),
  );
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const dir = await fs.mkdtemp("/tmp/docs-http-");
try {
  const io = createStore(config, sdk, (url, opts) => {
    assert.equal(url, "https://api.cloudinary.com/v1_1/example/raw/upload");
    return fetch("http://127.0.0.1:" + server.address().port, opts);
  });
  const filePath = dir + "/input";
  await fs.writeFile(filePath, payload);
  await io.writeKey(key, payload);
  await io.writeKey(key, { filePath, length: payload.length });
  await assert.rejects(
    io.writeKey(key, payload),
    (e) => e.http_code === 403 && e.uploadReason === "PERMISSION",
  );
  assert.equal(count, 3);
  console.log(
    "PASS loopback POST, Content-Length, authenticated raw, one request per upload, 403 handling",
  );
} finally {
  server.close();
  await fs.rm(dir, { recursive: true, force: true });
}
