import { useRef, useState, useImperativeHandle } from "react";
import Typography, { styleOf, displayStyle } from "./Typography";
import { Paintbrush, Trash2, Check, X } from "lucide-react";
type Row = Record<string, any>;
function bounds(rects: number[][]) {
  return [
    Math.min(...rects.map((r) => r[0])),
    Math.min(...rects.map((r) => r[1])),
    Math.max(...rects.map((r) => r[2])),
    Math.max(...rects.map((r) => r[3])),
  ];
}
export default function PdfLayer({
  pg,
  auto,
  words,
  mode,
  commit,
  sampleLabel,
  pendingPdf,
  rendered,
  clipboard,
  copy,
}: {
  pg: Row;
  auto: boolean;
  words: Row[];
  mode: string;
  rendered: boolean;
  pendingPdf: React.Ref<() => Row[] | undefined>;
  sampleLabel?: (v: Row) => void;
  clipboard: Row | null;
  copy: (style: Row | null) => void;
  commit: (edits: Row[]) => void;
}) {
  const [selection, select] = useState<Row | null>(null),
    [editing, setEditing] = useState(false),
    [value, V] = useState(""),
    [format, setFormat] = useState<Row>(styleOf()),
    [pick, picking] = useState(false);
  const [dirty, mark] = useState(false),
    [sampled, showSample] = useState(false);
  const target = useRef<Row | null>(null);
  const gesture = useRef<Row | null>(null),
    root = useRef<HTMLDivElement>(null);
  const edits: Row[] = pg.edits || [],
    w = pg.width,
    h = pg.height;
  function pos(r: number[]) {
    return {
      left: (r[0] / w) * 100 + "%",
      top: (r[1] / h) * 100 + "%",
      width: ((r[2] - r[0]) / w) * 100 + "%",
      height: ((r[3] - r[1]) / h) * 100 + "%",
    };
  }
  const drag = useRef<Row | null>(null);
  const angle = ((pg.rotation % 360) + 360) % 360;
  function horizontal(s: Row) {
    const [x, y, r, b] = s.rect;
    const [axis, sign, min, max] = [
      ["dx", 1, -x, w - r],
      ["dy", -1, -y, h - b],
      ["dx", -1, -x, w - r],
      ["dy", 1, -y, h - b],
    ][angle / 90] as [string, number, number, number];
    const current = Number(s[axis] || 0) * sign;
    return {
      current,
      axis,
      sign,
      min: sign > 0 ? min : -max,
      max: sign > 0 ? max : -min,
    };
  }
  function shift(s: Row, amount: number) {
    const { axis, sign, min, max } = horizontal(s);
    select({
      ...s,
      [axis]: sign * Math.min(max, Math.max(min, Math.round(amount * 10) / 10)),
    });
    mark(true);
  }
  function grab(e: React.PointerEvent<HTMLDivElement>, s: Row) {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    e.stopPropagation();
    if (!editing) open(s);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      s,
      x: e.clientX,
      start: horizontal(s).current,
      scale:
        (angle % 180 ? h : w) / root.current!.getBoundingClientRect().width,
    };
  }
  function slide(e: React.PointerEvent) {
    const d = drag.current;
    if (!d || !e.isPrimary) return;
    e.stopPropagation();
    shift(d.s, d.start + (e.clientX - d.x) * d.scale);
  }
  function moved(item: Row) {
    return item.rect.map(
      (n: number, i: number) => n + (i % 2 ? item.dy || 0 : item.dx || 0),
    );
  }
  function replacement(item: Row) {
    const turn = words[item.start]?.turn || 0;
    const [x, y, right, bottom] = moved(item);
    const width = turn % 180 ? bottom - y : right - x;
    const height = turn % 180 ? right - x : bottom - y;
    const cx = (x + right) / 2,
      cy = (y + bottom) / 2;
    const ctx = document.createElement("canvas").getContext("2d");
    const style = displayStyle(item, w);
    let size = item.fontSize;
    if (ctx && item.text) {
      ctx.font =
        style.fontStyle +
        " " +
        style.fontWeight +
        " " +
        size +
        "px " +
        style.fontFamily;
    }
    return {
      ...pos([
        cx - width / 2,
        cy - height / 2,
        cx + width / 2,
        cy + height / 2,
      ]),
      ...displayStyle({ ...item, fontSize: size }, w),
      overflow: "visible",
      minHeight: "1.1em",
      transform: "rotate(" + turn + "deg)",
    };
  }
  function point(e: React.PointerEvent) {
    const r = root.current!.getBoundingClientRect();
    const a = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      b = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    return [
      [a * w, b * h],
      [b * w, (1 - a) * h],
      [(1 - a) * w, (1 - b) * h],
      [(1 - b) * w, a * h],
    ][pg.rotation / 90];
  }
  function choose(start: number, end: number) {
    const a = Math.min(start, end),
      b = Math.max(start, end);
    const range = words.slice(a, b + 1);
    const rect = bounds(range.map((word) => word.rect));
    const one = range.every(
      (word) => String(word.line) === String(range[0].line),
    );
    return { start: a, end: b, rect, one };
  }
  function open(s: Row) {
    const old = edits.find(
      (c) => !c.area && c.start <= s.start && c.end >= s.end,
    );
    const style = styleOf(
      old || (auto || pick || sampleLabel ? words[s.start] : {}),
    );
    if (sampleLabel && !s.area) {
      sampleLabel(style);
      copy(style);
      close();
      return;
    }
    if (pick && target.current && !s.area) {
      select(target.current);
      showSample(true);
      setFormat(style);
      copy(style);
      picking(false);
      setEditing(true);
      return;
    }
    mark(false);
    showSample(false);
    if (old) s = { ...old };
    select(s);
    V(
      s.area
        ? ""
        : (old?.text ??
            words
              .slice(s.start, s.end + 1)
              .map((v) => v.text)
              .join(" ")),
    );
    setFormat(style);
    setEditing(true);
  }
  function down(e: React.PointerEvent) {
    if (!e.isPrimary || e.button !== 0) return;
    const index = (e.target as HTMLElement).dataset.word;
    if (mode !== "erase" && index === undefined) return;
    if (editing && selection?.one && dirty && mode !== "erase") {
      target.current = selection;
      picking(true);
      setEditing(false);
    }
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = point(e);
    gesture.current = { index: Number(index), pt };
    select(mode === "erase" ? null : choose(+index!, +index!));
  }
  function stretch(e: React.PointerEvent) {
    const g = gesture.current;
    if (!g) return;
    const [x, y] = point(e);
    if (mode === "erase") {
      const area = bounds([
        [x, y, x, y],
        [...g.pt, ...g.pt],
      ]);
      select({ area, rect: area });
    } else {
      const at = words.findIndex(
        ({ rect: r }) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3],
      );
      if (at >= 0) select(choose(g.index, at));
    }
  }
  function end() {
    if (!gesture.current) return;
    gesture.current = null;
    if (
      selection &&
      (!selection.area ||
        (selection.area[2] - selection.area[0] > 2 &&
          selection.area[3] - selection.area[1] > 2))
    )
      open(selection);
    else select(null);
  }
  function close() {
    mark(false);
    showSample(false);
    target.current = null;
    select(null);
    setEditing(false);
    picking(false);
  }
  function nextEdits(text: string) {
    if (!selection) return;
    const keep = edits.filter(
      (c) =>
        selection.area ||
        c.area ||
        c.end < selection.start ||
        c.start > selection.end,
    );
    return [...keep, { ...selection, text, ...styleOf(format) }];
  }
  useImperativeHandle(
    pendingPdf,
    () => () =>
      editing && selection?.one && (dirty || sampled) && value.trim()
        ? nextEdits(value)
        : undefined,
  );
  function apply(text: string) {
    const next = nextEdits(text);
    if (next) commit(next);
    close();
  }
  const swap = pg.rotation % 180;
  return (
    <>
      <div
        ref={root}
        className={"pdfLayer " + mode}
        style={{
          width: (swap ? w / h : 1) * 100 + "%",
          height: (swap ? h / w : 1) * 100 + "%",
          transform: "translate(-50%,-50%) rotate(" + pg.rotation + "deg)",
        }}
        onPointerDown={down}
        onPointerMove={stretch}
        onPointerUp={end}
        onPointerCancel={() => {
          gesture.current = null;
          if (pick && target.current) {
            select(target.current);
            picking(false);
            setEditing(true);
          } else select(null);
        }}
      >
        {mode !== "erase" &&
          words.map(({ rect, text }, i) => (
            <span
              key={i}
              data-word={i}
              title={text}
              className={
                selection && selection.start <= i && selection.end >= i
                  ? "marked"
                  : ""
              }
              style={pos(rect)}
            />
          ))}
        {mode !== "erase" &&
          !pick &&
          !sampleLabel &&
          (editing && selection?.one
            ? [selection]
            : edits.filter((v) => v.one && v.text)
          ).map((s) => (
            <div
              key={"drag" + s.start}
              className={"movePdfText" + (editing ? " active" : "")}
              aria-label="سحب النص أفقيًا"
              title="اسحب يمينًا أو يسارًا"
              style={pos(moved(s))}
              onPointerDown={(e) => grab(e, s)}
              onPointerMove={slide}
              onPointerUp={() => {
                drag.current = null;
              }}
              onPointerCancel={(e) => {
                e.stopPropagation();
                drag.current = null;
              }}
            />
          ))}
        {editing && selection?.one && (dirty || sampled) && (
          <div
            className="pdfWordMask"
            style={pos(
              rendered
                ? moved(
                    edits.find(
                      (v) => v.start === selection.start && !v.area,
                    ) || { rect: selection.rect },
                  )
                : selection.rect,
            )}
          />
        )}
        {(editing && selection?.one && (dirty || sampled)
          ? [
              ...(rendered ? [] : edits).filter(
                (c) =>
                  c.area || c.end < selection.start || c.start > selection.end,
              ),
              { ...selection, text: value, ...format },
            ]
          : rendered
            ? []
            : edits
        ).map((item, i) => (
          <div
            className="editedWord"
            dir="auto"
            style={{
              ...replacement(item),
            }}
            key={i}
          >
            {item.text}
          </div>
        ))}
        {selection?.area && (
          <div className="areaMark" style={pos(selection.area)} />
        )}
      </div>
      {pick && (
        <div className="pickHint" dir="rtl">
          اضغط النص الذي تريد أخذ تنسيقه{" "}
          <button
            onClick={() => {
              select(target.current);
              picking(false);
              setEditing(true);
            }}
          >
            إلغاء
          </button>
        </div>
      )}
      {editing && selection && (
        <div
          className="selectionBar"
          dir="rtl"
          role="dialog"
          aria-label="تحرير التحديد"
        >
          <div className="between">
            <strong>
              {selection.area ? "مسح المنطقة المحددة" : "تحديث النص المحدد"}
            </strong>
            <button aria-label="إلغاء التحديد" onClick={close}>
              <X />
            </button>
          </div>
          {selection.one ? (
            <>
              <input
                aria-label="النص المحدد"
                value={value}
                dir="auto"
                onChange={(e) => {
                  V(e.target.value);
                  mark(true);
                }}
              />
              <div className="movePdfControls">
                <button
                  onClick={() =>
                    shift(selection, horizontal(selection).current + 3)
                  }
                  aria-label="تحريك النص يمينًا"
                >
                  يمين
                </button>
                <input
                  dir="ltr"
                  aria-label="موضع النص الأفقي"
                  type="range"
                  min={horizontal(selection).min}
                  max={horizontal(selection).max}
                  step="0.1"
                  value={horizontal(selection).current}
                  onChange={(e) => shift(selection, +e.target.value)}
                />
                <button
                  onClick={() =>
                    shift(selection, horizontal(selection).current - 3)
                  }
                  aria-label="تحريك النص يسارًا"
                >
                  يسار
                </button>
                <button onClick={() => shift(selection, 0)}>إرجاع</button>
              </div>
              <div
                className="livePreview"
                dir="auto"
                style={{
                  ...displayStyle(format, 100),
                  fontSize: Math.min(40, Math.max(10, format.fontSize)) + "pt",
                  background:
                    parseInt(format.color.slice(1, 3), 16) +
                      parseInt(format.color.slice(3, 5), 16) +
                      parseInt(format.color.slice(5), 16) >
                    565
                      ? "#182337"
                      : "#fff",
                }}
              >
                {value}
              </div>
              {dirty && !sampled && (
                <small>
                  اضغط كلمة أخرى لأخذ تنسيقها مع إبقاء نصّك، أو اضغط تحديث النص.
                </small>
              )}
              {sampled && (
                <small aria-live="polite">
                  طُبّق التنسيق على نصّك. اضغط تحديث النص لتثبيته.
                </small>
              )}
              <Typography
                value={format}
                update={(v) => {
                  setFormat({ ...format, ...v });
                  mark(true);
                }}
              />
              <div className="actions">
                {edits.at(-1)?.text &&
                  selection.start !== edits.at(-1)?.start &&
                  !dirty &&
                  !sampled && (
                    <button
                      onClick={() => {
                        copy(styleOf(format));
                        commit(
                          edits.map((item, i) =>
                            i === edits.length - 1
                              ? { ...item, ...styleOf(format) }
                              : item,
                          ),
                        );
                        close();
                      }}
                    >
                      طبّق على آخر تعديل «{edits.at(-1)?.text.slice(0, 18)}»
                    </button>
                  )}
                <button
                  onClick={() => {
                    target.current = selection;
                    picking(true);
                    setEditing(false);
                  }}
                >
                  <Paintbrush />
                  نسخ التنسيق من…
                </button>
                <button
                  onClick={() => {
                    copy(styleOf(format));
                    if (dirty || sampled) apply(value);
                    else close();
                  }}
                >
                  نسخ التنسيق
                </button>
                {clipboard && (
                  <button
                    onClick={() => {
                      setFormat(styleOf(clipboard));
                      mark(true);
                      showSample(true);
                    }}
                  >
                    لصق التنسيق
                  </button>
                )}
              </div>
              <small>
                راجع اتساع النص بعد التحديث لتفادي تداخله مع الكلمات المجاورة.
              </small>
            </>
          ) : (
            <p>
              {selection.area
                ? "ستُمسح النصوص وبكسلات الصور في المستطيل. لا تستخدمه لإخفاء معلومات حساسة."
                : "يمكن حذف عدة أسطر معًا. للاستبدال حدّد نصًا من سطر واحد."}
            </p>
          )}
          <div className="actions">
            {selection.one && (
              <button
                className="primary"
                disabled={!value.trim()}
                onClick={() => apply(value)}
              >
                <Check />
                تحديث النص
              </button>
            )}
            <button className="red" onClick={() => apply("")}>
              <Trash2 />
              {selection.area ? "مسح المنطقة" : "حذف النص"}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
