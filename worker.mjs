import { prepareFonts } from "./fontService.mjs";
import { store, stage, clean, read } from "./core.mjs";
import fs from "node:fs/promises";
import { engine } from "./runner.mjs";
import { now, assetKey } from "./state.mjs";
async function work() {
  if (!store().current.jobs.some((j) => j.status === "في الانتظار"))
    return false;
  const j = await store().transaction(async (d) => {
    const row = d.jobs.find((j) => j.status === "في الانتظار");
    if (!row) return;
    row.outputId ||= crypto.randomUUID();
    return Object.assign(row, {
      status: "قيد المعالجة",
      updated: now(),
      tries: row.tries + 1,
    });
  });
  if (!j) return false;
  const dir = await fs.mkdtemp("/tmp/docs-"),
    p = j.params;
  let error = "تعذر الوصول للتخزين";
  try {
    error =
      "تعذر تحميل الخط من Google Fonts. أعد المحاولة أو اختر خطًا محليًا. الحد 16 نمطًا شبكيًا لكل ملف.";
    await prepareFonts(dir, p);
    error = "تعذر الوصول للتخزين";
    await fs.writeFile(dir + "/params", JSON.stringify(p));
    for (const [i, v] of p.inputs.entries()) {
      const ext = v.name.split(".").pop().toLowerCase();
      if (!/^[a-z0-9]+$/.test(ext)) throw Error();
      await fs.writeFile(dir + "/" + i + "." + ext, await read(v.asset));
    }
    for (const [index, photo] of (p.pictures || []).entries())
      await fs.writeFile(dir + "/photo" + index, await read(photo.asset));
    if (p.qr) await fs.writeFile(dir + "/qr.png", await read(p.qr));
    error = "تعذرت المعالجة، تحقق من الصيغة والصفحات والموضع وسلامة الملف";
    await engine(["run"], dir, null, 180000);
    error = "تعذر حفظ الناتج في التخزين";
    const bytes = await fs.readFile(dir + "/out." + p.name.split(".").pop());
    await store().transaction(async (d) => {
      const row = d.jobs.find(
        (v) =>
          v.id === j.id && v.tries === j.tries && v.status === "قيد المعالجة",
      );
      if (!row) throw Error();
      if (j.tries > 1 && (await store().io.exists(assetKey(j.outputId)))) {
        const data = await read(j.outputId);
        if (!data.length) throw Error();
        d.assets.push({
          id: j.outputId,
          owner: j.owner,
          bytes: data.length,
          state: "ready",
          node: null,
          created: now(),
        });
      } else await stage(d, j.owner, bytes, j.outputId);
      Object.assign(row, {
        status: "اكتملت",
        updated: now(),
        result: j.outputId,
        error: null,
      });
    });
  } catch (e) {
    if (e.message === "timeout") error = "انتهت مهلة المعالجة";
    await store().transaction(async (d) => {
      const row = d.jobs.find(
        (v) => v.id === j.id && v.tries === j.tries && !v.result,
      );
      if (row) Object.assign(row, { status: "تعذرت", updated: now(), error });
    });
  } finally {
    await fs.rm(dir, { force: true, recursive: true });
  }
  return true;
}
export async function recover(state) {
  await state.transaction(async (d) => {
    for (const j of d.jobs)
      if (j.status === "قيد المعالجة") {
        j.status = j.tries < 3 ? "في الانتظار" : "تعذرت";
        j.error = j.tries < 3 ? null : "توقف الخادم أثناء المعالجة";
        j.updated = now();
      }
  });
}
export async function startWorker() {
  await recover(store());
  let closing = false;
  const loop = (async () => {
    while (!closing) {
      try {
        if (await work()) continue;
        await clean();
      } catch {
        console.error("تعذّر تأكيد حفظ مهمة المعالجة");
      }
      await new Promise((r) => setTimeout(r, 850));
    }
  })();
  return async () => {
    closing = true;
    await loop;
  };
}
