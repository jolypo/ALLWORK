import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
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
    upload_stream: (options, done) => {
      assert.deepEqual(options, {
        type: "authenticated",
        resource_type: "raw",
        public_id: id,
        overwrite: false,
        timeout: 45000,
      });
      return new Writable({
        write(chunk, _, cb) {
          contents = chunk;
          cb();
        },
        final(cb) {
          done(null, { public_id: options.public_id, bytes: contents.length });
          cb();
        },
      });
    },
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
