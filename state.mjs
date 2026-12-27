import { report } from "./diagnostics.mjs";
import {
  randomBytes,
  randomUUID,
  createCipheriv,
  createDecipheriv,
  createHash,
} from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import bcrypt from "bcryptjs";
import { root } from "./cloudStorage.mjs";
export const now = () => new Date().toISOString();
export const assetKey = (id) => {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("asset");
  return "QR_DOCUMENTS/user_files/" + id;
};
export function addUser(d, login, hash, admin = false) {
  const user = {
    id: randomUUID(),
    login,
    hash,
    admin,
    enabled: true,
    epoch: 0,
    temporary: true,
  };
  d.users.push(user);
  d.nodes.push({
    id: randomUUID(),
    owner: user.id,
    kind: "dir",
    name: "ملفات QR",
    system_folder: true,
    parent: null,
    rev: 1,
    gone: false,
    updated: now(),
  });
  return user;
}
async function initial(env, step) {
  const d = {
    settings: { schema: 10, session: randomUUID() },
    users: [],
    nodes: [],
    assets: [],
    jobs: [],
    audit: [],
  };
  for (const kind of ["ADMIN", "USER1", "USER2"]) {
    step("INITIAL_" + kind + "_PASSWORD (7+ characters, max 72 bytes)");
    const password = env["INITIAL_" + kind + "_PASSWORD"],
      login =
        env["INITIAL_" + kind + "_USERNAME"]?.trim() || kind.toLowerCase();
    if (!password || password.length < 7 || bcrypt.truncates(password))
      throw Error(
        "Missing initial password or length outside 7 characters to 72 bytes",
      );
    addUser(d, login, await bcrypt.hash(password, 12), kind === "ADMIN");
  }
  return d;
}
const ensure = (b) => {
  if (!b) throw Error("Invalid or incomplete data");
};
export function validate(d) {
  ensure(d.settings?.schema === 10 && d.settings.session);
  for (const k of ["users", "nodes", "assets", "jobs", "audit"]) {
    ensure(Array.isArray(d[k]));
    const ids = new Set();
    for (const row of d[k]) {
      ensure(/^[a-f0-9-]{36}$/.test(row.id) && !ids.has(row.id));
      ids.add(row.id);
    }
  }
  ensure(d.users.some((x) => x.enabled && x.admin));
  const users = new Set(d.users.map((x) => x.id)),
    names = new Set(),
    nodes = new Map(d.nodes.map((x) => [x.id, x])),
    assets = new Map(d.assets.map((x) => [x.id, x]));
  for (const u of d.users) {
    ensure(
      u.login.trim() &&
        u.login.length <= 150 &&
        !names.has(u.login.toLowerCase()) &&
        /^\$2[aby]\$\d\d\$.{53}$/.test(u.hash) &&
        Number.isSafeInteger(u.epoch) &&
        [u.enabled, u.admin, u.temporary].every((v) => typeof v === "boolean"),
    );
    names.add(u.login.toLowerCase());
    ensure(
      d.nodes.filter(
        (n) =>
          n.owner === u.id &&
          n.system_folder &&
          !n.gone &&
          n.kind === "dir" &&
          !n.parent,
      ).length === 1,
    );
  }
  const versions = new Set(),
    siblings = new Set(),
    tokens = new Set();
  for (const a of d.assets) {
    ensure(
      users.has(a.owner) &&
        Number.isSafeInteger(a.bytes) &&
        a.bytes > 0 &&
        ["ready", "trash", "failed", "deleted"].includes(a.state),
    );
    if (a.node) ensure(nodes.get(a.node)?.owner === a.owner);
    if (a.state === "ready" && a.node) {
      ensure(!versions.has(a.node + ":" + a.rev));
      versions.add(a.node + ":" + a.rev);
    }
  }
  for (const n of d.nodes) {
    ensure(
      users.has(n.owner) &&
        ["qr", "file", "dir"].includes(n.kind) &&
        n.name.trim() &&
        !/[\\/\x00-\x1f]/.test(n.name) &&
        !/^\.+$/.test(n.name),
    );
    if (n.gone) continue;
    const key = JSON.stringify([n.owner, n.parent || null, n.name]);
    ensure(!siblings.has(key));
    siblings.add(key);
    let p = n.parent;
    const seen = new Set([n.id]);
    while (p) {
      const parent = nodes.get(p);
      ensure(
        !seen.has(p) &&
          parent?.owner === n.owner &&
          parent.kind === "dir" &&
          !parent.gone,
      );
      seen.add(p);
      p = parent.parent;
    }
    if (n.kind !== "dir") ensure(versions.has(n.id + ":" + n.rev));
    if (n.kind === "qr") {
      ensure(n.token && !tokens.has(n.token));
      tokens.add(n.token);
      if (n.target) {
        const t = nodes.get(n.target);
        ensure(t?.owner === n.owner && t.kind === "file" && !t.gone);
      }
    }
  }
  for (const j of d.jobs) {
    ensure(
      users.has(j.owner) &&
        j.params?.inputs?.length &&
        Number.isSafeInteger(j.tries),
    );
    for (const v of j.params.inputs)
      if (v.temp)
        ensure(
          !v.asset && /^tmp-[a-f0-9-]{36}$/.test(v.temp) && j.params.autoSave,
        );
    for (const id of [
      ...j.params.inputs.filter((v) => !v.temp),
      ...(j.params.pictures || []),
    ]
      .map((v) => v.asset)
      .concat(j.params.qr || []))
      ensure(assets.get(id)?.owner === j.owner);
    if (j.result)
      ensure(
        assets.get(j.result)?.owner === j.owner &&
          assets.get(j.result).state === "ready",
      );
  }
  return d;
}
export function log(d, actor, owner, action, item) {
  d.audit.push({ id: randomUUID(), actor, owner, action, item, t: now() });
}
const prefix = root + "revisions/";
const keyOf = (n) => prefix + String(n).padStart(12, "0") + ".json";
const backupRoot = root + "backups/";
const checkBackup = (k) => /^\d{4}-[\dT.Z-]+_[a-f0-9-]{36}\.json$/.test(k);
export async function openState(io, env, seed, recovery, step = () => {}) {
  ensure(env.DATA_ENCRYPTION_KEY?.length >= 32);
  const key = createHash("sha256").update(env.DATA_ENCRYPTION_KEY).digest();
  function encode(path, value) {
    const iv = randomBytes(12),
      c = createCipheriv("aes-256-gcm", key, iv);
    c.setAAD(Buffer.from(path));
    const bytes = Buffer.concat([
      c.update(gzipSync(JSON.stringify(value))),
      c.final(),
    ]);
    return Buffer.from(
      JSON.stringify({
        v: 1,
        iv: iv.toString("base64"),
        data: bytes.toString("base64"),
        tag: c.getAuthTag().toString("base64"),
      }),
    );
  }
  async function decode(path) {
    step("CLOUD_READ_REVISION");
    const raw = await io.readKey(path);
    step("REVISION_JSON");
    const v = JSON.parse(raw.toString());
    ensure(v.v === 1);
    step("DECRYPT_CHECK_ORIGINAL_DATA_ENCRYPTION_KEY");
    const c = createDecipheriv("aes-256-gcm", key, Buffer.from(v.iv, "base64"));
    c.setAAD(Buffer.from(path));
    c.setAuthTag(Buffer.from(v.tag, "base64"));
    const decrypted = Buffer.concat([
      c.update(Buffer.from(v.data, "base64")),
      c.final(),
    ]);
    step("REVISION_SCHEMA");
    return validate(
      JSON.parse(gunzipSync(decrypted, { maxOutputLength: 64000000 })),
    );
  }
  async function put(path, d) {
    step("VALIDATE_SNAPSHOT_AND_UNIQUE_USERNAMES");
    const b = encode(path, validate(d));
    ensure(
      b.length < 9900000 && Buffer.byteLength(JSON.stringify(d)) < 64000000,
    );
    step("CLOUD_UPLOAD_REVISION");
    await io.writeKey(path, b);
    step("CLOUD_VERIFY_REVISION");
    ensure((await io.readKey(path)).equals(b));
  }
  step("CLOUD_LIST_REVISIONS");
  const keys = await io.list(prefix);
  step("REVISION_SEQUENCE");
  let rev = keys.length;
  for (const [i, k] of keys.sort().entries()) ensure(k === keyOf(i + 1));
  // Detect a lagging resources listing independently before deciding this is a new account.
  step("CLOUD_CHECK_REVISION");
  while (await io.exists(keyOf(rev + 1))) rev++;
  if (recovery) {
    ensure(rev > 0 && checkBackup(recovery));
    const snapshot = await decode(backupRoot + recovery);
    for (const a of snapshot.assets.filter((a) => a.state === "ready"))
      ensure(await io.exists(assetKey(a.id)));
    const raw = await io.readKey(keyOf(rev));
    const archived =
      root +
      "quarantine/" +
      now().replaceAll(":", "-") +
      "_" +
      randomUUID() +
      ".json";
    await io.writeKey(archived, raw);
    ensure((await io.readKey(archived)).equals(raw));
    snapshot.settings.session = randomUUID();
    log(snapshot, null, null, "استعادة طارئة", recovery);
    await put(keyOf(++rev), snapshot);
  }
  if (!rev) {
    step("CLOUD_CHECK_EMPTY_SYSTEM");
    ensure(!(await io.list(root)).length);
    const first = seed ? await seed() : await initial(env, step);
    await put(keyOf(1), first);
    rev = 1;
  } else if (seed) throw Error("Already initialized");
  let current = await decode(keyOf(rev)),
    tail = Promise.resolve(),
    blocked = false,
    pending = 0;
  const backupNames = async () =>
    (await io.list(backupRoot))
      .map((s) => s.slice(backupRoot.length))
      .filter(checkBackup)
      .sort()
      .reverse();
  async function restore(d, id) {
    ensure(checkBackup(id) && !d.jobs.some((j) => j.status === "قيد المعالجة"));
    const old = await decode(backupRoot + id);
    // Never resurrect missing binaries or silently restore a stale session.
    for (const a of old.assets.filter((a) => a.state === "ready")) {
      ensure(await io.exists(assetKey(a.id)));
    }
    old.settings.session = randomUUID();
    for (const j of old.jobs)
      if (j.status === "قيد المعالجة") j.status = "تعذرت";
    old.audit = d.audit;
    Object.assign(d, old);
  }
  const uploads = new WeakMap();
  function prepare(d, id, bytes) {
    ensure(!uploads.has(d));
    uploads.set(d, { id, bytes });
  }
  async function commit(draft) {
    validate(draft);
    const backup =
      backupRoot + now().replaceAll(":", "-") + "_" + randomUUID() + ".json";
    try {
      await put(backup, current);
    } catch (e) {
      report("BACKUP", e);
      throw e;
    }
    try {
      await put(keyOf(rev + 1), draft);
    } catch (e) {
      report("DATA", e);
      blocked = true;
      throw e;
    }
    rev++;
    current = draft;
  }
  async function run(fn) {
    if (blocked) throw Error("Restart needed after uncertain write");
    const draft = structuredClone(current);
    const value = await fn(draft);
    if (JSON.stringify(current) !== JSON.stringify(draft)) {
      validate(draft);
      const upload = uploads.get(draft);
      if (upload) {
        const { id, bytes } = upload;
        const a = draft.assets.find((a) => a.id === id);
        ensure(a && !current.assets.some((x) => x.id === id));
        // The job already reserves its output ID in the durable processing record.
        // Reserve ordinary uploads before contacting the binary endpoint too.
        if (!current.jobs.some((j) => j.outputId === id)) {
          const reserved = structuredClone(current);
          reserved.assets.push({
            ...a,
            node: null,
            rev: null,
            state: "failed",
          });
          await commit(reserved);
        }
        try {
          await io.writeKey(assetKey(id), bytes);
        } catch (e) {
          report("ASSET", e);
          throw e;
        }
      }
      await commit(draft);
    }
    return value;
  }
  function transaction(fn) {
    if (pending >= 80) return Promise.reject(Error("Busy"));
    pending++;
    const job = tail.then(() => run(fn)).finally(() => pending--);
    tail = job.catch(() => {});
    return job;
  }
  return {
    io,
    transaction,
    prepare,
    restore,
    backupNames,
    drain: () => tail,
    get current() {
      if (blocked) throw Error("Blocked");
      return current;
    },
    get revision() {
      return rev;
    },
    get healthy() {
      return !blocked;
    },
  };
}
