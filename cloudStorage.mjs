import { report } from "./diagnostics.mjs";
import { createReadStream, openAsBlob } from "node:fs";
import { Readable } from "node:stream";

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
// Never log the raw provider message. It can include signatures, IDs or URLs.
function uploadReason(error) {
  const message = String(error?.error?.message || error?.message || "").slice(
    0,
    4096,
  );
  for (const [pattern, category] of [
    [
      /suspended|account.{0,30}(disabled|blocked|inactive|deactivated)/i,
      "ACCOUNT_RESTRICTED",
    ],
    [
      /cloudflare|attention required|just a moment|request blocked|access denied.*reference/i,
      "EDGE_REJECTION",
    ],
    [
      /not enabled|not supported.*plan|upgrade.*plan|not available.*plan/i,
      "FEATURE_DISABLED",
    ],
    [/public.?id|asset.?folder|folder name/i, "ASSET_NAME"],
    [/quota|credits|usage limit|storage limit|plan limit|rate limit/i, "LIMIT"],
    [/ip address|ip whitelist|ip allowlist|blocked ip/i, "IP_RESTRICTION"],
    [/invalid signature|stale request|timestamp/i, "SIGNATURE_OR_TIME"],
    [/api[ _-]?key|api[ _-]?secret|unknown cloud/i, "API_CREDENTIALS"],
    [/upload preset/i, "UPLOAD_PRESET"],
    [
      /file type|format|extension|raw (file|upload)|resource type/i,
      "FILE_OR_RESOURCE_TYPE",
    ],
    [/authenticated|delivery type/i, "DELIVERY_TYPE"],
    [
      /permission|unauthorized|not authorized|access denied|not allowed/i,
      "PERMISSION",
    ],
    [/forbidden|blocked/i, "FORBIDDEN"],
  ])
    if (pattern.test(message)) return category;
  return "UNCLASSIFIED";
}
export function createStore(config, client = sdk, request = fetch) {
  const opts = { type: "authenticated", resource_type: "raw" };
  function ready() {
    if (config.missing.length)
      throw Error("Missing Cloudinary environment variables");
    client.config(config.settings);
  }
  async function streamKey(key) {
    ready();
    const url = client.utils.private_download_url(key, "", {
      ...opts,
      expires_at: Math.floor(Date.now() / 1000) + 60,
    });
    let res = await request(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(300000),
    });
    // Raw authenticated resources may reject the download endpoint on some accounts.
    // Keep the signed delivery URL server-side and only use immutable asset IDs.
    if (
      [400, 401, 403, 404].includes(res.status) &&
      typeof client.url === "function"
    ) {
      const signed = new URL(
        client.url(key, { ...opts, secure: true, sign_url: true }),
      );
      if (
        signed.origin !== "https://res.cloudinary.com" ||
        !signed.pathname.includes("/raw/authenticated/s--")
      )
        throw Error("Invalid private route");
      res = await request(signed.href, {
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(300000),
      });
    }
    if (!res.ok)
      throw Object.assign(Error("storage read"), { http_code: res.status });
    if (!res.body) throw Error("empty asset");
    const reader = res.body.getReader();
    return new ReadableStream({
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) controller.close();
          else controller.enqueue(value);
        } catch (error) {
          report("STREAM", error);
          controller.error(Error("storage read"));
        }
      },
      cancel(reason) {
        return reader.cancel(reason);
      },
    });
  }
  async function readKey(key) {
    return Buffer.from(await new Response(await streamKey(key)).arrayBuffer());
  }
  async function writeKey(key, bytes) {
    ready();
    // The SDK's upload_stream discards the HTTP 403 body and rejects an internal
    // promise as well as firing its callback. Keep SDK signing but own the HTTP response.
    const settings = config.settings;
    if (!/^[a-zA-Z0-9_-]+$/.test(settings.cloud_name))
      throw Error("invalidCloud");
    const fields = client.utils.sign_request(
      {
        timestamp: Math.floor(Date.now() / 1000),
        public_id: key,
        type: opts.type,
        overwrite: "false",
      },
      settings,
    );
    const body = new FormData();
    for (const [name, value] of Object.entries(fields))
      body.set(name, String(value));
    const mime = { type: "application/octet-stream" };
    const blob = bytes.filePath
      ? await openAsBlob(bytes.filePath, mime)
      : new Blob([bytes], mime);
    if (blob.size !== bytes.length) throw Error("size");
    body.set("file", blob, "file");
    const res = await request(
      "https://api.cloudinary.com/v1_1/" + settings.cloud_name + "/raw/upload",
      {
        method: "POST",
        body,
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(bytes.filePath ? 300000 : 45000),
      },
    );
    const text = await res.text();
    let result;
    try {
      result = JSON.parse(text);
    } catch {}
    if (!res.ok || result?.error) {
      const details =
        result?.error?.message || res.headers.get("x-cld-error") || text;
      const category = uploadReason({ message: details });
      const html = /^\s*<(?:!doctype|html)/i.test(text);
      throw Object.assign(Error("storage upload"), {
        http_code: res.ok ? 502 : res.status,
        uploadReason:
          category === "UNCLASSIFIED" && html ? "HTML_REJECTION" : category,
      });
    }
    if (
      !result ||
      result.existing ||
      result.public_id !== key ||
      result.bytes !== bytes.length ||
      (result.type && result.type !== opts.type) ||
      (result.resource_type && result.resource_type !== opts.resource_type)
    )
      throw Error("storage upload or revision conflict");
    return result;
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
    streamKey,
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
    async streamKey(k) {
      return Readable.toWeb(createReadStream(path(k)));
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
      if (b.filePath)
        return fs.copyFile(b.filePath, path(k), fs.constants.COPYFILE_EXCL);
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
