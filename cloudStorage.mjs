import { v2 as sdk } from "cloudinary";
import fs from "node:fs/promises";
export const root = "QR_DOCUMENTS/system_data/";
export function storageConfig(env) {
  const fields = [
    "CLOUDINARY_CLOUD_NAME",
    "CLOUDINARY_API_KEY",
    "CLOUDINARY_API_SECRET",
  ];
  return {
    local: false,
    missing: fields.filter((k) => !env[k]?.trim()),
    settings: {
      cloud_name: env[fields[0]]?.trim(),
      api_key: env[fields[1]]?.trim(),
      api_secret: env[fields[2]]?.trim(),
      secure: true,
    },
  };
}
export const config = storageConfig(process.env);
export function createStore(config, client = sdk, request = fetch) {
  const opts = { type: "authenticated", resource_type: "raw" };
  function ready() {
    if (config.missing.length)
      throw Error("Missing Cloudinary environment variables");
    client.config(config.settings);
  }
  async function readKey(key) {
    ready();
    const url = client.utils.private_download_url(key, "", {
      ...opts,
      expires_at: Math.floor(Date.now() / 1000) + 60,
    });
    const res = await request(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw Error("storage read");
    return Buffer.from(await res.arrayBuffer());
  }
  async function writeKey(key, bytes) {
    ready();
    await new Promise((resolve, reject) => {
      const s = client.uploader.upload_stream(
        { ...opts, public_id: key, overwrite: false, timeout: 45000 },
        (e, r) => {
          if (
            e ||
            r?.existing ||
            r?.public_id !== key ||
            r?.bytes !== bytes.length
          )
            return reject(Error("storage upload or revision conflict"));
          resolve(r);
        },
      );
      s.on("error", () => reject(Error("stream")));
      s.end(bytes);
    });
  }
  async function list(prefix) {
    ready();
    const keys = [];
    let cursor;
    do {
      const page = await client.api.resources({
        ...opts,
        prefix,
        max_results: 500,
        next_cursor: cursor,
        timeout: 30000,
      });
      if (!Array.isArray(page.resources)) throw Error("Invalid inventory");
      keys.push(...page.resources.map((x) => x.public_id));
      cursor = page.next_cursor;
    } while (cursor);
    return keys;
  }
  return {
    list,
    readKey,
    writeKey,
    async exists(key) {
      ready();
      try {
        const r = await client.api.resource(key, { ...opts, timeout: 30000 });
        if (r.public_id !== key) throw Error();
        return true;
      } catch (e) {
        const reason = e?.error ?? e;
        if (
          reason?.http_code === 404 &&
          !/invalid JSON/i.test(reason.message || "")
        )
          return false;
        throw e;
      }
    },
    async removeKey(key) {
      ready();
      if (!/^QR_DOCUMENTS\/user_files\/[a-f0-9-]{36}$/.test(key))
        throw Error("protected");
      const r = await client.uploader.destroy(key, opts);
      if (!["ok", "not found"].includes(r.result))
        throw Error("storage delete");
    },
    async usage() {
      ready();
      const { storage, credits } = await client.api.usage();
      return { time: Date.now(), storage, credits };
    },
  };
}
export const remote = createStore(config);
// Only injected by the offline test runner. Never selected by an HTTP request.
export async function mockStore(dir) {
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const path = (k) => dir + "/" + encodeURIComponent(k);
  return {
    mock: true,
    async list(prefix) {
      return (await fs.readdir(dir))
        .map(decodeURIComponent)
        .filter((k) => k.startsWith(prefix));
    },
    async readKey(k) {
      return fs.readFile(path(k));
    },
    async exists(k) {
      try {
        await fs.stat(path(k));
        return true;
      } catch (e) {
        if (e.code === "ENOENT") return false;
        throw e;
      }
    },
    async writeKey(k, b) {
      await fs.writeFile(path(k), b, { flag: "wx", mode: 0o600 });
    },
    async removeKey(k) {
      await fs.rm(path(k), { force: true });
    },
    async usage() {
      return null;
    },
  };
}
