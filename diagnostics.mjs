// Closed vocabulary only. Never serialize request, response, raw provider errors or paths.
import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { writeSync } from "node:fs";
const ctx = (process.__docsLogContext ??= new AsyncLocalStorage());
export function trace(fn) {
  return ctx.run({ id: randomUUID().slice(0, 12) }, fn);
}
export const traceId = () => ctx.getStore()?.id;
const operations = {
  ENVIRONMENT: "قراءة متغيرات البيئة",
  MISSING: "متغيرات مطلوبة مفقودة، أضفها إلى Environment",
  TRAILING_BACKSLASH: "احذف الشرطة المائلة العكسية من نهاية القيمة",
  APP_URL: "تحقق من رابط APP_URL أو RENDER_EXTERNAL_URL",
  SESSION_SECRET: "استخدم سر جلسات مستقلًا من 32 حرفًا على الأقل",
  DATA_ENCRYPTION_KEY: "تحقق من مفتاح التشفير الأصلي وطوله 32 حرفًا على الأقل",
  INITIAL_ADMIN_PASSWORD:
    "تحقق من كلمة مرور المدير المؤقتة من 7 أحرف إلى 72 بايت",
  INITIAL_USER1_PASSWORD: "تحقق من كلمة مرور المستخدم الأول",
  INITIAL_USER2_PASSWORD: "تحقق من كلمة مرور المستخدم الثاني",
  STORAGE_INIT: "تهيئة التخزين",
  CLOUD_READ_REVISION: "قراءة إصدار البيانات",
  REVISION_JSON: "فك بنية JSON",
  DECRYPT_CHECK_ORIGINAL_DATA_ENCRYPTION_KEY:
    "تعذر فك التشفير، استرجع المفتاح الأصلي ولا تحذف البيانات",
  REVISION_SCHEMA: "تحقق من توافق مخطط البيانات",
  VALIDATE_SNAPSHOT_AND_UNIQUE_USERNAMES:
    "تحقق من سلامة البيانات وعدم تكرار أسماء الدخول",
  CLOUD_UPLOAD_REVISION: "رفع نسخة بيانات النظام إلى Cloudinary",
  CLOUD_VERIFY_REVISION: "إعادة قراءة النسخة والتحقق من سلامتها",
  CLOUD_LIST_REVISIONS: "قراءة قائمة الإصدارات من Cloudinary",
  REVISION_SEQUENCE: "التحقق من تسلسل الإصدارات",
  CLOUD_CHECK_REVISION: "التحقق من وجود إصدار أحدث",
  CLOUD_CHECK_EMPTY_SYSTEM: "التأكد من خلو مساحة النظام قبل التهيئة",
  NEXT_PREPARE: "تهيئة Next.js",
  WORKER_RECOVERY: "استعادة مهام المعالجة",
  LISTEN: "فتح منفذ الخدمة",
  READY: "الخادم جاهز لاستقبال الطلبات",
  STOP: "إيقاف الخدمة",
  FATAL: "خطأ غير معالج في الخادم",
  HTTP: "استقبال طلب ويب",
  HEALTH: "فحص جاهزية الخدمة",
  API: "معالجة طلب الواجهة",
  ORIGIN: "تحقق من تطابق نطاق الموقع مع APP_URL وترويسة الطلب",
  ZIP: "بث أرشيف المجلد",
  CLEANUP: "تنظيف الملفات المؤقتة",
  WORKER: "متابعة طابور المهام",
  RECOVER: "استعادة مهمة توقفت أثناء التنفيذ",
  FONT: "تحميل الخطوط",
  INPUT: "قراءة ملفات المهمة",
  ENGINE: "تشغيل محرك المستندات",
  OUTPUT: "حفظ ناتج المعالجة",
  CHECK: "فحص الملف المرفوع",
  USAGE: "قراءة استهلاك Cloudinary",
  TRASH: "حذف أصل من التخزين",
  DATA: "حفظ الحالة المشفرة",
  ASSET: "رفع أصل خاص",
  STREAM: "بث الملف",
  BACKUP: "حفظ النسخة الاحتياطية",
  QR_OPEN: "فتح رابط QR",
  login: "تسجيل الدخول",
  logout: "تسجيل الخروج",
  list: "عرض الملفات والجلسة",
  create: "إنشاء حساب",
  password: "تغيير كلمة المرور",
  reset: "إعادة تعيين كلمة المرور",
  toggle: "تغيير حالة الحساب",
  role: "تغيير الصلاحيات",
  revoke: "إلغاء الجلسات",
  renameUser: "تغيير اسم الدخول",
  backups: "قائمة النسخ الاحتياطية",
  restore: "استعادة البيانات",
  cloudList: "جرد التخزين",
  cloudPurge: "تفريغ التخزين",
  cloudRetry: "إعادة محاولة الحذف",
  upload: "رفع ملف",
  download: "تنزيل ملف",
  qr: "إنشاء رمز QR",
  bind: "ربط رمز",
  share: "تعديل المشاركة",
  folder: "إنشاء مجلد",
  rename: "تسمية عنصر",
  move: "نقل عنصر",
  delete: "حذف عنصر",
  inspect: "فتح مستند",
  proof: "معاينة صفحة",
  draft: "حفظ المسودة",
  lastDraft: "استرجاع المسودة",
  process: "طلب معالجة",
  status: "متابعة المهمة",
  save: "حفظ النتيجة",
  restoreVersion: "استعادة إصدار سابق",
  cancelJob: "إلغاء المهمة",
  retry: "إعادة المحاولة",
  word: "تحويل إلى Word",
  wordpdf: "تصدير Word",
  pdf: "تحويل إلى PDF",
  merge: "دمج PDF",
  edit: "تحرير PDF",
  docedit: "تحرير Word",
  compress: "ضغط PDF",
  image: "تحويل صورة",
};
const reasons = {
  ACCOUNT_RESTRICTED: "تحقق من حالة حساب Cloudinary وإشعارات التقييد",
  LIMIT: "راجع حدود الخطة والاستهلاك ومعدل الطلبات",
  IP_RESTRICTION: "تحقق من عناوين الشبكة المسموح بها",
  SIGNATURE_OR_TIME: "راجع التوقيع ووقت الخادم",
  API_CREDENTIALS: "تحقق من أن مفاتيح Cloudinary تخص البيئة نفسها",
  UPLOAD_PRESET: "راجع إعداد الرفع لدى المزود",
  FILE_OR_RESOURCE_TYPE: "راجع السماح برفع نوع الملف raw",
  DELIVERY_TYPE: "تحقق من السماح بالتخزين المحمي authenticated",
  PERMISSION: "راجع صلاحية العملية للمفتاح المستخدم",
  invalidCloud: "راجع اسم بيئة Cloudinary، أدخل الاسم فقط دون رابط أو مسافات",
  HTML_REJECTION:
    "وصل رد HTML، تحقق من قيود الشبكة ومصدر الطلب مع دعم Cloudinary",
  EDGE_REJECTION:
    "تشير الاستجابة إلى حظر على مستوى الشبكة، راجع دعم المزود مع وقت الطلب",
  ASSET_NAME: "راجع سياسة أسماء الملفات والمجلدات لدى المزود",
  FEATURE_DISABLED: "العملية غير مفعلة، تحقق من إعدادات الحساب أو مزايا الخطة",
  FORBIDDEN: "راجع قيود الحساب ورفع الملفات الخاصة",
  UNCLASSIFIED: "لم يحدد المزود سببًا معروفًا، راجع سجل Cloudinary",
  ENOSPC: "نفدت مساحة التخزين المؤقت، راجع القرص",
  ENOMEM: "الذاكرة غير كافية، قلل حجم المهمة",
  EADDRINUSE: "المنفذ مشغول، راجع PORT",
  EACCES: "تحقق من صلاحيات النظام",
  ENOENT: "ملف أو برنامج غير موجود، تحقق من صورة Docker",
  ECONNRESET: "انقطع الاتصال",
  ENOTFOUND: "تعذر العثور على عنوان الخدمة",
  EAI_AGAIN: "فشل مؤقت في حل اسم النطاق",
  ECONNREFUSED: "رُفض الاتصال بالخدمة",
  ETIMEDOUT: "انتهت مهلة الاتصال",
  UND_ERR_CONNECT_TIMEOUT: "انتهت مهلة الاتصال",
  ERR_INVALID_URL: "الرابط غير صالح",
  ERR_SOCKET_BAD_PORT: "قيمة PORT غير صالحة",
  timeout: "انتهت المهلة، جرب ملفًا أصغر",
  overflow: "النص لا يتسع في موضعه",
  protected: "ملف محمي أو عملية محظورة",
  engine: "تعذر تنفيذ محرك المستندات، تحقق من الملف وموارد الحاوية",
  engineLimit: "تجاوزت المعاينة حجم الإخراج المسموح",
  engineKilled: "توقف المحرك بإشارة، تحقق من حدود الذاكرة والمعالج",
  font: "تحقق من توفر الخط والاتصال بخدمة الخطوط",
  Busy: "الطابور ممتلئ، أعد المحاولة لاحقًا",
  Blocked: "تعذر تأكيد الحفظ، تحقق من التخزين ثم أعد التشغيل",
  invalid: "البيانات غير مكتملة أو غير متوافقة",
  conflict:
    "تعذر التحقق من الأصل أو يوجد تعارض كتابة، تحقق من تشغيل نسخة واحدة",
  parse: "تعذر قراءة بنية البيانات",
  ABORT_ERR: "انقطع الطلب قبل اكتماله",
  400: "تحقق من بيانات الطلب",
  401: "تحقق من بيانات الدخول أو صلاحية الجلسة",
  403: "الطلب غير مصرح به، تحقق من الصلاحيات والملكية",
  404: "العنصر غير موجود",
  409: "تعارض في البيانات، حدّث الصفحة",
  410: "الملف لم يعد متاحًا",
  413: "تجاوز الحجم الحد المسموح",
  422: "تعذر فحص الملف أو تطبيق التعديل",
  429: "طلبات كثيرة، أعد المحاولة لاحقًا",
  500: "تعذر التنفيذ، راجع المرحلة وموضع الخطأ",
  502: "فشل الاتصال بخدمة خارجية",
  503: "الخدمة غير جاهزة، راجع أخطاء بدء التشغيل والحفظ",
  507: "المساحة المؤقتة غير كافية",
  office: "فشل تصدير LibreOffice، تحقق من تثبيت Writer وسلامة المستند والذاكرة",
  ocr: "تعذر التعرف على النص، تحقق من Tesseract وحزم اللغتين العربية والإنجليزية",
  missingModule: "مكتبة Python مفقودة، راجع تثبيت requirements.txt",
  badZip: "أرشيف المستند تالف أو غير قابل للقراءة",
  invalidDocument:
    "لم يجتز الملف أو إعداد المعالجة شروط المحرك، تحقق من الصيغة والحجم وعدد الصفحات",
  expiredInput: "انتهت صلاحية المصدر المؤقت، أعد اختيار الملف",
  officeInvalid: "أنتج LibreOffice ملف PDF غير قابل للقراءة",
  UNKNOWN: "لم يتوفر سبب أدق",
  INTERRUPTED: "توقفت المهمة سابقًا، راجع حالتها",
  SHUTDOWN_TIMEOUT: "انتهت مهلة إيقاف الخدمة",
};
const known = (o, k) => typeof k === "string" && Object.hasOwn(o, k);
const statusOf = (n) => (Number.isInteger(n) && n >= 400 && n <= 599 ? n : 0);
const variables = [
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "CLOUDINARY_CLOUD_NAME",
  "SESSION_SECRET",
  "DATA_ENCRYPTION_KEY",
];
const messages = new Map([
  ["Invalid or incomplete data", "invalid"],
  ["storage upload or revision conflict", "conflict"],
  ["Restart needed after uncertain write", "Blocked"],
  ...[
    "font unavailable",
    "unknown font",
    "invalid font",
    "font busy",
    "font count",
  ].map((x) => [x, "font"]),
]);
/** @param {unknown} [err] */
export function report(op, err = null, status = 0, sub = "", detail = "") {
  try {
    const code = known(operations, op) ? op : "API";
    const e = err?.error ?? err;
    const cloud = statusOf(e?.http_code),
      http = statusOf(status);
    const tag = [
      e?.uploadReason,
      e?.cause?.code,
      e?.code,
      messages.get(e?.message),
      e?.message,
      e?.name === "TimeoutError"
        ? "timeout"
        : e?.name === "SyntaxError"
          ? "parse"
          : null,
    ].find((k) => known(reasons, k));
    const why = tag || String(cloud || http || "UNKNOWN");
    const provider =
      cloud === 403
        ? "رُفض طلب التخزين"
        : cloud === 401
          ? "رفض Cloudinary بيانات المصادقة"
          : cloud === 404
            ? "لم يعثر Cloudinary على الأصل"
            : cloud >= 500
              ? "تعذر تنفيذ العملية لدى Cloudinary"
              : "";
    const label =
      code === "READY"
        ? "جاهز"
        : code === "RECOVER" || (!cloud && http && http < 500)
          ? "تحذير"
          : "خطأ";
    const stage = known(operations, sub) ? operations[sub] : "";
    const fields =
      code === "MISSING" || code === "TRAILING_BACKSLASH"
        ? variables.filter((k) => detail.split(", ").includes(k))
        : [];
    const loc =
      typeof e?.stack === "string"
        ? e.stack.match(
            /\/(server|worker|state|cloudStorage|core|runner|fontService|cloudAdmin)\.mjs:(\d{1,6}):\d+/,
          )
        : null;
    const parts = [
      "[V11.9] [" + label + "]",
      code,
      operations[code],
      stage,
      ...fields,
      cloud && "Cloudinary HTTP " + cloud,
      http && "HTTP " + http,
      provider,
      tag,
      code !== "READY" &&
        (why !== "UNKNOWN" || code === "API" || code === "FATAL") &&
        (safeDenials.has(detail) ? detail : reasons[why] || reasons.UNKNOWN),
      loc && loc[1] + ".mjs:" + loc[2],
      traceId() && "مرجع " + traceId(),
    ];
    writeSync(
      code === "READY" ? 1 : 2,
      parts.filter(Boolean).join(" | ") + "\n",
    );
  } catch {
    try {
      writeSync(2, "[V11.9] [خطأ] تعذر تسجيل تفاصيل العطل\n");
    } catch {}
  }
}
const safeDenials = new Set([
  "أعد المحاولة بعد عشر دقائق",
  "أفرغ المجلد أولًا",
  "احتفظ بالامتداد",
  "احذف الرموز المرتبطة بهذا الملف قبل حذفه",
  "اختر صورة من ملفاتك",
  "اختر كلمة مختلفة",
  "اختر ملفات مناسبة للأداة",
  "اربط الرمز بملف أولًا",
  "اسم المستخدم مسجل مسبقًا",
  "اسم غير صالح",
  "الإصدار غير متاح",
  "الاسم مستخدم",
  "المعالجة تدعم حتى 30 ملفًا بمجموع 60 ميغابايت. يبقى الملف قابلًا للتخزين والتنزيل.",
  "الملف أكبر من حد المعاينة",
  "انتظر اكتمال المعالجة",
  "انتظر اكتمال بعض مهامك",
  "بعض الملفات قيد المعالجة، انتظر اكتمال المهام",
  "بيانات الدخول غير صحيحة",
  "تحقق من التأكيد وكلمة المرور وحداثة القائمة",
  "تحقق من النتيجة والامتداد",
  "تعارض الإصدار، افتح أحدث إصدار أو احفظ نسخة",
  "تعذر التحقق من الملف السابق",
  "تعذر تأكيد المسودة",
  "تعذر ربط هذا الرمز",
  "تعذرت الاستعادة. تحقق من توفر الملفات واكتمال المعالجة",
  "تغير الإصدار أو لا يوجد إصدار سابق",
  "تغيرت القائمة. حدّثها وأعد الاختيار",
  "حاول لاحقًا",
  "حدد الرموز المرتبطة أيضًا قبل حذف ملفاتها",
  "راجع القائمة وأكد الحذف",
  "رمز خاص. سجّل الدخول بحساب المالك",
  "سجّل الدخول",
  "صيغة الصورة غير صالحة",
  "كلمة المرور من 12 حرفًا حتى 72 بايت",
  "لم يصل الملف",
  "مجلد النظام محمي من الحذف والنقل وإعادة التسمية",
  "مجلد ملفات QR غير متاح",
  "مجموع الصور يتجاوز 40 ميغابايت",
  "ملف فارغ أو رفع غير مكتمل",
  "هذا الاسم محجوز لمجلد النظام",
  "يتجاوز الملف حد الطلب الواحد لدى Cloudinary",
  "يجب بقاء مدير فعال واحد على الأقل",
  "يمكن إدراج ثماني صور في كل عملية",
  "يمكن تخزين الملف وتنزيله. تتجاوز المعاينة والتحرير موارد المعالجة المتاحة (60 ميغابايت).",
]);
