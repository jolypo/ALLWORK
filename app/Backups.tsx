"use client";
import { useState } from "react";
type Data = { items: string[]; revision: number };
export default function Backups({
  call,
}: {
  call: (action: string, body?: Record<string, unknown>) => Promise<any>;
}) {
  const [state, set] = useState<Data>(),
    [choice, select] = useState(""),
    [busy, wait] = useState(false),
    [message, tell] = useState("");
  async function load() {
    wait(true);
    tell("");
    try {
      const x = await call("backups");
      set(x);
      select(x.items[0] || "");
    } catch {
      tell("تعذّر جلب النسخ من Cloudinary");
    } finally {
      wait(false);
    }
  }
  return (
    <details>
      <summary>النسخ الاحتياطية واستعادة البيانات</summary>
      <p>
        تحتوي النسخة على بيانات النظام والحسابات. لا يمكن استعادة ملفات حُذفت من
        التخزين.
      </p>
      <button disabled={busy} onClick={load}>
        عرض النسخ وتحديثها
      </button>
      {state && (
        <p>
          الإصدار الحالي {state.revision} • {state.items.length} نسخة
        </p>
      )}
      {choice && state && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            if (
              !confirm(
                "ستعود جميع الحسابات والأذونات والمشاركات إلى وقت النسخة وستنتهي الجلسات. هل تريد المتابعة؟",
              )
            )
              return;
            wait(true);
            try {
              await call("restore", {
                id: choice,
                revision: state.revision,
                ...Object.fromEntries(new FormData(form)),
              });
              location.reload();
            } catch (e) {
              tell((e as Error).message);
              form.reset();
            } finally {
              wait(false);
            }
          }}
        >
          <label>
            وقت النسخة بالتوقيت العالمي{" "}
            <select
              style={{ maxWidth: "100%" }}
              dir="ltr"
              value={choice}
              onChange={(e) => select(e.target.value)}
            >
              {state.items.map((x) => (
                <option key={x} value={x}>
                  {x.split("_")[0].replace(/T(\d+)-(\d+)-(\d+)/, " $1:$2:$3")} ·{" "}
                  {x.split("_")[1].slice(0, 6)}
                </option>
              ))}
            </select>
          </label>
          <div className="bar">
            <input
              type="password"
              autoComplete="current-password"
              name="password"
              required
              placeholder="كلمة مرور المدير"
            />
            <input name="confirm" required placeholder="اكتب استعادة" />
            <button disabled={busy}>استعادة النسخة المحددة</button>
          </div>
        </form>
      )}
      <p role="status">{busy ? "يرجى الانتظار…" : message}</p>
    </details>
  );
}
