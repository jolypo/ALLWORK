import { register, temporary } from "../../temporary.mjs";
import { report } from "../../diagnostics.mjs";
import { cloudInventory, purge, active } from "../../cloudAdmin.mjs";
import { fontData, prepareFonts } from "../../fontService.mjs";
import { raster, imageOutput } from "../formats";
import { cookies } from "next/headers";
import { getIronSession } from "iron-session";
import bcrypt from "bcryptjs";
import {
  store,
  discard,
  stage,
  streamAsset,
  read,
  qr,
  usage,
} from "../../core.mjs";
import { addUser, log as audit, now } from "../../state.mjs";
import { randomBytes } from "node:crypto";
import { Zip, ZipPassThrough } from "fflate";
import { engine } from "../../runner.mjs";
import fs from "node:fs/promises";
async function inspect(
  args: string[],
  input: Buffer,
  edits?: unknown[],
): Promise<Buffer> {
  const dir = await fs.mkdtemp("/tmp/inspect-");
  try {
    if (edits?.length) {
      if (!Array.isArray(edits) || edits.length > 500) throw Error("edits");
      await prepareFonts(dir, { op: "edit", options: { pages: [{ edits }] } });
      await fs.writeFile(dir + "/preview.json", JSON.stringify(edits));
    }
    return (await engine(args, dir, input, 30000)) as Buffer;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

export const dynamic = "force-dynamic";
const deny = (message = "غير مصرح", status = 403): never => {
  throw Response.json({ message }, { status });
};
const name = (s: string) => {
  if (
    !s ||
    s !== s.trim() ||
    s.length > 150 ||
    /[\\/:\x00-\x1f\u202a-\u202e]/.test(s) ||
    /^\.+$/.test(s) ||
    s === "رموز QR"
  )
    deny("اسم غير صالح");
  return s;
};
function headers(n: string, view = false) {
  const m: Record<string, string> = {
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    pdf: "application/pdf",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
    bmp: "image/bmp",
    avif: "image/avif",
    txt: "text/plain;charset=utf-8",
  };
  const type = m[n.toLowerCase().split(".").pop()!];
  return {
    "Content-Type": type || "application/octet-stream",
    "Content-Disposition":
      (view && type && !n.toLowerCase().endsWith(".docx")
        ? "inline"
        : "attachment") +
      "; filename*=UTF-8''" +
      encodeURIComponent(n),
    "Cache-Control": "private,no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
}
type Row = Record<string, any>;
type Data = {
  users: Row[];
  nodes: Row[];
  assets: Row[];
  audit: Row[];
  jobs: Row[];
  settings: Row;
};
const attempts = new Map<string, { n: number; t: number }>();
async function handle(r: Request) {
  const info = { op: "API", sub: "", reported: false };
  try {
    const response = await executeRequest(r, info);
    if (response.status >= 400 && !info.reported) {
      let detail = "";
      if (response.headers.get("content-type")?.includes("application/json"))
        detail = (
          await response
            .clone()
            .json()
            .catch(() => ({}))
        ).message;
      report(info.op, null, response.status, info.sub, detail);
    }
    return response;
  } catch (e) {
    report(info.op, e, 500, info.sub);
    return Response.json({ message: "تعذر إكمال الطلب" }, { status: 500 });
  }
}
async function executeRequest(
  r: Request,
  info: { op: string; sub: string; reported: boolean },
) {
  let uploadDir: string | undefined;
  let prepared: { filePath: string; length: number } | undefined;
  try {
    const u = new URL(r.url),
      get = r.method === "GET",
      p = u.searchParams;
    if (
      !get &&
      (r.headers.get("origin") !== process.env.APP_URL ||
        r.headers.get("x-app") !== "1")
    ) {
      info.op = "ORIGIN";
      deny();
    }
    const session = await getIronSession<{
      id: string;
      epoch: number;
      generation: string;
    }>(await cookies(), {
      password: process.env.SESSION_SECRET!,
      cookieName: "docs",
      ttl: 28800,
      cookieOptions: {
        secure: process.env.APP_URL!.startsWith("https"),
        sameSite: "lax",
      },
    });
    const ok = (v: unknown = {}) => Response.json(v);
    const meta = !get && r.headers.get("x-file-meta");
    if (meta && r.headers.get("content-type") !== "application/octet-stream")
      deny();
    const form =
      !get && r.headers.get("content-type")?.includes("multipart")
        ? await r.formData()
        : null;
    const b = meta
      ? JSON.parse(decodeURIComponent(meta))
      : get
        ? Object.fromEntries(p)
        : form
          ? JSON.parse(String(form.get("data")))
          : await r.json();
    const a = get ? "download" : b.action;
    info.op =
      get && p.has("q")
        ? "QR_OPEN"
        : get && p.has("font")
          ? "FONT"
          : typeof a === "string" && /^[a-z][a-zA-Z]{1,24}$/.test(a)
            ? a
            : "API";
    if (a === "process") info.sub = b.op;
    if (meta && a !== "upload") deny();
    if (a === "logout") {
      session.destroy();
      return ok();
    }
    const execute = async (d: Data) => {
      if (a === "login") {
        const login = String(b.login ?? "").trim();
        const key = login.toLowerCase();
        if (
          !key ||
          key.length > 150 ||
          typeof b.password !== "string" ||
          bcrypt.truncates(b.password)
        )
          deny();
        const ip =
          r.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ||
          "direct";
        if (attempts.size > 10000)
          for (const [id, x] of attempts)
            if (x.t < Date.now() - 600000) attempts.delete(id);
        if (attempts.size > 11000) deny("حاول لاحقًا", 429);
        for (const id of ["user:" + key, "ip:" + ip]) {
          const old = attempts.get(id);
          const v =
            old && old.t > Date.now() - 600000 ? old : { t: Date.now(), n: 0 };
          v.n++;
          attempts.set(id, v);
          if (v.n > (id.startsWith("ip:") ? 80 : 8))
            deny("أعد المحاولة بعد عشر دقائق", 429);
        }
        const x = d.users.find((u) => u.login.toLowerCase() === key);
        if (!x?.enabled || !(await bcrypt.compare(b.password, x.hash)))
          return deny("بيانات الدخول غير صحيحة");
        attempts.delete("user:" + key);
        session.generation = d.settings.session;
        session.id = x.id;
        session.epoch = x.epoch;
        await session.save();
        return ok();
      }
      const account = d.users.find(
        (x) =>
          x.id === session.id &&
          x.enabled &&
          x.epoch === session.epoch &&
          session.generation === d.settings.session,
      );
      const me = account
        ? {
            id: account.id,
            login: account.login,
            admin: account.admin,
            temporary: account.temporary,
          }
        : null;
      if (get && b.q) {
        const code = d.nodes.find(
          (n) =>
            n.kind === "qr" &&
            n.token === b.q &&
            !n.gone &&
            d.users.some((u) => u.id === n.owner && u.enabled),
        );
        const target =
          code &&
          d.nodes.find(
            (n) =>
              n.id === code.target &&
              n.owner === code.owner &&
              n.kind === "file",
          );
        const link: Row | undefined = target && {
          ...target,
          shared: code?.shared,
        };
        if (code && !code.target)
          return new Response("لم يُربط هذا الرمز بملف بعد.", {
            status: 404,
            headers: {
              "Content-Type": "text/plain;charset=utf-8",
              "Cache-Control": "no-store",
            },
          });
        if (!link || link.gone)
          return new Response("حُذف الملف أو لم يعد متاحًا", {
            status: 410,
            headers: { "Content-Type": "text/plain;charset=utf-8" },
          });
        if (!link.shared && (!me || me.temporary || me.id !== link.owner))
          deny("رمز خاص. سجّل الدخول بحساب المالك");
        delete b.job;
        b.id = link.id;
        b.owner = link.owner;
        b.view = 1;
      } else {
        if (!me) return deny("سجّل الدخول", 401);
        if (a === "password" || a === "create" || a === "reset") {
          if (a !== "password" && (!me.admin || me.temporary)) deny();
          if (
            typeof b.password !== "string" ||
            b.password.length < 12 ||
            bcrypt.truncates(b.password)
          )
            deny("كلمة المرور من 12 حرفًا حتى 72 بايت");
          const hash = await bcrypt.hash(b.password, 12);
          if (a === "create") {
            const login = name(b.login.trim());
            if (
              d.users.some((u) => u.login.toLowerCase() === login.toLowerCase())
            )
              deny("اسم المستخدم مسجل مسبقًا");
            const x = addUser(d, login, hash);
            audit(d, me.id, me.id, "إنشاء مستخدم", x.login);
          } else {
            const x =
              d.users.find((u) => u.id === (a === "password" ? me.id : b.id)) ||
              deny();
            if (a === "password" && (await bcrypt.compare(b.password, x.hash)))
              deny("اختر كلمة مختلفة");
            Object.assign(x, {
              hash,
              temporary: a === "reset",
              epoch: x.epoch + 1,
            });
            audit(d, me.id, me.id, "تغيير كلمة المرور", x.login);
          }
          return ok();
        }
        if (me.temporary) return a === "list" ? ok({ me }) : deny();
        if (a === "backups" || a === "restore") {
          if (!me.admin) deny();
          if (a === "backups")
            return ok({
              items: await store().backupNames(),
              revision: store().revision,
            });
          if (
            b.confirm !== "استعادة" ||
            b.revision !== store().revision ||
            typeof b.password !== "string" ||
            !(await bcrypt.compare(b.password, account!.hash))
          )
            deny("تحقق من التأكيد وكلمة المرور وحداثة القائمة");
          try {
            await store().restore(d, b.id);
          } catch (e) {
            report("restore", e);
            return deny(
              "تعذرت الاستعادة. تحقق من توفر الملفات واكتمال المعالجة",
              409,
            );
          }
          audit(d, me.id, me.id, "استعادة", b.id);
          return ok();
        }
        if (["cloudList", "cloudPurge", "cloudRetry"].includes(a)) {
          if (!me.admin) deny();
          if (a === "cloudList") return ok(await cloudInventory(d, !!b.force));
          if (a === "cloudPurge") return ok(await purge(d, me.id, b, deny));
          for (const a of d.assets) if (a.state === "failed") a.state = "trash";
          return ok();
        }
        if (get && typeof b.font === "string") {
          try {
            return new Response(
              new Uint8Array(await fontData(b.font, b.bold === "1")),
              {
                headers: {
                  "Content-Type": "font/ttf",
                  "Cache-Control": "private, max-age=86400",
                },
              },
            );
          } catch (e) {
            report("FONT", e, 404);
            info.reported = true;
            return new Response(null, { status: 404 });
          }
        }
        if (["toggle", "revoke", "role", "renameUser"].includes(a)) {
          if (!me.admin) deny();
          const x = d.users.find((u) => u.id === b.id) || deny();
          if (a === "toggle") x.enabled = !x.enabled;
          if (a === "role") x.admin = !x.admin;
          if (a === "renameUser") {
            const login = name(b.login.trim());
            if (
              d.users.some(
                (u) =>
                  u.id !== x.id &&
                  u.login.toLowerCase() === login.toLowerCase(),
              )
            )
              deny("اسم المستخدم مسجل مسبقًا");
            x.login = login;
          }
          if (!d.users.some((u) => u.enabled && u.admin))
            deny("يجب بقاء مدير فعال واحد على الأقل");
          x.epoch++;
          audit(d, me.id, me.id, a, x.login);
          return ok();
        }
        if (
          b.owner &&
          b.owner !== me.id &&
          (!me.admin || !["list", "download", "upload", "folder"].includes(a))
        )
          deny();
      }
      const o = b.owner || me!.id;
      if (!d.users.some((u) => u.id === o)) deny();
      const log = (action: string, item: string) =>
        audit(d, me?.id || null, o, action, item);
      const nodes: Row[] = d.nodes
        .filter((n) => n.owner === o && !n.gone)
        .map((n) => {
          const asset = d.assets.find(
            (s) => s.node === n.id && s.rev === n.rev && s.state === "ready",
          );
          return { ...n, bytes: asset?.bytes, asset: asset?.id };
        });
      const change = (id: string, fields: Row) =>
        Object.assign(
          d.nodes.find((n) => n.owner === o && n.id === id && !n.gone) ||
            deny(),
          fields,
          { updated: now() },
        );
      const systemDir = nodes.find((x) => x.system_folder);
      const linked = new Set(
        nodes.filter((x) => x.kind === "qr" && x.target).map((x) => x.target),
      );
      const node = (id: string) => nodes.find((x) => x.id === id) || deny();
      const jobs = d.jobs
        .filter((j) => j.owner === o)
        .sort((a, b) => b.updated.localeCompare(a.updated));
      const withSize = (j: Row): Row => ({
        ...j,
        bytes: d.assets.find((s) => s.id === j.result)?.bytes,
      });
      const job = async (id: string) =>
        withSize(jobs.find((j) => j.id === id) || deny());
      if (a === "list" && me) {
        const total = (id: string) =>
          d.assets.reduce(
            (s, x) => s + (x.owner === id && x.state === "ready" ? x.bytes : 0),
            0,
          );
        return ok({
          me,
          total: total(me.id),
          nodes,
          jobs: jobs.map(withSize),
          users: me.admin
            ? d.users
                .map(({ id, login, enabled, admin }) => ({
                  id,
                  login,
                  enabled,
                  admin,
                  bytes: total(id),
                  count: d.nodes.filter(
                    (n) => n.owner === id && !n.gone && n.kind === "file",
                  ).length,
                  folders: d.nodes.filter(
                    (n) => n.owner === id && !n.gone && n.kind === "dir",
                  ).length,
                }))
                .sort((a, b) => b.bytes - a.bytes)
            : [],
          audit: me.admin
            ? d.audit
                .filter((x) => x.owner === o)
                .slice(-100)
                .reverse()
                .map((x) => ({
                  ...x,
                  login: d.users.find((u) => u.id === x.actor)?.login,
                }))
            : [],
          usage: me.admin ? await usage() : null,
        });
      }
      const children = (id: string) => nodes.filter((x) => x.parent === id);
      if (a === "status") return ok(await job(b.id));
      if (a === "lastDraft" || a === "draft") {
        const drafts = d.settings.drafts || {};
        if (a === "lastDraft") return ok({ data: drafts[o] || null });
        const n = node(b.id);
        if (
          n.kind !== "file" ||
          n.rev !== b.rev ||
          b.data?.id !== n.id ||
          b.data.rev !== n.rev ||
          Buffer.byteLength(JSON.stringify(b.data)) > 1000000
        )
          deny("تعذر تأكيد المسودة", 409);
        d.settings.drafts = { ...drafts, [o]: b.data };
        return ok();
      }
      if (a === "cancelJob") {
        const task = jobs.find((j) => j.id === b.id) || deny();
        if (["في الانتظار", "قيد المعالجة"].includes(task.status))
          Object.assign(task, { status: "ألغيت", updated: now() });
        return ok();
      }
      if (a === "restoreVersion") {
        const n = node(b.id);
        if (n.kind !== "file" || n.rev !== b.rev || n.rev <= 1)
          deny("تغير الإصدار أو لا يوجد إصدار سابق", 409);
        const prior =
          d.assets.find(
            (x) =>
              x.owner === o &&
              x.node === n.id &&
              x.rev === n.rev - 1 &&
              x.state === "ready",
          ) || deny();
        uploadDir = await fs.mkdtemp("/tmp/restore-");
        const filePath = uploadDir + "/source";
        await fs.writeFile(filePath, await streamAsset(prior.id));
        if ((await fs.stat(filePath)).size !== prior.bytes)
          deny("تعذر التحقق من الملف السابق");
        const id = await stage(d, o, { filePath, length: prior.bytes });
        Object.assign(
          d.assets.find((x) => x.id === id)!,
          { node: n.id, rev: n.rev + 1 },
        );
        log("استعادة الإصدار السابق", n.name);
        return ok(change(n.id, { rev: n.rev + 1 }));
      }
      if (a === "proof") {
        const j = b.job ? await job(b.job) : null;
        const source = j
          ? { asset: j.result, bytes: j.bytes, name: j.params.name }
          : node(b.id);
        if (
          !source.asset ||
          ext(source.name) !== "pdf" ||
          !Number.isInteger(b.page) ||
          b.page < 0 ||
          b.page >= 150
        )
          deny();
        if (source.bytes > 60000000) deny("الملف أكبر من حد المعاينة", 413);
        const data = await inspect(
          ["inspect", "pdf", "proof", String(b.page)],
          await read(source.asset),
        );
        return ok(JSON.parse(data.toString()));
      }
      if (a === "inspect") {
        const n = node(b.id),
          type = ext(n.name);
        if (!["docx", "pdf"].includes(type)) deny();
        if (n.bytes > 60000000)
          deny(
            "يمكن تخزين الملف وتنزيله. تتجاوز المعاينة والتحرير موارد المعالجة المتاحة (60 ميغابايت).",
            413,
          );
        if (b.thumbs) {
          if (
            type !== "pdf" ||
            !Array.isArray(b.thumbs) ||
            b.thumbs.length > 8 ||
            !b.thumbs.every(
              (i: number) => Number.isInteger(i) && i >= 0 && i < 150,
            )
          )
            deny();
          return ok(
            JSON.parse(
              (
                await inspect(
                  ["inspect", type, "thumbs", JSON.stringify(b.thumbs)],
                  await read(n.asset),
                )
              ).toString(),
            ),
          );
        }
        if (b.page == null) await log("فتح", n.name);
        const data = await inspect(
          [
            "inspect",
            type,
            ...(b.page != null ? [String(Number(b.page))] : []),
            ...(b.rich ? ["rich"] : []),
          ],
          await read(n.asset),
          type === "pdf" && b.rich && b.page != null ? b.edits : undefined,
        );
        return b.page != null && !b.rich
          ? ok("data:image/png;base64," + data.toString("base64"))
          : ok(JSON.parse(data.toString()));
      }
      if (a === "download") {
        if (b.job) {
          const j = await job(b.job);
          if (!j.result) deny();
          await log("تنزيل", j.params.name);
          return new Response(await streamAsset(j.result), {
            headers: headers(j.params.name, !!b.view),
          });
        }
        const x = node(b.id);
        await log(b.view ? "فتح" : "تنزيل", x.name);
        if (x.kind === "dir") {
          const stream = new ReadableStream({
            async start(c) {
              const z = new Zip((err, d, last) => {
                if (err) c.error(err);
                else {
                  c.enqueue(d);
                  if (last) c.close();
                }
              });
              async function walk(n: typeof x, path: string) {
                const dir = n.kind === "dir",
                  key = path + n.name + (dir ? "/" : "");
                const entry = new ZipPassThrough(key);
                z.add(entry);
                if (!dir) {
                  for await (const chunk of await streamAsset(n.asset))
                    entry.push(chunk, false);
                }
                entry.push(new Uint8Array(), true);
                if (dir) {
                  const entries = children(n.id);
                  if (n.system_folder) {
                    const used = new Set(entries.map((x) => x.name));
                    for (const file of nodes.filter(
                      (x) =>
                        x.kind === "file" &&
                        x.parent !== n.id &&
                        linked.has(x.id),
                    )) {
                      let label = file.name,
                        i = 1;
                      while (used.has(label)) label = ++i + " - " + file.name;
                      used.add(label);
                      entries.push({ ...file, name: label });
                    }
                  }
                  for (const child of entries) await walk(child, key);
                }
              }
              try {
                await walk(x, "");
                z.end();
              } catch (e) {
                report("ZIP", e);
                c.error();
              }
            },
          });
          return new Response(stream, { headers: headers(x.name + ".zip") });
        }
        return new Response(await streamAsset(x.asset), {
          headers: headers(x.name, !!b.view),
        });
      }
      if (b.qrUpload && (!systemDir || a !== "upload"))
        deny("مجلد ملفات QR غير متاح");
      const parent = b.qrUpload ? systemDir!.id : b.parent || null;
      if (parent && node(parent).kind !== "dir") deny();
      if (a === "bind") {
        const code = node(b.code),
          file = node(b.id);
        if (code.kind !== "qr" || file.kind !== "file" || code.target)
          deny("تعذر ربط هذا الرمز");
        const updated = change(code.id, { target: file.id });
        await log("ربط رمز", code.name);
        return ok(updated);
      }
      if (a === "retry") {
        const j =
          jobs.find(
            (x) => x.id === b.id && x.tries < 3 && x.status === "تعذرت",
          ) || deny();
        Object.assign(j, {
          status: "في الانتظار",
          error: null,
          updated: now(),
        });
        return ok();
      }
      if (a === "process") {
        if (
          jobs.filter((j) => ["قيد المعالجة", "في الانتظار"].includes(j.status))
            .length >= 10 &&
          !jobs.some((j) => j.id === b.id)
        )
          deny("انتظر اكتمال بعض مهامك", 429);
        if (!Array.isArray(b.ids) || b.ids.length > 30) deny();
        if (
          b.autoSave &&
          !["pdf", "word", "image", "compress", "merge"].includes(b.op)
        )
          deny();
        if (d.jobs.some((j) => j.id === b.id)) {
          await job(b.id);
          return ok();
        }
        const inputs = b.ids.map((id: string) => {
          if (typeof id === "string" && id.startsWith("tmp-")) {
            if (!b.autoSave) deny();
            return (
              temporary(id, o) ||
              deny("انتهت صلاحية المصدر المؤقت، أعد اختياره", 410)
            );
          }
          const n = node(id);
          if (n.kind !== "file") deny();
          return { name: n.name, asset: n.asset, bytes: n.bytes };
        });
        if (
          !inputs.length ||
          inputs.length > 30 ||
          inputs.reduce((s: number, x: { bytes: number }) => s + x.bytes, 0) >
            60000000
        )
          deny(
            "المعالجة تدعم حتى 30 ملفًا بمجموع 60 ميغابايت. يبقى الملف قابلًا للتخزين والتنزيل.",
          );
        const allowed: Record<string, string[]> = {
          merge: ["pdf"],
          compress: ["pdf"],
          word: ["pdf"],
          edit: ["pdf"],
          docedit: ["docx"],
          wordpdf: ["docx"],
          pdf: [...raster, "docx"],
          image: raster,
        };
        if (
          !Object.hasOwn(allowed, b.op) ||
          inputs.some(
            (x: { name: string }) => !allowed[b.op].includes(ext(x.name)),
          ) ||
          (inputs.length > 1 &&
            b.op !== "merge" &&
            (b.op !== "pdf" ||
              inputs.some((x: { name: string }) => ext(x.name) === "docx")))
        )
          deny("اختر ملفات مناسبة للأداة");
        if (b.op === "compress") {
          const { mode, dpi = 150, quality = 75, targetMB } = b.options || {};
          if (!["normal", "medium", "high", "custom"].includes(mode))
            deny("اختر مستوى الضغط");
          if (mode === "custom") {
            const limit = Number(targetMB || 0);
            if (
              !Number.isInteger(dpi) ||
              dpi < 72 ||
              dpi > 300 ||
              !Number.isInteger(quality) ||
              quality < 35 ||
              quality > 95
            )
              deny("اختر دقة من 72 إلى 300 وجودة من 35 إلى 95");
            if (
              !Number.isFinite(limit) ||
              limit < 0 ||
              limit > 100 ||
              (limit > 0 && limit < 0.000001)
            )
              deny("حجم الضغط المطلوب غير صالح");
          }
        }
        if (b.qr && node(b.qr).kind !== "qr") deny();
        if (b.options?.rev && node(b.ids[0]).rev !== b.options.rev) {
          const prior = d.assets.find(
            (x) =>
              x.node === b.ids[0] &&
              x.owner === o &&
              x.rev === b.options.rev &&
              x.state === "ready",
          );
          if (!prior) return deny("الإصدار غير متاح");
          inputs[0].asset = prior.id;
          inputs[0].bytes = prior.bytes;
        }
        if (b.op === "image" && !imageOutput.includes(b.options?.format))
          deny("صيغة الصورة غير صالحة");
        const photos = b.options?.photos ?? [];
        if (!Array.isArray(photos) || photos.length > 8)
          deny("يمكن إدراج ثماني صور في كل عملية");
        const pictures = photos.map((photo: { id: string }) => {
          const file = node(photo.id);
          if (file.kind !== "file" || !raster.includes(ext(file.name)))
            deny("اختر صورة من ملفاتك");
          return { asset: file.asset, bytes: file.bytes };
        });
        if (
          pictures.reduce(
            (sum: number, x: { bytes: number }) => sum + x.bytes,
            0,
          ) > 40000000
        )
          deny("مجموع الصور يتجاوز 40 ميغابايت");
        const params = {
          pictures,
          inputs,
          op: b.op,
          options: b.options || {},
          name:
            b.op === "image"
              ? "نتيجة." + b.options.format
              : b.op === "word" || b.op === "docedit"
                ? "نتيجة.docx"
                : "نتيجة.pdf",
          qr: b.qr ? node(b.qr).asset : null,
          autoSave: b.autoSave === true,
          destination: b.autoSave ? parent : null,
          source: inputs[0].temp ? null : b.ids[0],
          rev: inputs[0].temp ? null : (b.options?.rev ?? node(b.ids[0]).rev),
        };
        if (
          typeof b.id !== "string" ||
          !/^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(
            b.id,
          )
        )
          deny();

        d.jobs.push({
          id: b.id,
          owner: o,
          params,
          status: "في الانتظار",
          updated: now(),
          tries: 0,
          result: null,
          error: null,
          saved: null,
        });
        await log(b.op, inputs[0].name);
        return ok();
      }
      if (["move", "rename", "delete", "share"].includes(a)) {
        const n = node(b.id);
        if (n.system_folder)
          deny("مجلد النظام محمي من الحذف والنقل وإعادة التسمية");
        if (a === "delete") {
          if (linked.has(n.id))
            deny("احذف الرموز المرتبطة بهذا الملف قبل حذفه");
          if (children(n.id).length) deny("أفرغ المجلد أولًا");
          if (active(d, [n.id])) deny("انتظر اكتمال المعالجة");
          change(n.id, { gone: true, shared: false });
          discard(d, [n.id]);
          if (d.settings.drafts?.[o]?.id === n.id) delete d.settings.drafts[o];
        }
        if (a === "rename") {
          if (n.kind !== "dir" && ext(n.name) !== ext(b.name))
            deny("احتفظ بالامتداد");
          if (
            children(n.parent).some((x) => x.id !== n.id && x.name === b.name)
          )
            deny("الاسم مستخدم");
          change(n.id, { name: name(b.name) });
        }
        if (a === "share" && !n.target) deny("اربط الرمز بملف أولًا");
        if (a === "share") change(n.id, { shared: !n.shared });
        if (a === "move") {
          if (n.kind === "qr") deny();
          for (let i = parent; i; i = node(i).parent) if (i === n.id) deny();
          if (children(parent).some((x) => x.id !== n.id && x.name === n.name))
            deny("الاسم مستخدم");
          change(n.id, { parent });
        }
        log(a, n.name);
        return ok();
      }
      if (!["upload", "folder", "qr", "save"].includes(a)) deny();
      const kind = a === "folder" ? "dir" : a === "qr" ? "qr" : "file";
      let title = name(b.name);
      const j = a === "save" ? await job(b.job) : null;
      if (j && (!j.result || j.saved || ext(title) !== ext(j.params.name)))
        deny("تحقق من النتيجة والامتداد");
      const target = a === "qr" && b.id ? node(b.id) : null;
      if (
        a === "qr" &&
        ((target && target.kind !== "file") || ext(title) !== "png" || parent)
      )
        deny();
      const token = a === "qr" ? randomBytes(24).toString("hex") : null;
      let old = children(parent).find((x) => x.name === title);
      if (old?.system_folder) deny("هذا الاسم محجوز لمجلد النظام");
      if (old && kind === "dir" && old.kind === "dir") return ok(old);
      if (b.version && j) {
        old = node(j.params.source);
        if (old.rev !== j.params.rev || ext(old.name) !== ext(title))
          deny("تعارض الإصدار، افتح أحدث إصدار أو احفظ نسخة", 409);
      } else if (
        old &&
        (!b.replace || kind !== "file" || old.kind !== "file")
      ) {
        let i = 1;
        while (children(parent).some((x) => x.name === title))
          title = ++i + " - " + b.name;
        old = undefined;
      }
      let asset = j?.result || null;
      if (a === "upload") {
        if (!prepared) deny();
        asset = await stage(d, o, prepared);
      }
      if (token) asset = await stage(d, o, await qr(token));
      const result: Row = old
        ? change(old.id, { rev: old.rev + 1 })
        : {
            id: crypto.randomUUID(),
            owner: o,
            parent,
            name: title,
            kind,
            target: target?.id || null,
            token,
            rev: 1,
            shared: false,
            gone: false,
            updated: now(),
          };
      if (!old) d.nodes.push(result);
      if (j) (jobs.find((x) => x.id === j.id) || deny()).saved = result.id;
      if (asset)
        Object.assign(
          d.assets.find(
            (x) =>
              x.id === asset && x.owner === o && x.state === "ready" && !x.node,
          ) || deny(),
          { node: result.id, rev: result.rev },
        );
      if (j && d.settings.drafts?.[o]?.id === j.params.source)
        delete d.settings.drafts[o];
      await log(a, title);
      return ok(result);
    };
    if (
      [
        "proof",
        "lastDraft",
        "list",
        "status",
        "cloudList",
        "backups",
        "login",
      ].includes(a) ||
      (a === "inspect" && b.thumbs)
    )
      return await execute(store().current);
    if (a === "upload") {
      const current = store().current;
      const actor = current.users.find(
        (u: Row) =>
          u.id === session.id &&
          u.epoch === session.epoch &&
          u.enabled &&
          !u.temporary &&
          session.generation === current.settings.session,
      );
      if (!actor || (b.owner && b.owner !== actor.id && !actor.admin)) deny();
      const type = ext(name(b.name));
      const stream = meta ? r.body : (form?.get("file") as File)?.stream();
      if (!stream) return deny("لم يصل الملف", 400);
      if (Number(r.headers.get("content-length")) > 104857600)
        deny("يتجاوز الملف حد الطلب الواحد لدى Cloudinary", 413);
      uploadDir = await fs.mkdtemp("/tmp/upload-");
      const filePath = uploadDir + "/source";
      await fs.writeFile(filePath, stream as any, {
        mode: 0o600,
        signal: r.signal,
      });
      const length = (await fs.stat(filePath)).size;
      if (length > 104857600)
        deny("يتجاوز الملف حد الطلب الواحد لدى Cloudinary", 413);
      if (
        !length ||
        (meta &&
          r.headers.has("content-length") &&
          Number(r.headers.get("content-length")) !== length)
      )
        deny("ملف فارغ أو رفع غير مكتمل", 400);
      if (b.toolInput && (b.owner || length > 60000000))
        deny("حجم ملف المعالجة يتجاوز الحد", 413);
      let pages = 0;
      try {
        const checked = await engine(
          ["checkfile", type],
          uploadDir,
          null,
          120000,
        );
        if (type === "pdf") pages = Number(checked?.toString());
      } catch (e: any) {
        report("CHECK", e, 422);
        info.reported = true;
        deny(
          e.message === "protected"
            ? "ملف PDF محمي بكلمة مرور. ارفع نسخة غير محمية"
            : e.message === "timeout"
              ? "انتهت مهلة فحص الملف"
              : "صيغة غير مدعومة أو ملف تالف أو محتوى نشط",
          422,
        );
      }
      if (b.toolInput) {
        const temp = register(actor!.id, b.name, length, uploadDir);
        if (!temp) deny("مساحة التحويل المؤقتة مشغولة، حاول لاحقًا", 429);
        uploadDir = undefined;
        return ok({ id: temp, name: b.name, bytes: length, pages });
      }
      prepared = { filePath, length };
    }
    return await store().transaction(execute);
  } catch (e) {
    if (e instanceof Response) return e;
    const failure = (e ?? {}) as any;
    report(
      info.op,
      failure,
      failure.message === "overflow"
        ? 422
        : failure.code === "ENOSPC"
          ? 507
          : failure.http_code
            ? 502
            : 500,
      info.sub,
    );
    info.reported = true;
    if (failure.message === "overflow")
      return Response.json(
        { message: "لا يتسع الموضع للنص. اختصره أو صغّر الخط." },
        { status: 422 },
      );
    if (failure.code === "ENOSPC")
      return Response.json(
        { message: "مساحة الخادم المؤقتة غير كافية" },
        { status: 507 },
      );
    if (failure.http_code)
      return Response.json(
        {
          message:
            failure.http_code === 413
              ? "رفض Cloudinary الحجم المسموح للطلب الواحد"
              : "رفض التخزين الطلب، رمز " + Number(failure.http_code),
        },
        { status: 502 },
      );
    return Response.json(
      { message: "تعذر التنفيذ، تحقق من الاسم والتخزين والاتصال" },
      { status: 500 },
    );
  } finally {
    if (uploadDir)
      await fs
        .rm(uploadDir, { recursive: true, force: true })
        .catch((e) => report("CLEANUP", e));
  }
}
function ext(n: string) {
  return n.split(".").pop()!.toLowerCase();
}
export { handle as POST, handle as GET };
