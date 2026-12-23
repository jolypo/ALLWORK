import { cloudInventory, purge, active } from "../../cloudAdmin.mjs";
import { fontData, prepareFonts } from "../../fontService.mjs";
import { raster, imageOutput } from "../formats";
import { cookies } from "next/headers";
import { getIronSession } from "iron-session";
import bcrypt from "bcryptjs";
import { store, discard, stage, read, qr, usage } from "../../core.mjs";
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
    return (await engine(args, dir, input, 8000)) as Buffer;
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
      (view && type ? "inline" : "attachment") +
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
  try {
    const u = new URL(r.url),
      get = r.method === "GET",
      p = u.searchParams;
    if (
      !get &&
      (r.headers.get("origin") !== process.env.APP_URL ||
        r.headers.get("x-app") !== "1")
    )
      deny();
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
    const form =
      !get && r.headers.get("content-type")?.includes("multipart")
        ? await r.formData()
        : null;
    const b = get
      ? Object.fromEntries(p)
      : form
        ? JSON.parse(String(form.get("data")))
        : await r.json();
    const a = get ? "download" : b.action;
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
          } catch {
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
          } catch {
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
      if (a === "inspect") {
        const n = node(b.id),
          type = ext(n.name);
        if (!["docx", "pdf"].includes(type)) deny();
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
          return new Response(new Uint8Array(await read(j.result)), {
            headers: headers(j.params.name),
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
                entry.push(
                  dir ? new Uint8Array() : new Uint8Array(await read(n.asset)),
                  true,
                );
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
              } catch {
                c.error();
              }
            },
          });
          return new Response(stream, { headers: headers(x.name + ".zip") });
        }
        return new Response(new Uint8Array(await read(x.asset)), {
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
        const inputs = b.ids.map((id: string) => {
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
          deny("تجاوز حد المعالجة");
        const allowed: Record<string, string[]> = {
          merge: ["pdf"],
          compress: ["pdf"],
          word: ["pdf"],
          edit: ["pdf"],
          docedit: ["docx"],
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
          source: b.ids[0],
          rev: b.options?.rev ?? node(b.ids[0]).rev,
        };
        if (
          typeof b.id !== "string" ||
          !/^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(
            b.id,
          )
        )
          deny();
        if (d.jobs.some((j) => j.id === b.id)) {
          await job(b.id);
          return ok();
        }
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
        const file = form!.get("file") as File;
        if (!file.size || file.size > 20000000) deny("حد الملف 20 ميغابايت");
        const buf = Buffer.from(await file.arrayBuffer());
        try {
          await inspect(["check", ext(title)], buf);
        } catch {
          deny("صيغة غير مدعومة أو ملف تالف أو محمي أو محتوى نشط");
        }
        asset = await stage(d, o, buf);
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
      await log(a, title);
      return ok(result);
    };
    if (
      ["list", "status", "cloudList", "backups", "login"].includes(a) ||
      (a === "inspect" && b.thumbs)
    )
      return await execute(store().current);
    return await store().transaction(execute);
  } catch (e) {
    if (e instanceof Response) return e;
    return Response.json(
      { message: "تعذر التنفيذ، تحقق من الاسم والتخزين والاتصال" },
      { status: 500 },
    );
  }
}
function ext(n: string) {
  return n.split(".").pop()!.toLowerCase();
}
export { handle as POST, handle as GET };
