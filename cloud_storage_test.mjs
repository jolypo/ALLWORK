import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { v2 as sdk } from "cloudinary";
import { storageConfig, createStore } from "./cloudStorage.mjs";
const fake = randomUUID();
const legacy = storageConfig({
  CLOUDINARY_CLOUD_NAME: "test",
  CLOUDINARY_API_KEY: "12345",
  CLOUDINARY_API_SECRET: fake,
});
assert.equal(storageConfig({}).missing.length, 3);
const id = "QR_DOCUMENTS/user_files/" + randomUUID();
let contents,
  removed = false;
const api = {
  config: (v) => sdk.config(v),
  utils: sdk.utils,
  api: {
    usage: async () => ({
      storage: { usage: 12, limit: 100 },
      credits: { usage: 1 },
    }),
  },
  uploader: {
    destroy: async (public_id, opts) => {
      assert.equal(public_id, id);
      assert.equal(opts.type, "authenticated");
      removed = true;
      return { result: "ok" };
    },
  },
};
const store = createStore(legacy, api, async (link, options) => {
  const u = new URL(link);
  assert.equal(u.hostname, "api.cloudinary.com");
  if (options.method === "POST") {
    assert.equal(u.pathname, "/v1_1/test/raw/upload");
    assert.equal(options.redirect, "error");
    const data = options.body;
    const params = {
      type: "authenticated",
      public_id: id,
      overwrite: "false",
      timestamp: data.get("timestamp"),
    };
    for (const [k, v] of Object.entries(params)) assert.equal(data.get(k), v);
    assert.equal(
      data.get("signature"),
      sdk.utils.api_sign_request(params, fake),
    );
    assert.equal(data.get("api_key"), legacy.settings.api_key);
    assert(!data.has("api_secret"));
    contents = Buffer.from(await data.get("file").arrayBuffer());
    return Response.json({
      public_id: id,
      bytes: contents.length,
      type: "authenticated",
      resource_type: "raw",
    });
  }
  assert.match(u.pathname, /\/test\/raw\/download$/);
  assert.equal(u.searchParams.get("public_id"), id);
  assert.equal(u.searchParams.get("type"), "authenticated");
  assert.ok(u.searchParams.get("signature"));
  assert.ok(!link.includes(fake));
  assert.equal(options.cache, "no-store");
  assert.ok(
    Math.abs(
      Number(u.searchParams.get("expires_at")) - Date.now() / 1000 - 60,
    ) < 2,
  );
  return new Response(contents);
});
const dir = await fs.mkdtemp("/tmp/qr-request-");
try {
  const filePath = dir + "/asset";
  await fs.writeFile(filePath, "disk");
  await store.writeKey(id, { filePath, length: 4 });
  assert.equal(contents.toString(), "disk");
} finally {
  await fs.rm(dir, { recursive: true, force: true });
}
await store.writeKey(id, Buffer.from("demo"));
assert.equal((await store.readKey(id)).toString(), "demo");
assert.equal((await store.usage()).storage.limit, 100);
await store.removeKey(id);
assert.ok(removed);
await assert.rejects(
  createStore(storageConfig({})).writeKey(id, Buffer.from("demo")),
);
console.log(
  "PASS server variables, SDK download signature, simulated upload, read, usage and delete",
);
for (const error of [
  { http_code: 404 },
  { error: { http_code: 404, message: "Resource not found" } },
]) {
  api.api.resource = async () => {
    throw error;
  };
  assert.equal(await store.exists(id), false);
}
for (const error of [
  { http_code: 401 },
  { error: { http_code: 429 } },
  { error: { http_code: 404, message: "invalid JSON" } },
  new Error("offline"),
]) {
  api.api.resource = async () => {
    throw error;
  };
  await assert.rejects(store.exists(id));
}
await assert.rejects(
  store.removeKey("QR_DOCUMENTS/system_data/backups/test.json"),
);
console.log(
  "PASS nested 404, authentication, limits, malformed response, network failure and protected namespace",
);
const privateStore = createStore(legacy, sdk, async (link, options) => {
  const u = new URL(link);
  if (u.hostname === "api.cloudinary.com")
    return new Response(null, { status: 400 });
  assert.equal(u.hostname, "res.cloudinary.com");
  assert.ok(u.pathname.startsWith("/test/raw/authenticated/s--"));
  assert.ok(!link.includes(fake));
  assert.equal(options.redirect, "error");
  return new Response("private");
});
assert.equal((await privateStore.readKey(id)).toString(), "private");
console.log("PASS authenticated raw delivery fallback");
for (const [message, expected] of [
  ["Account suspended", "ACCOUNT_RESTRICTED"],
  ["Invalid signature", "SIGNATURE_OR_TIME"],
  ["Raw files not allowed", "FILE_OR_RESOURCE_TYPE"],
  ["Insufficient permissions", "PERMISSION"],
  ["Unknown error", "UNCLASSIFIED"],
]) {
  const io = createStore(legacy, api, async () =>
    Response.json(
      { error: { message: message + " " + fake } },
      { status: 403 },
    ),
  );
  await assert.rejects(
    io.writeKey(id, Buffer.from("test")),
    (e) =>
      e.http_code === 403 &&
      e.uploadReason === expected &&
      !String(e).includes(fake) &&
      !JSON.stringify(e).includes(fake),
  );
}
console.log("PASS safe classification of Cloudinary upload failures");

for (const [reply, reason] of [
  [new Response("<html>403</html>", { status: 403 }), "HTML_REJECTION"],
  [
    new Response(null, {
      status: 403,
      headers: { "x-cld-error": "Raw files not allowed" },
    }),
    "FILE_OR_RESOURCE_TYPE",
  ],
]) {
  await assert.rejects(
    createStore(legacy, api, async () => reply).writeKey(
      id,
      Buffer.from("test"),
    ),
    (e) => e.uploadReason === reason,
  );
}
for (const response of [
  { existing: true },
  { type: "upload" },
  { bytes: 1 },
  { public_id: "other" },
]) {
  await assert.rejects(
    createStore(legacy, api, async () =>
      Response.json({ public_id: id, bytes: 4, ...response }),
    ).writeKey(id, Buffer.from("test")),
    /conflict/,
  );
}
console.log(
  "PASS signed requests from disk and memory, HTML and header errors, immutable private upload",
);
