import CompressionSize, {
  targetBytes,
  invalidCompression,
  compressionReport,
} from "./CompressionSize";
import { useEffect, useRef, useState } from "react";
type Row = Record<string, any>;
export default function PdfDesk({
  file,
  api,
  close,
  refresh,
  folders,
  bytes,
  previewOnly = false,
}: {
  file: Row;
  api: (a: string, d?: Row) => Promise<any>;
  close: () => void;
  refresh: () => Promise<void>;
  folders: (p: string, c: (s: string) => void) => React.ReactNode;
  bytes: (n: number) => string;
  previewOnly?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    key = useRef(""),
    guard = useRef(false);
  const [mode, modeSet] = useState("medium"),
    [settings, adjust] = useState<Row>({
      quality: 75,
      dpi: 150,
      optimize: true,
    });
  const [name, N] = useState(file.name.replace(/\.pdf$/i, " - مضغوط.pdf")),
    [parent, P] = useState(file.parent || "");
  const [meta, M] = useState<Row[]>([]),
    [status, S] = useState(""),
    [error, E] = useState(""),
    [result, R] = useState<Row>(),
    [show, view] = useState(false),
    [saving, B] = useState(false);
  const signed = meta.some((x) => x.signed);
  useEffect(() => {
    ref.current?.showModal();
    if (!previewOnly)
      api("inspect", { id: file.id })
        .then(M)
        .catch((e) => E(e.message));
    return () => {
      key.current = "";
      ref.current?.close();
    };
  }, []);
  async function start() {
    if (guard.current || status) return;
    guard.current = true;
    const id = crypto.randomUUID();
    key.current = id;
    S("في الانتظار");
    E("");
    R(undefined);
    view(false);
    try {
      await api("process", {
        id,
        op: "compress",
        ids: [file.id],
        options: {
          rev: file.rev,
          mode,
          ...(mode === "custom"
            ? {
                ...settings,
                targetMB: targetBytes(file.bytes, settings.targetMB) / 1e6,
              }
            : {}),
        },
      });
      while (key.current === id) {
        const j = await api("status", { id });
        if (key.current !== id) return;
        if (j.error || j.status === "ألغيت") throw Error(j.error || j.status);
        if (j.result) {
          R(j);
          view(true);
          return;
        }
        S(j.status === "في الانتظار" ? "في الانتظار" : "جارٍ ضغط الملف…");
        await new Promise((r) => setTimeout(r, 1100));
      }
    } catch (e: any) {
      E(e.message);
    } finally {
      guard.current = false;
      S("");
      await refresh();
    }
  }
  async function cancel() {
    const id = key.current;
    if (!id || saving) return;
    try {
      await api("cancelJob", { id });
      key.current = "";
      S("");
      await refresh();
    } catch (e: any) {
      E(e.message);
    }
  }
  async function save(version: boolean) {
    if (saving || !result) return;
    if (
      version &&
      !confirm(
        "سيُحفظ إصدار جديد بالمعرّف نفسه. تبقى الإصدارات السابقة محسوبة من المساحة. هل تتابع؟",
      )
    )
      return;
    B(true);
    E("");
    try {
      await api("save", {
        job: result.id,
        version,
        parent: version ? file.parent : parent,
        name: version ? file.name : name,
      });
      await refresh();
      close();
    } catch (e: any) {
      E(e.message);
    } finally {
      B(false);
    }
  }
  return (
    <dialog
      className="pdfDesk"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!saving && !status) close();
      }}
    >
      <div className="between">
        <strong>
          <bdi>{file.name}</bdi>
        </strong>
        <button disabled={!!status || saving} onClick={close}>
          إغلاق
        </button>
      </div>
      {!previewOnly && (
        <>
          <p>
            {meta.length ? meta.length + " صفحة • " : ""}الحجم الأصلي{" "}
            <bdi>{bytes(file.bytes)}</bdi>
          </p>
          {signed && (
            <p role="alert">
              قد يحتوي الملف على توقيع رقمي. الضغط يغيّر التوقيع، احفظ نسخة
              مستقلة.
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              start();
            }}
          >
            <div className="bar">
              <label>
                مستوى الضغط
                <select
                  value={mode}
                  onChange={(e) => modeSet(e.target.value)}
                  disabled={!!status}
                >
                  <option value="normal">خفيف · جودة عالية</option>
                  <option value="medium">متوسط · متوازن</option>
                  <option value="high">عالٍ · صور أقل دقة</option>
                  <option value="custom">مخصص</option>
                </select>
              </label>
              {mode === "custom" && (
                <CompressionSize
                  size={file.bytes}
                  images={meta[0]?.hasImages}
                  measured={result}
                  options={settings}
                  update={(v) => adjust({ ...settings, ...v })}
                  disabled={!!status || saving}
                />
              )}
              <button
                className="primary"
                disabled={
                  !meta.length ||
                  !!status ||
                  saving ||
                  (mode === "custom" && invalidCompression(settings))
                }
              >
                تقليل حجم الملف
              </button>
            </div>
          </form>
          {status && (
            <div className="busyLocal" role="status">
              <i />
              {status}
              <button onClick={cancel}>إلغاء العملية</button>
            </div>
          )}
          {result && (
            <>
              <strong>{compressionReport(result)}</strong>
              <div className="bar">
                <button onClick={() => view(!show)}>
                  {show ? "معاينة الأصل" : "معاينة الناتج"}
                </button>
                <a href={"/api?job=" + result.id}>تنزيل النتيجة</a>
                <button disabled={signed || saving} onClick={() => save(true)}>
                  استبدال الملف الحالي
                </button>
              </div>
              <div className="bar">
                <input
                  aria-label="اسم النسخة"
                  value={name}
                  onChange={(e) => N(e.target.value)}
                />
                {folders(parent, P)}
                <button disabled={saving} onClick={() => save(false)}>
                  حفظ نسخة
                </button>
              </div>
              <small>
                النسخ والإصدارات السابقة تستهلك مساحة. يمكنك استعادة الإصدار
                السابق من المجلد.
              </small>
            </>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <Proof
        close={status || saving ? undefined : close}
        key={previewOnly ? file.job : show && result ? result.id : file.id}
        api={api}
        id={file.id}
        job={previewOnly ? file.job : show && result ? result.id : undefined}
      />
      {previewOnly && <a href={"/api?job=" + file.job}>تنزيل PDF</a>}
    </dialog>
  );
}

function Proof({
  close,
  api,
  id,
  job,
}: {
  close?: () => void;
  api: (a: string, d: Row) => Promise<any>;
  id?: string;
  job?: string;
}) {
  const [page, setPage] = useState(0);
  const [sizes, setSizes] = useState<number[][]>([]);
  const [count, setCount] = useState(0);
  const [images, setImages] = useState<Map<number, string>>(new Map());
  const [errors, setErrors] = useState<Record<number, string>>({});
  const nav = useRef<HTMLElement>(null);
  const stack = useRef<HTMLDivElement>(null);
  const pending = useRef<number | null>(null);
  const mounted = useRef(false);
  const pinned = useRef<number | null>(null);
  const direct = "/api?view=1&" + (job ? "job=" + job : "id=" + id);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Keep one render in flight, reprioritising after jumps instead of queuing skipped pages.
  useEffect(() => {
    if (pending.current !== null) return;
    const next = [page, page + 1, page - 1, page + 2].find(
      (i) => i >= 0 && i < (sizes.length || 1) && !images.has(i) && !errors[i],
    );
    if (next === undefined) return;
    pending.current = next;
    api("proof", { id, job, page: next })
      .then((v) => {
        if (!mounted.current) return;
        if (!v.src || (!next && !v.sizes?.length))
          throw Error("تعذّر عرض الصفحة");
        if (next === 0) {
          setSizes(v.sizes);
          setCount(v.count);
        }
        setImages((prev) => {
          const copy = new Map(prev);
          copy.set(next, v.src);
          if (copy.size > 6) {
            const farthest = Array.from(copy.keys()).sort(
              (a, b) => Math.abs(b - page) - Math.abs(a - page),
            )[0];
            copy.delete(farthest);
          }
          return copy;
        });
      })
      .catch((e) => {
        if (mounted.current)
          setErrors((old) => ({
            ...old,
            [next]: e.message || "تعذّر تحميل الصفحة",
          }));
      })
      .finally(() => {
        pending.current = null;
      });
  }, [images, page, sizes, errors, id, job, api]);
  useEffect(() => {
    const track = stack.current,
      bar = nav.current,
      dialog = track?.closest("dialog");
    if (!track || !bar || !dialog || !sizes.length) return;
    let frame = 0;
    function sync() {
      frame = 0;
      if (!track || !bar || !dialog) return;
      if (
        pinned.current !== null &&
        Math.abs(pinned.current - dialog.scrollTop) < 1
      )
        return;
      pinned.current = null;
      const viewport = dialog.getBoundingClientRect();
      const marker =
        viewport.top +
        bar.offsetHeight +
        Math.min(170, dialog.clientHeight * 0.22);
      let current = 0;
      for (const el of Array.from(track.children)) {
        if (el.getBoundingClientRect().top > marker) break;
        current++;
      }
      const atEnd =
        dialog.scrollTop > 0 &&
        dialog.scrollTop + dialog.clientHeight >= dialog.scrollHeight - 2;
      setPage(atEnd ? sizes.length - 1 : Math.max(0, current - 1));
    }
    const scroll = () => {
      if (!frame) frame = requestAnimationFrame(sync);
    };
    dialog.addEventListener("scroll", scroll, { passive: true });
    const resize = new ResizeObserver(scroll);
    resize.observe(track);
    return () => {
      dialog.removeEventListener("scroll", scroll);
      resize.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [sizes]);
  function jump(index: number) {
    const dest = stack.current?.children[index],
      bar = nav.current,
      dialog = bar?.closest("dialog");
    if (!dest || !bar || !dialog) return;
    dialog.scrollTop +=
      dest.getBoundingClientRect().top -
      dialog.getBoundingClientRect().top -
      bar.offsetHeight -
      8;
    pinned.current = dialog.scrollTop;
    setPage(index);
  }
  function notice(i: number) {
    return errors[i] ? (
      <div role="alert" className="proofNotice">
        <span>{errors[i]}</span>
        <button
          onClick={() =>
            setErrors((prev) => {
              const next = { ...prev };
              delete next[i];
              return next;
            })
          }
        >
          إعادة المحاولة
        </button>
        <a href={direct} target="_blank" rel="noopener">
          فتح PDF مباشرة
        </a>
      </div>
    ) : (
      <small role="status" className="proofNotice">
        جارٍ تجهيز الصفحة {i + 1}…
      </small>
    );
  }
  return (
    <section className="continuousProof" aria-label="معاينة الصفحات">
      {!sizes.length ? (
        notice(0)
      ) : (
        <>
          <nav className="proofNav" aria-label="التنقل بين الصفحات" ref={nav}>
            <button disabled={!page} onClick={() => jump(page - 1)}>
              السابقة
            </button>
            <select
              aria-label="رقم صفحة المعاينة"
              value={page}
              onChange={(e) => jump(Number(e.target.value))}
            >
              {sizes.map((_, i) => (
                <option value={i} key={i}>
                  {i + 1} من {count}
                </option>
              ))}
            </select>
            <button
              disabled={page + 1 >= sizes.length}
              onClick={() => jump(page + 1)}
            >
              التالية
            </button>
            <button
              aria-label="إغلاق المعاينة"
              title="إغلاق المعاينة"
              disabled={!close}
              onClick={close}
              style={{ fontSize: 22, minWidth: 40 }}
            >
              ×
            </button>
          </nav>
          <div ref={stack} className="proofStack">
            {sizes.map(([width, height], i) => (
              <figure key={i} aria-current={page === i ? "page" : undefined}>
                <div style={{ aspectRatio: width + "/" + height }}>
                  {images.has(i) ? (
                    <img
                      draggable={false}
                      alt={"معاينة الصفحة " + (i + 1)}
                      src={images.get(i)}
                    />
                  ) : (
                    notice(i)
                  )}
                </div>
                <figcaption>
                  صفحة {i + 1} من {count}
                </figcaption>
              </figure>
            ))}
          </div>
          {count > sizes.length && (
            <p>
              تقتصر المعاينة على أول {sizes.length} صفحة.{" "}
              <a href={direct} target="_blank" rel="noopener">
                فتح الملف كاملًا
              </a>
            </p>
          )}
        </>
      )}
    </section>
  );
}
