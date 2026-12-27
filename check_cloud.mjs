import { randomUUID, randomBytes } from "node:crypto";
try {
  const { remote, config } = await import("./cloudStorage.mjs");

  if (config.missing.length) {
    console.error("تحقق من متغيرات الخادم", config.missing.join(", "));
    process.exitCode = 1;
  } else {
    const info = await remote.usage();
    if (!info.storage && !info.credits) throw Error();
    console.log("نجح الاتصال بحساب Cloudinary وقراءة الاستهلاك");
    if (process.argv.includes("--roundtrip")) {
      const id = "QR_DOCUMENTS/user_files/" + randomUUID(),
        bytes = randomBytes(128);
      try {
        await remote.writeKey(id, bytes);
        if (!(await remote.readKey(id)).equals(bytes)) throw Error();
        console.log("نجح رفع ملف الاختبار الخاص واسترجاع محتواه");
      } finally {
        try {
          await remote.removeKey(id);
          console.log("اكتمل تنظيف ملف الاختبار");
        } catch {
          console.error("تعذّر تأكيد تنظيف ملف الاختبار", id);
          process.exitCode = 1;
        }
      }
    }
  }
} catch (e) {
  console.error(
    "فشل فحص Cloudinary. تحقق من بيانات الحساب والصلاحيات والاتصال وتسليم الملفات الخاصة.",
  );
  process.exitCode = 1;
}
