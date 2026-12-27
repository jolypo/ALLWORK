import { copyInput, release } from "./temporary.mjs";
import { report, trace } from "./diagnostics.mjs";
import { prepareFonts } from "./fontService.mjs";
import { store, stage, clean, read, streamAsset } from "./core.mjs";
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
  let phase = "FONT";
  let error = "تعذر الوصول للتخزين";
  try {
    error =
      "تعذر تحميل الخط من Google Fonts. أعد المحاولة أو اختر خطًا محليًا. الحد 16 نمطًا شبكيًا لكل ملف.";
    await prepareFonts(dir, p);
    phase = "INPUT";
    error = "تعذر الوصول للتخزين";
    await fs.writeFile(dir + "/params", JSON.stringify(p));
    for (const [i, v] of p.inputs.entries()) {
      const ext = v.name.split(".").pop().toLowerCase();
      if (!/^[a-z0-9]+$/.test(ext)) throw Error();
      const dest = dir + "/" + i + "." + ext;
      if (v.temp) await copyInput(v.temp, j.owner, dest);
      else await fs.writeFile(dest, await streamAsset(v.asset));
    }
    for (const [index, photo] of (p.pictures || []).entries())
      await fs.writeFile(dir + "/photo" + index, await read(photo.asset));
    if (p.qr) await fs.writeFile(dir + "/qr.png", await read(p.qr));
    error = "تعذرت المعالجة، تحقق من الصيغة والصفحات والموضع وسلامة الملف";
    phase = "ENGINE";
    await engine(["run"], dir, null, 180000);
    phase = "OUTPUT";
    error = "تعذر حفظ الناتج في التخزين";
    const filePath = dir + "/out." + p.name.split(".").pop();
    const compression =
      p.op === "compress" &&
      p.options.mode === "custom" &&
      Number(p.options.targetMB) > 0
        ? JSON.parse(await fs.readFile(dir + "/compression.json", "utf8"))
        : null;
    const bytes = { filePath, length: (await fs.stat(filePath)).size };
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
      if (p.autoSave) {
        const parent = d.nodes.some(
          (n) =>
            n.owner === j.owner &&
            n.kind === "dir" &&
            !n.gone &&
            n.id === p.destination,
        )
          ? p.destination
          : null;
        const suffix = p.name.split(".").pop();
        const base =
          p.inputs[0].name
            .replace(/\.[^.]+$/, "")
            .slice(0, 125)
            .trim() || "نتيجة";
        const stem = p.op === "compress" ? base + " - مضغوط" : base;
        let name = stem + "." + suffix,
          sequence = 1;
        while (
          d.nodes.some(
            (n) =>
              n.owner === j.owner &&
              !n.gone &&
              n.parent === parent &&
              n.name === name,
          )
        )
          name = stem + " (" + ++sequence + ")." + suffix;
        const id = crypto.randomUUID();
        d.nodes.push({
          id,
          name,
          parent,
          owner: j.owner,
          kind: "file",
          rev: 1,
          gone: false,
          shared: false,
          updated: now(),
        });
        Object.assign(
          d.assets.find((a) => a.id === j.outputId),
          { node: id, rev: 1 },
        );
        row.saved = id;
      }
      if (compression && compression.bytes === bytes.length)
        row.compression = compression;
      Object.assign(row, {
        status: "اكتملت",
        updated: now(),
        result: j.outputId,
        error: null,
      });
    });
    for (const v of p.inputs) if (v.temp) await release(v.temp, j.owner);
  } catch (e) {
    report(phase, e, 0, p.op);
    const reason = {
      expiredInput:
        "انتهت صلاحية الملف المؤقت بعد إعادة تشغيل الخادم أو مرور 30 دقيقة. أعد اختيار الملف.",
      office:
        "لم يتمكن LibreOffice من إنشاء PDF. تحقق من فتح مستند Word ثم احفظه بصيغة DOCX وأعد المحاولة.",
      officeInvalid: "أنشأ محرك Word ملف PDF غير قابل للفتح. لم يُحفظ الناتج.",
      officeMemory: "تعذر بدء LibreOffice ضمن الذاكرة المتاحة. جرّب ملفًا أصغر.",
      ocr: "تعذرت قراءة النص المصور. تحقق من حزم OCR.",
      engineKilled: "أوقف الخادم المعالجة. تحقق من الذاكرة ووقت المعالج.",
      ENOMEM: "الذاكرة المتاحة لا تكفي لمعالجة الملف.",
      ENOSPC: "مساحة القرص المؤقت لا تكفي للتحويل.",
      missingModule: "تنقص مكتبة في بيئة المعالجة. راجع بناء Docker.",
      invalidDocument: "لم يجتز المستند فحص المحرك. راجع تنسيقه وعدد صفحاته.",
    };
    if (Object.hasOwn(reason, e.message)) error = reason[e.message];
    else if (
      phase === "ENGINE" &&
      p.inputs[0].name.toLowerCase().endsWith(".docx") &&
      p.op === "pdf"
    )
      error = "تعذر تصدير Word إلى PDF. راجع سجل ENGINE في Render.";
    if (e.message === "overflow")
      error = "النص البديل لا يتّسع دون تداخل. اختصره أو صغّر الخط.";
    if (e.http_code === 413)
      error = "رفض Cloudinary حجم الناتج وفق حدود الحساب";
    if (e.message === "timeout") error = "انتهت مهلة المعالجة";
    await store().transaction(async (d) => {
      const row = d.jobs.find(
        (v) => v.id === j.id && v.tries === j.tries && !v.result,
      );
      if (row && row.status === "قيد المعالجة")
        Object.assign(row, { status: "تعذرت", updated: now(), error });
    });
  } finally {
    await fs
      .rm(dir, { force: true, recursive: true })
      .catch((e) => report("CLEANUP", e));
  }
  return true;
}
export async function recover(state) {
  await state.transaction(async (d) => {
    for (const j of d.jobs)
      if (j.status === "قيد المعالجة") {
        report("RECOVER", Error("INTERRUPTED"), 0, j.params?.op);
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
        if (await trace(work)) continue;
        await trace(clean);
      } catch (e) {
        report("WORKER", e);
      }
      await new Promise((r) => setTimeout(r, 850));
    }
  })();
  return async () => {
    closing = true;
    await loop;
  };
}
