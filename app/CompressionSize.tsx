import { bytes } from "./StorageSummary";
type Row = Record<string, any>;
export function targetBytes(size: number, mb?: number | string) {
  const n = Number(mb) * 1e6;
  const increment = size >= 1e6 ? 1000 : size >= 1e4 ? 100 : 1;
  return Math.max(
    1,
    Math.min(
      size - 1,
      Math.round(n > 0 ? n : Math.round((size * 0.5) / increment) * increment),
    ),
  );
}
export function compressionReport(job: Row) {
  const info = job.compression;
  const before = job.params.inputs[0].bytes,
    after = job.bytes;
  const goal = info?.target;
  const summary =
    after >= before
      ? "لم ينخفض الحجم"
      : "التوفير " + ((1 - after / before) * 100).toFixed(1) + "٪";
  const details = goal
    ? " · " +
      (after <= goal ? "تحقق الهدف" : "تعذّر بلوغ الهدف") +
      " (" +
      bytes(goal) +
      ") · عدد المحاولات " +
      info.attempts
    : "";
  return "الحجم الفعلي " + bytes(after) + " · " + summary + details;
}
export function invalidCompression(v: Row) {
  return !(
    Number.isInteger(v.dpi) &&
    v.dpi >= 72 &&
    v.dpi <= 300 &&
    Number.isInteger(v.quality) &&
    v.quality >= 35 &&
    v.quality <= 95
  );
}
export default function CompressionSize({
  size,
  options,
  update,
  disabled = false,
  images,
  measured,
}: {
  size: number;
  options: Row;
  update: (value: Row) => void;
  disabled?: boolean;
  images?: boolean;
  measured?: Row;
}) {
  const goal = targetBytes(size, options.targetMB);
  const unit = size >= 1000000 ? 1000000 : 1000;
  const step = size >= 1000000 ? 1000 : size >= 100000 ? 100 : 1;
  const setGoal = (n: number) =>
    update({ targetMB: Math.max(1, Math.min(size - 1, n)) / 1e6 });
  const smallest =
    measured && measured.compression?.target < measured.bytes &&
    measured.compression.quality === 35 &&
    measured.compression.dpi === 72
      ? measured.bytes
      : 0;
  const estimated =
    images === false ? measured?.bytes || size : Math.max(goal, smallest);
  const saving = Math.min(99.99, Math.floor((1 - goal / size) * 10000) / 100);
  return (
    <fieldset disabled={disabled} className="compressionSize">
      <legend>حجم PDF المستهدف</legend>
      {size > 1 ? (
        <>
          <div className="sizeLine">
            <label>
              الحجم المطلوب{" "}
              <span dir="ltr">
                <input
                  key={goal}
                  type="number"
                  aria-label="الحجم المطلوب"
                  defaultValue={goal / unit}
                  min={1 / unit}
                  max={(size - 1) / unit}
                  step="any"
                  inputMode="decimal"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.currentTarget.blur();
                    }
                  }}
                  onBlur={(e) => {
                    const val = Number(e.currentTarget.value);
                    if (val > 0 && val * unit < size)
                      setGoal(Math.round(val * unit));
                    else e.currentTarget.value = String(goal / unit);
                  }}
                />{" "}
                {unit === 1e6 ? "MB" : "KB"}
              </span>
            </label>
            <small>
              الأصل <bdi>{bytes(size)}</bdi>
            </small>
          </div>
          <input
            className="targetSlider"
            type="range"
            aria-label="حجم PDF المستهدف"
            aria-valuetext={bytes(goal)}
            dir="ltr"
            min={1}
            max={size - 1}
            step={1}
            value={goal}
            onChange={(e) =>
              setGoal(Math.max(1, Math.round(+e.target.value / step) * step))
            }
            onKeyDown={(e) => {
              if (
                ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(
                  e.key,
                )
              ) {
                e.preventDefault();
                setGoal(
                  goal +
                    Math.max(1, Math.round(size / 100)) *
                      (["ArrowRight", "ArrowUp"].includes(e.key) ? 1 : -1),
                );
              }
            }}
          />
          <div className="sizeLine">
            <output aria-live="polite">
              الحجم المتوقع <bdi>{bytes(estimated)}</bdi>
            </output>
            <small>توفير مستهدف {saving}٪</small>
          </div>
          <small>
            {images === false
              ? "لا توجد صور قابلة لإعادة الضغط. قد يبقى الحجم قريبًا من الأصل."
              : smallest > goal
                ? "آخر محاولة بأقل جودة أعطت حجمًا أكبر من الهدف."
                : "تقدير حسب الهدف. سيجرّب المحرك إعدادات مختلفة وقد يتعذر بلوغه حسب محتوى الملف."}
          </small>
        </>
      ) : (
        <small>اختر ملف PDF أولًا لتحديد الحجم.</small>
      )}
      <details>
        <summary>إعدادات الجودة والدقة</summary>
        <div className="sizeLine">
          <label>
            أقصى دقة DPI
            <input
              required
              type="number"
              min="72"
              max="300"
              value={options.dpi || ""}
              onChange={(e) => update({ dpi: +e.target.value })}
            />
          </label>
          <label>
            أقصى جودة ٪
            <input
              required
              type="number"
              min="35"
              max="95"
              value={options.quality || ""}
              onChange={(e) => update({ quality: +e.target.value })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={options.optimize !== false}
              onChange={(e) => update({ optimize: e.target.checked })}
            />{" "}
            تحسين الموارد
          </label>
        </div>
      </details>
      {invalidCompression(options) && (
        <small role="alert">الدقة من 72 إلى 300 والجودة من 35 إلى 95.</small>
      )}
    </fieldset>
  );
}
