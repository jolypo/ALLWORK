import { matcher } from "./search";
import { useRef, useEffect, useState } from "react";
import { Upload, Files, QrCode, X, CheckCircle2, Download } from "lucide-react";
type Row = Record<string, any>;
export default function QrDialog({
  initial,
  files,
  path,
  close,
  create,
  finish,
}: {
  initial: Row;
  files: Row[];
  path: (x: Row) => string;
  close: () => void;
  create: (x: Row) => Promise<Row>;
  finish: (x: Row) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, modeSet] = useState(initial.file ? "stored" : "upload"),
    [id, pick] = useState(initial.file?.id || ""),
    [file, F] = useState<File>(),
    [name, N] = useState(initial.file?.name || ""),
    [busy, B] = useState(false),
    [error, M] = useState(""),
    [result, R] = useState<Row>();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const [query, setQuery] = useState("");
  const match = matcher(query);
  const options = files.filter((x) => match(x.name));
  const code = initial.code;
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      aria-label="إنشاء رمز QR"
    >
      <div className="between">
        <h2>
          <QrCode />
          {result ? "رمزك جاهز" : code ? "ربط الرمز بملف" : "إنشاء رمز QR"}
        </h2>
        <button aria-label="إغلاق" disabled={busy} onClick={close}>
          <X size={18} />
        </button>
      </div>
      {result ? (
        <div className="complete">
          <img
            alt="معاينة الرمز"
            width={210}
            src={"/api?view=1&id=" + result.id}
          />
          <h3>
            <bdi>{result.name}</bdi>
          </h3>
          <p>
            {result.target
              ? "الرمز خاص. فعّل المشاركة من صفحة الرموز ليتمكن الآخرون من فتحه."
              : "يمكنك تنزيله الآن وربطه بملف لاحقًا من صفحة رموز QR."}
          </p>
          <a href={"/api?id=" + result.id}>
            <Download size={18} />
            تنزيل PNG
          </a>
          <button className="primary" onClick={() => finish(result)}>
            <CheckCircle2 size={18} />
            {initial.editor ? "إدراج الرمز" : "عرض رموز QR"}
          </button>
        </div>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            B(true);
            M("");
            try {
              R(
                await create({
                  name: name.trim().replace(/\.png$/i, "") + ".png",
                  code: code?.id,
                  id: mode === "stored" ? id : null,
                  file: mode === "upload" ? file : null,
                }),
              );
            } catch (err) {
              M((err as Error).message);
            } finally {
              B(false);
            }
          }}
        >
          <div className="segments">
            {[
              ["upload", "من الجهاز"],
              ["stored", "ملفاتي"],
              ...(!code ? [["later", "ربط لاحقًا"]] : []),
            ].map(([k, v]) => (
              <button
                type="button"
                key={k}
                aria-pressed={mode === k}
                onClick={() => {
                  modeSet(k);
                  M("");
                }}
              >
                {v}
              </button>
            ))}
          </div>
          {mode === "upload" ? (
            <label className="btn drop">
              <Upload />
              <bdi>{file?.name || "اختر ملفًا من جهازك"}</bdi>
              <small>حتى 20 ميغابايت • سيُحفظ في مجلد «ملفات QR»</small>
              <input
                type="file"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  F(f);
                  if (f && !name) N(f.name.replace(/\.[^.]+$/, ""));
                }}
              />
            </label>
          ) : mode === "stored" ? (
            <>
              <input
                type="search"
                aria-label="بحث في الملفات المحفوظة"
                placeholder="بحث في الملفات المحفوظة"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  pick("");
                }}
              />
              <label>
                <Files size={16} /> الملف المرتبط
                <select
                  required
                  value={id}
                  onChange={(e) => {
                    pick(e.target.value);
                    if (!name)
                      N(files.find((x) => x.id === e.target.value)?.name || "");
                  }}
                >
                  <option value="">
                    {options.length
                      ? "اختر ملفًا"
                      : files.length
                        ? "لا توجد نتائج"
                        : "لا توجد ملفات، ارفع من الجهاز"}
                  </option>
                  {options.map((x) => (
                    <option key={x.id} value={x.id}>
                      {path(x)}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : (
            <p>
              أنشئ الرمز واطبعه الآن. عند ربطه بملف لاحقًا سيبقى شكل الرمز
              والرابط كما هما.
            </p>
          )}
          {code ? (
            <p>سيُربط الرمز «{code.name}» بالملف المحدد.</p>
          ) : (
            <label>
              اسم الرمز
              <input
                required
                maxLength={136}
                placeholder="مثال، دليل الخدمات"
                value={name}
                onChange={(e) => N(e.target.value)}
              />
            </label>
          )}
          {error && <span role="alert">{error}</span>}
          <button
            className="primary"
            disabled={
              busy ||
              (!code && !name.trim()) ||
              (mode === "upload" && !file) ||
              (mode === "stored" && !id)
            }
          >
            {busy ? "جارٍ التجهيز…" : code ? "ربط الملف" : "إنشاء الرمز"}
          </button>
        </form>
      )}
    </dialog>
  );
}
