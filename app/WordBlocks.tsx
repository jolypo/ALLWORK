import { useRef, useState } from "react";
import { Move, Trash2 } from "lucide-react";
type Row = Record<string, any>;
export function InsertBlock({
  add,
  disabled,
}: {
  add: (rows: number, cols: number, text: boolean) => void;
  disabled: boolean;
}) {
  const [rows, R] = useState(3),
    [cols, C] = useState(3);
  const size = (
    label: string,
    n: number,
    max: number,
    set: (v: number) => void,
  ) => (
    <label>
      {label}
      <select
        aria-label={label}
        value={n}
        onChange={(e) => set(+e.target.value)}
      >
        {Array.from({ length: max }, (_, i) => (
          <option key={i} value={i + 1}>
            {i + 1}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="insertBlocks">
      <button disabled={disabled} onClick={() => add(1, 1, true)}>
        إدراج نص
      </button>
      <details>
        <summary>إدراج جدول</summary>
        <div className="coords">
          {size("الصفوف", rows, 12, R)}
          {size("الأعمدة", cols, 8, C)}
        </div>
        <button disabled={disabled} onClick={() => add(rows, cols, false)}>
          إضافة الجدول
        </button>
      </details>
      <small>اسحب العنصر من مقبض التحريك أو استخدم أسهم لوحة المفاتيح.</small>
    </div>
  );
}
export function WordBlocks({
  items,
  page,
  w,
  h,
  update,
}: {
  items: Row[];
  page: number;
  w: number;
  h: number;
  update: (items: Row[], record: boolean) => void;
}) {
  const drag = useRef<Row | null>(null);
  return (
    <>
      {items.map((item, i) => {
        if (item.page !== page) return null;
        const isText = item.kind === "text";
        function replace(v: Row, record = true) {
          update(
            items.map((p, k) => (k === i ? { ...p, ...v } : p)),
            record,
          );
        }
        function move(x: number, y: number, record = true) {
          replace(
            {
              x: Math.max(0, Math.min(w - item.width, x)),
              y: Math.max(0, Math.min(h - item.height, y)),
            },
            record,
          );
        }
        return (
          <div
            key={i}
            className="movableWord"
            data-kind={item.kind}
            style={{
              left: (item.x / w) * 100 + "%",
              top: (item.y / h) * 100 + "%",
              width: (item.width / w) * 100 + "%",
              height: (item.height / h) * 100 + "%",
            }}
            dir="rtl"
          >
            <div
              className="blockHandle"
              style={item.y < 38 ? { top: "100%" } : { bottom: "100%" }}
            >
              <button
                aria-label={isText ? "تحريك النص" : "تحريك الجدول"}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  const rect = e.currentTarget
                    .closest(".sheet")!
                    .getBoundingClientRect();
                  drag.current = {
                    id: e.pointerId,
                    x: e.clientX,
                    y: e.clientY,
                    left: item.x,
                    top: item.y,
                    sx: w / rect.width,
                    sy: h / rect.height,
                    first: true,
                  };
                }}
                onPointerMove={(e) => {
                  const d = drag.current;
                  if (!d || d.id !== e.pointerId) return;
                  move(
                    d.left + (e.clientX - d.x) * d.sx,
                    d.top + (e.clientY - d.y) * d.sy,
                    d.first,
                  );
                  d.first = false;
                }}
                onLostPointerCapture={() => (drag.current = null)}
                onKeyDown={(e) => {
                  if (!e.key.startsWith("Arrow")) return;
                  e.preventDefault();
                  move(
                    item.x +
                      (e.key === "ArrowLeft"
                        ? -4
                        : e.key === "ArrowRight"
                          ? 4
                          : 0),
                    item.y +
                      (e.key === "ArrowUp"
                        ? -4
                        : e.key === "ArrowDown"
                          ? 4
                          : 0),
                  );
                }}
              >
                <Move />
              </button>
              <button
                aria-label="حذف العنصر"
                onClick={() =>
                  update(
                    items.filter((_, k) => k !== i),
                    true,
                  )
                }
              >
                <Trash2 />
              </button>
            </div>
            <div
              className="blockCells"
              style={{
                gridTemplateColumns:
                  "repeat(" + item.cells[0].length + ",minmax(0,1fr))",
                gridTemplateRows:
                  "repeat(" + item.cells.length + ",minmax(0,1fr))",
              }}
            >
              {item.cells.map((row: string[], r: number) =>
                row.map((cell, c) => (
                  <textarea
                    dir="auto"
                    key={r + "-" + c}
                    aria-label={
                      isText
                        ? "النص المدرج"
                        : "خلية الجدول " + (r + 1) + "-" + (c + 1)
                    }
                    placeholder={isText ? "اكتب هنا" : ""}
                    value={cell}
                    onChange={(e) => {
                      const cells = structuredClone(item.cells);
                      cells[r][c] = e.target.value;
                      replace({ cells });
                    }}
                  />
                )),
              )}
            </div>
          </div>
        );
      })}
    </>
  );
}
