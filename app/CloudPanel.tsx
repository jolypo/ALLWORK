import { useState, useEffect, useRef } from "react";
type Row = Record<string, any>;
export default function CloudPanel({
  api,
  bytes,
  refresh,
}: {
  api: (a: string, b?: Row) => Promise<any>;
  bytes: (n: number) => string;
  refresh: () => Promise<void>;
}) {
  const [data, D] = useState<Row>({}),
    [period, setPeriod] = useState({
      from: "",
      to: "",
      start: "00:00",
      end: "23:59",
    }),
    [selected, S] = useState<string[]>([]),
    [busy, B] = useState(false),
    [message, N] = useState(""),
    [confirm, F] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  async function load(force = false) {
    try {
      D(await api("cloudList", { force }));
    } catch {
      N("تعذّر جلب بيانات التخزين");
    }
  }
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (data.queue?.pending > data.queue?.failed) {
      const t = setTimeout(() => load(), 3500);
      return () => clearTimeout(t);
    }
  }, [data]);
  const items: Row[] = data.items || [],
    u = data.usage,
    storage = u?.storage,
    credits = u?.credits;
  function filter(change: Partial<typeof period>) {
    setPeriod({ ...period, ...change });
    S([]);
    N("");
  }
  const start = period.from
    ? Date.parse(period.from + "T" + (period.start || "00:00") + ":00.000")
    : -Infinity;
  const end = period.to
    ? Date.parse(period.to + "T" + (period.end || "23:59") + ":59.999")
    : Infinity;
  const invalid = !(start <= end);
  const visible = items.filter((x) => {
    const t = Date.parse(x.created);
    return t >= start && t <= end;
  });
  const selectedIds = new Set(selected);
  const base = visible.filter((x) => selectedIds.has(x.id));
  const all = visible.length > 0 && base.length === visible.length;
  const selectedNow = new Set(base.map((x) => x.id));
  const blocked = new Set(
    items
      .filter(
        (x) => x.target && selectedNow.has(x.target) && !selectedNow.has(x.id),
      )
      .map((x) => x.target),
  );
  const picked = base.filter((x) => !blocked.has(x.id));
  const sum = (rows: Row[]) =>
    bytes(rows.reduce((a, b) => a + Number(b.bytes), 0));
  const limit = Number(storage?.limit);
  const [snapshot, setSnapshot] = useState<Row[]>([]);
  async function remove() {
    B(true);
    try {
      const result = await api("cloudPurge", {
        confirm,
        items: snapshot.map(({ id, stamp }) => ({ id, stamp })),
      });
      N("أُرسل " + result.count + " عنصرًا للحذف. تابع حالة التنفيذ أدناه.");
      S([]);

      await refresh();
    } catch (e) {
      N((e as Error).message);
    } finally {
      dialog.current?.close();
      B(false);
      await load(true);
    }
  }
  return (
    <section className="cloudPanel">
      <div className="between">
        <h2>مساحة Cloudinary</h2>
        <button onClick={() => load(true)}>تحديث الاستهلاك</button>
      </div>
      <div className="cloudStats">
        <div>
          المستخدم في الحساب
          <strong>
            {storage?.usage != null ? bytes(storage.usage) : "غير متاح"}
          </strong>
        </div>
        <div>
          المتبقي
          <strong>
            {limit > 0 && storage?.usage != null
              ? bytes(Math.max(0, limit - storage.usage))
              : "غير متاح"}
          </strong>
          {limit > 0 && <>من {bytes(limit)}</>}
        </div>
        <div>
          ملفات المنصة<strong>{sum(items)}</strong>
          {items.length} عنصر
        </div>
      </div>
      {credits && (
        <p>
          الأرصدة المستخدمة {credits.usage}{" "}
          {credits.limit != null && (
            <>
              من {credits.limit} • المتبقي{" "}
              {Math.max(0, credits.limit - credits.usage)}
            </>
          )}
        </p>
      )}
      <p>
        {data.local
          ? "معاينة بتخزين محلي. الحذف هنا يخص بيانات المعاينة فقط."
          : u
            ? "آخر تحديث " + new Date(u.time).toLocaleString("ar-EG")
            : "تعذّر قراءة استهلاك الحساب."}{" "}
        {!(limit > 0) && "لا يتوفر حد تخزين بالبايت."}{" "}
        <a
          href="https://console.cloudinary.com/"
          target="_blank"
          rel="noreferrer"
        >
          لوحة Cloudinary
        </a>
      </p>
      {!!data.missing?.length && (
        <p role="alert">
          إعدادات الخادم غير مكتملة. تحقق من{" "}
          <bdi>{data.missing.join(", ")}</bdi>
        </p>
      )}
      <h3>إدارة ملفات المنصة</h3>
      <p>
        يشمل الحذف كل إصدارات الملف والنتائج المحددة. تبقى الحسابات والمجلدات
        والملفات الخارجية. يُحسب العمر من تاريخ أحدث إصدار.
      </p>
      <div className="dateRange">
        <fieldset>
          <legend>من</legend>
          <input
            type="date"
            aria-label="من تاريخ"
            value={period.from}
            onChange={(e) => filter({ from: e.target.value })}
          />
          <input
            type="time"
            aria-label="من وقت"
            disabled={!period.from}
            value={period.start}
            onChange={(e) => filter({ start: e.target.value })}
          />
        </fieldset>
        <fieldset>
          <legend>إلى</legend>
          <input
            type="date"
            aria-label="إلى تاريخ"
            value={period.to}
            onChange={(e) => filter({ to: e.target.value })}
          />
          <input
            type="time"
            aria-label="إلى وقت"
            disabled={!period.to}
            value={period.end}
            onChange={(e) => filter({ end: e.target.value })}
          />
        </fieldset>
        <button
          onClick={() =>
            filter({ from: "", to: "", start: "00:00", end: "23:59" })
          }
        >
          مسح الفترة
        </button>
      </div>
      <small>
        بتوقيت جهازك. يشمل البحث دقيقة النهاية كاملة. اترك أحد الطرفين فارغًا
        لعرض ما قبله أو بعده.
      </small>
      {invalid ? (
        <p role="alert">يجب أن تكون نهاية الفترة بعد بدايتها أو مساوية لها.</p>
      ) : (
        <p aria-live="polite" className="rangeSummary">
          النتائج {visible.length} من {items.length} · الحجم{" "}
          <bdi>{sum(visible)}</bdi> · المحدد {base.length}
        </p>
      )}
      <div className="actions">
        <button
          disabled={!visible.length || busy}
          onClick={() => S(all ? [] : visible.map((x) => x.id))}
        >
          {all ? "إلغاء تحديد الكل" : "تحديد الكل"}
        </button>
        <button
          className="red"
          disabled={!picked.length || busy || !!data.missing?.length}
          onClick={() => {
            setSnapshot(picked);
            F("");
            dialog.current?.showModal();
          }}
        >
          مراجعة الحذف ({picked.length}) · {sum(picked)}
        </button>
      </div>
      {!!blocked.size && (
        <p role="alert">
          استُبعدت ملفات مرتبطة برموز لم تُحدّد. حدّد الرموز المرتبطة أيضًا لحذف
          مصادرها.
        </p>
      )}
      {message && <p aria-live="polite">{message}</p>}
      {data.queue && (
        <p>
          بانتظار الحذف من التخزين {data.queue.pending - data.queue.failed} •
          تعذّر حذف {data.queue.failed}{" "}
          {data.queue.failed > 0 && (
            <button
              onClick={async () => {
                await api("cloudRetry");
                await load();
              }}
            >
              إعادة محاولة الحذف
            </button>
          )}
        </p>
      )}
      <div className="cloudRows">
        {!invalid && !!data.items && !visible.length && (
          <p>لا توجد ملفات في هذه الفترة.</p>
        )}
        {visible.map((x) => (
          <label key={x.id}>
            <input
              type="checkbox"
              disabled={busy}
              checked={selectedIds.has(x.id)}
              onChange={(e) =>
                S(
                  e.target.checked
                    ? [...selected, x.id]
                    : selected.filter((k) => k !== x.id),
                )
              }
            />
            <span>
              <bdi>{x.name}</bdi>
              <small>
                {x.login} •{" "}
                {x.kind === "qr"
                  ? "رمز QR"
                  : x.kind === "result"
                    ? "نتيجة"
                    : "ملف"}{" "}
                • {x.versions} إصدار
              </small>
            </span>
            <time dateTime={x.created}>
              {new Date(x.created).toLocaleString("ar-EG")}
            </time>
            <bdi>{bytes(x.bytes)}</bdi>
          </label>
        ))}
      </div>
      <dialog
        ref={dialog}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <h2>تأكيد الحذف النهائي</h2>
        <p>
          سيُحذف {snapshot.length} عنصرًا بحجم {sum(snapshot)} لجميع المالكين
          المبينين أدناه. ستتوقف روابط الرموز المحذوفة. لا يمكن التراجع.
        </p>
        <div className="reviewList">
          {snapshot.map((x) => (
            <p key={x.id}>
              {x.login} • <bdi>{x.name}</bdi>
            </p>
          ))}
        </div>
        <label>
          اكتب «حذف» للتأكيد
          <input value={confirm} onChange={(e) => F(e.target.value)} />
        </label>
        <div className="actions">
          <button disabled={busy} onClick={() => dialog.current?.close()}>
            إلغاء
          </button>
          <button
            className="red"
            disabled={busy || confirm !== "حذف"}
            onClick={remove}
          >
            حذف نهائي
          </button>
        </div>
      </dialog>
    </section>
  );
}
