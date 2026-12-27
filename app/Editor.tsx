import FullWord from "./FullWord";
import RichParagraph from "./RichParagraph";
import { matcher } from "./search";
import { InsertBlock, WordBlocks } from "./WordBlocks";
import WordLine, { sliceRuns, at } from "./WordLine";
import Typography, { styleOf, displayStyle } from "./Typography";
import PagePreview from "./PagePreview";
import PdfLayer from "./PdfLayer";
import {
  ImagePlus,
  Eraser,
  TextCursorInput,
  Move,
  ArrowLeft,
  ArrowRight,
} from "lucide-react";
import { useRef, useState, useEffect } from "react";
import {
  RotateCw,
  Trash2,
  ChevronRight,
  ChevronLeft,
  ZoomIn,
  ZoomOut,
  Save,
  Copy,
  Plus,
  QrCode,
  X,
  ArrowUp,
  ArrowDown,
  FileText,
  Undo2,
  Redo2,
} from "lucide-react";
type Row = Record<string, any>;
type Props = {
  account: string;
  draftInfo: string;
  exportPDF: (latest?: Row) => Promise<void>;
  ed: Row;
  image: Row;
  thumbnails: (ids: number[]) => Promise<Row>;
  pictures: Row[];
  uploadPhoto: (file: File) => Promise<Row>;
  codes: Row[];
  change: (v: Row | null) => void;
  create: () => void;
  save: (copyName?: string, latest?: Row) => Promise<void>;
  convert: (mode: string) => void;
};
export default function Editor({
  account,
  draftInfo,
  exportPDF,
  ed,
  image,
  thumbnails,
  pictures,
  uploadPhoto,
  codes,
  change,
  create,
  save,
  convert,
}: Props) {
  const [rich, openRich] = useState<number | null>(null);
  const [find, F] = useState(""),
    [sub, U] = useState(""),
    [auto, autoSet] = useState(true);
  const [qrQuery, setQrQuery] = useState("");
  const matchQr = matcher(qrQuery);
  const [zoom, Z] = useState(100),
    [busy, B] = useState(false),
    [problem, M] = useState(""),
    [copying, showCopy] = useState(false),
    [filename, setFilename] = useState(
      "نسخة - " + ed.name.replace(/\.[^.]+$/, ""),
    ),
    [clipboard, setClip] = useState<Row | null>(null),
    [wordMode, changeMode] = useState("layout"),
    [pickLabel, pickingLabel] = useState(false),
    [pickWord, pickingWord] = useState(false),
    [panel, H] = useState("qr"),
    [active, focus] = useState(""),
    [loadingPhoto, uploading] = useState(false);
  const pendingPdf = useRef<() => Row[] | undefined>(null);
  const past = useRef<Row[]>([]),
    future = useRef<Row[]>([]),
    gesture = useRef<Row | null>(null);
  const pages: Row[] = ed.pages,
    pg = pages?.[ed.page],
    w = pg ? (pg.rotation % 180 ? pg.height : pg.width) : ed.width || 595,
    h = pg ? (pg.rotation % 180 ? pg.width : pg.height) : ed.height || 842;
  const backgrounds: Row[] = ed.backgrounds || [],
    layout = backgrounds.length > 0 && Object.keys(ed.frames || {}).length > 0;
  const snapshot = useRef<null | (() => Row)>(null);
  const fullMode = !pg && !ed.placement && !ed.simple;
  const framePage = ed.wordPage || 0;
  const paper = ed.paperLayout || {};
  const paperUnits = (n: number) => (100 * (n || 0)) / w + "cqw";
  const paragraphCSS = (i: number): React.CSSProperties => {
    const fmt = paper.paragraphs?.[i] || {};
    return {
      marginTop: paperUnits(fmt.before),
      marginBottom: paperUnits(fmt.after),
      marginLeft: paperUnits(fmt.left),
      marginRight: paperUnits(fmt.right),
      textIndent: paperUnits(fmt.first),
      lineHeight:
        ed.lineSpacing?.[i] ||
        (fmt.linePt
          ? "max(1em," + paperUnits(fmt.linePt) + ")"
          : Math.max(1, fmt.line || 1.25)),
    };
  };
  const [sel, setSel] = useState({ i: -1, a: 0, b: 0 });
  const scope = "format-" + account;
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(scope);
      if (raw) setClip(styleOf(JSON.parse(raw)));
    } catch {}
  }, [scope]);
  function copy(v: Row | null) {
    setClip(v);
    try {
      if (v) sessionStorage.setItem(scope, JSON.stringify(styleOf(v)));
      else sessionStorage.removeItem(scope);
    } catch {}
  }
  const base = (i: number) => styleOf(ed.formats?.[i] || ed.styles?.[i]);
  const runs = (i: number): Row[] => {
    if (ed.parts?.[i]) return ed.parts[i];
    const row = ed.runs?.[i];
    if (
      !ed.formats?.[i] &&
      row?.length &&
      row.map((r: Row) => r.text).join("") === ed.lines[i]
    )
      return row;
    return ed.lines[i] ? [{ ...base(i), text: ed.lines[i] }] : [];
  };
  const styleAt = (i: number) =>
    styleOf(at(runs(i), sel.i === i ? sel.a : 0) || base(i));
  function formatLine(v: Row, index = ed.paragraph) {
    const list = runs(index);
    const [a, b] =
      sel.i === index && sel.a !== sel.b
        ? [sel.a, sel.b]
        : [0, ed.lines[index].length];
    if (a < 0 || b > ed.lines[index].length) return;
    const middle = sliceRuns(list, a, b).map((r) => ({
      ...r,
      ...v,
      edited: true,
    }));
    const parts = {
      ...ed.parts,
      [index]: [...sliceRuns(list, 0, a), ...middle, ...sliceRuns(list, b)],
    };
    patch({
      parts,
      ...(!list.length
        ? { formats: { ...ed.formats, [index]: { ...base(index), ...v } } }
        : {}),
    });
  }
  function reference(list: Row[], index: number) {
    const rows = list.filter((x) => x.text?.trim() && x.fontSize);
    const sizes = rows.map((x) => Number(x.fontSize)).sort((a, b) => a - b);
    const median = sizes[Math.floor((sizes.length - 1) / 2)] || 14;
    const body = rows.filter(
      (r) => r.fontSize <= median * 1.2 && (!r.bold || r.text.length > 20),
    );
    const pool = body.length
      ? body
      : rows.filter((x) => x.fontSize <= median * 1.2);
    return pool.sort(
      (a, b) =>
        Math.abs((a.rect?.[1] ?? a.i) - index) -
        Math.abs((b.rect?.[1] ?? b.i) - index),
    )[0];
  }
  function addLine(pageBreak = false) {
    const i = ed.lines.length;
    const nearby =
      auto &&
      reference(
        ed.lines.map((text: string, k: number) => ({ ...base(k), i: k, text })),
        i,
      );
    patch({
      lines: [...ed.lines, ""],
      paragraph: i,
      breaks: pageBreak ? [...(ed.breaks || []), i] : ed.breaks,
      formats: {
        ...ed.formats,
        [i]: styleOf(nearby || { font: "Calibri", fontSize: 11 }),
      },
    });
    requestAnimationFrame(() => {
      const el = stageRef.current?.querySelectorAll<HTMLElement>(".wordLine");
      el?.[el.length - 1]?.focus();
    });
  }
  function replaceAll() {
    if (!find) return;
    let count = 0;
    const parts = { ...ed.parts };
    const lines = ed.lines.map((text: string, i: number) => {
      if (!text.includes(find)) return text;
      const list = runs(i),
        out: Row[] = [];
      let pos = 0,
        index = 0;
      while ((index = text.indexOf(find, pos)) !== -1) {
        out.push(...sliceRuns(list, pos, index));
        if (sub)
          out.push({
            ...styleOf(at(list, index) || base(i)),
            text: sub,
            edited: true,
          });
        pos = index + find.length;
        count++;
      }
      parts[i] = [...out, ...sliceRuns(list, pos)];
      return text.split(find).join(sub);
    });
    if (count) patch({ lines, parts });
    M(count ? "تم استبدال " + count + " موضع" : "لا توجد مطابقة في الفقرات");
  }
  function shape(v: Row, remove = false) {
    const shapes = [...(pg.shapes || [])];
    if (remove) shapes.pop();
    else if (v.kind)
      shapes.push({
        x: 20,
        y: 20,
        w: Math.min(130, w - 20),
        h: Math.min(65, h - 20),
        color: "#0f766e",
        ...v,
      });
    else shapes[shapes.length - 1] = { ...shapes.at(-1), ...v };
    patch({
      pages: pages.map((p, i) => (i === ed.page ? { ...p, shapes } : p)),
    });
  }
  function editText(i: number, text: string) {
    const old = ed.lines[i];
    if (old === text) return;
    let a = 0,
      b = 0;
    while (a < Math.min(old.length, text.length) && old[a] === text[a]) a++;
    while (
      b < Math.min(old.length, text.length) - a &&
      old[old.length - 1 - b] === text[text.length - 1 - b]
    )
      b++;
    const list = runs(i),
      insert = text.slice(a, text.length - b);
    const parts = [
      ...sliceRuns(list, 0, a),
      ...(insert
        ? [
            {
              ...styleOf(
                (auto || at(list, a)?.edited ? at(list, a) : null) || base(i),
              ),
              text: insert,
              edited: true,
            },
          ]
        : []),
      ...sliceRuns(list, old.length - b),
    ];
    setSel({ i, a: text.length - b, b: text.length - b });
    patch({
      paragraph: i,
      lines: ed.lines.map((s: string, k: number) => (i === k ? text : s)),
      parts: { ...ed.parts, [i]: parts },
    });
  }
  function chooseParagraph(i: number, a: number, b: number) {
    focus("");
    H("text");
    if (pickWord) {
      const from = styleOf(at(runs(i), a) || base(i));
      copy(from);
      formatLine(from);
      pickingWord(false);
      return;
    }
    setSel((prev) =>
      prev.i === i && prev.a === a && prev.b === b ? prev : { i, a, b },
    );
    if (i !== ed.paragraph) patch({ paragraph: i }, false);
  }
  function wordPage(i: number) {
    focus("");
    const paragraph = Number(
      Object.keys(ed.frames).find((k) => ed.frames[k].page === i) ??
        backgrounds[i].par,
    );
    patch({ wordPage: i, paragraph }, false);
  }
  const stack: Row[] =
    pages ||
    backgrounds.map((bg, i) => ({ ...bg, width: w, height: h, index: i }));
  const selectedIndex = pg ? ed.page : framePage;
  const stageRef = useRef<HTMLDivElement>(null);
  const previews = useRef(new Map<number, Promise<Row>>());
  const total = useRef(pages?.length || 0);
  function preview(index: number) {
    const from = Math.floor(index / 8) * 8;
    if (!previews.current.has(from))
      previews.current.set(
        from,
        thumbnails(
          Array.from(
            { length: Math.min(8, total.current - from) },
            (_, i) => from + i,
          ),
        ),
      );
    return previews.current.get(from)!.then((r) => r[index]);
  }
  function activate(i: number) {
    if (pg) patch({ page: i }, false);
    else wordPage(i);
    requestAnimationFrame(() => {
      const stage = stageRef.current;
      const sheet = stage?.querySelector(".sheet");
      if (stage && sheet)
        stage.scrollTop +=
          sheet.getBoundingClientRect().top -
          stage.getBoundingClientRect().top -
          12;
    });
  }
  function previewButton(p: Row, i: number, big = false) {
    return (
      <PagePreview
        key={p.index}
        order={i}
        item={p}
        chosen={i === selectedIndex}
        select={() => activate(i)}
        load={preview}
        zoom={big ? zoom : undefined}
      />
    );
  }
  const photos: Row[] = ed.photos || [],
    existing: Row[] = pg
      ? (image.objects || []).map((o: Row) => ({
          ...o,
          ...pg.moved?.find((m: Row) => m.index === o.index),
          page: pg.index,
        }))
      : ed.existing || [];
  const onPage = (item: Row) =>
    pg ? item.page === pg.index : !layout || item.wordPage === framePage;
  const qrVisible =
    ed.qr &&
    (pg
      ? ed.qrPage == null || ed.qrPage === pg.index
      : !layout || (ed.qrWordPage ?? 0) === framePage);
  const object = (key: string) =>
    key === "qr"
      ? ed
      : key.startsWith("new")
        ? photos[Number(key.slice(3))]
        : existing[Number(key.slice(3))];
  function position(
    key: string,
    a: Row,
    dx: number,
    dy: number,
    ds: number = 0,
    record = true,
  ) {
    if (key === "qr") {
      patch(box(a.x + dx, a.y + dy, a.size + ds), record);
      return;
    }
    const old = key.startsWith("old");
    if (old && pg) {
      const [mx, my] = [
        [dx, dy],
        [dy, -dx],
        [-dx, -dy],
        [-dy, dx],
      ][pg.rotation / 90];
      const moved = [
        ...(pg.moved || []).filter((m: Row) => m.index !== a.index),
        {
          index: a.index,
          x: clamp(a.x + mx, pg.width - a.size),
          y: clamp(a.y + my, pg.height - a.height),
        },
      ];
      patch(
        { pages: pages.map((p, i) => (i === ed.page ? { ...p, moved } : p)) },
        record,
      );
      return;
    }
    const ratio = a.height / a.size;
    const width = old
      ? a.size
      : Math.min(w, h / ratio, Math.max(24, a.size + ds));
    const updated = {
      ...a,
      size: width,
      height: width * ratio,
      x: clamp(a.x + dx, w - width),
      y: clamp(a.y + dy, h - width * ratio),
      moved: true,
    };
    patch(
      {
        [old ? "existing" : "photos"]: (old ? existing : photos).map((v, i) =>
          i === Number(key.slice(3)) ? updated : v,
        ),
      },
      record,
    );
  }
  async function addPhoto(file: File | Row) {
    uploading(true);
    M("");
    try {
      if (photos.length >= 8)
        throw Error("يمكن إضافة ثماني صور في الحفظ الواحد");
      const item = file instanceof File ? await uploadPhoto(file) : file;
      const img = new Image();
      img.src = "/api?view=1&id=" + item.id;
      await img.decode();
      const size = Math.min(
        w * 0.4,
        (h * 0.4 * img.naturalWidth) / img.naturalHeight,
      );
      patch({
        photos: [
          ...photos,
          {
            id: item.id,
            paragraph: layout ? backgrounds[framePage].par : ed.paragraph,
            wordPage: framePage,
            page: pg?.index,
            x: w * 0.25,
            y: h * 0.3,
            size,
            height: (size * img.naturalHeight) / img.naturalWidth,
          },
        ],
      });
      focus("new" + photos.length);
    } catch (e) {
      M((e as Error).message);
    } finally {
      uploading(false);
    }
  }
  function patch(v: Row, record = true) {
    if (record) {
      past.current = [...past.current.slice(-49), ed];
      future.current = [];
    }
    if (v.page !== undefined && v.page !== ed.page) focus("");
    const result: Row = {
      ...ed,
      ...v,
      dirty: ed.dirty || record || !!gesture.current,
    };
    if (pg && auto && v.text && !ed.text && !ed.manualStyle && image.words) {
      const ref = reference(image.words, ed.ty);
      if (ref) Object.assign(result, styleOf(ref));
    }
    if (pg) {
      if (v.page !== undefined || v.pages) {
        const current = result.pages[result.page];
        if (current?.index !== pg.index) {
          Object.assign(result, {
            text: "",
            manualStyle: false,
            tx: 36,
            ty: Math.min(200, current.height / 2),
            fontSize: 16,
            color: "#13233a",
            font: "Arial",
            bold: false,
            italic: false,
            ...current.label,
          });
        }
        if (
          result.qr &&
          !result.pages.some((p: Row) => p.index === result.qrPage)
        )
          result.qr = "";
        result.photos = (result.photos || []).filter((v: Row) =>
          result.pages.some((p: Row) => p.index === v.page),
        );
      }
      if (
        [
          "text",
          "tx",
          "ty",
          "color",
          "fontSize",
          "font",
          "bold",
          "italic",
        ].some((k) => k in v)
      ) {
        const { text, tx, ty, fontSize, font, color, bold, italic } = result;
        result.pages = result.pages.map((p: Row, i: number) =>
          i === result.page
            ? {
                ...p,
                label: { text, tx, ty, fontSize, font, color, bold, italic },
              }
            : p,
        );
      }
    }
    change(result);
  }
  function undo(back: boolean) {
    const from = back ? past : future,
      to = back ? future : past;
    const next = from.current.pop();
    if (next) {
      to.current.push(ed);
      change({ ...next, dirty: true });
    }
  }
  function rearrange(step: number) {
    const next = [...pages],
      i = ed.page;
    next.splice(i, 1);
    if (step) next.splice(i + step, 0, pg);
    patch({ pages: next, page: Math.min(next.length - 1, i + step) });
  }
  const clamp = (n: number, max: number, min = 0) =>
    Math.max(min, Math.min(Math.round(n), max));
  const box = (x: number, y: number, s: number) => {
    const size = clamp(s, Math.floor(Math.min(w, h)), 24);
    return { size, x: clamp(x, w - size), y: clamp(y, h - size) };
  };
  function begin(e: React.PointerEvent<HTMLElement>, type: string, key = "qr") {
    if (!e.isPrimary) return;
    focus(type === "text" ? "" : key);
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const stage = e.currentTarget
      .closest(".workspace")!
      .querySelector(".stage") as HTMLElement;
    const sheet = stage.querySelector(".sheet") as HTMLElement;
    const bounds = sheet.getBoundingClientRect();
    gesture.current = {
      type,
      key,
      x: e.clientX,
      y: e.clientY,
      start: ed,
      initial: object(key),
      width: bounds.width,
      stage,
      sheet,
      left: bounds.left,
      top: bounds.top,
      id: e.pointerId,
      pad: e.currentTarget.classList.contains("dragPad"),
    };
    past.current = [...past.current.slice(-49), ed];
    future.current = [];
    H(type === "text" ? "text" : key === "qr" ? "qr" : "photo");
  }
  const frame = useRef(0);
  function stop() {
    cancelAnimationFrame(frame.current);
    gesture.current = null;
  }
  useEffect(() => () => stop(), []);
  function move(e: React.PointerEvent) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    e.preventDefault();
    g.cx = e.clientX;
    g.cy = e.clientY;
    cancelAnimationFrame(frame.current);
    translate();
  }
  function translate() {
    const g = gesture.current;
    if (!g) return;
    const edge = g.stage.getBoundingClientRect();
    const beforeY = g.stage.scrollTop,
      beforeX = g.stage.scrollLeft;
    const speed = (p: number, lo: number, hi: number) =>
      p < lo + 38
        ? -Math.min(16, (lo + 38 - p) / 3)
        : p > hi - 38
          ? Math.min(16, (p - hi + 38) / 3)
          : 0;
    if (!g.pad) {
      g.stage.scrollTop += speed(
        g.cy,
        Math.max(0, edge.top),
        Math.min(innerHeight, edge.bottom),
      );
      g.stage.scrollLeft += speed(g.cx, edge.left, edge.right);
    }
    if (beforeY !== g.stage.scrollTop || beforeX !== g.stage.scrollLeft)
      frame.current = requestAnimationFrame(translate);
    const r = g.sheet.getBoundingClientRect();
    const dx = ((g.cx - g.x + g.left - r.left) * w) / g.width,
      dy = ((g.cy - g.y + g.top - r.top) * h) / g.width,
      a = g.start;
    if (g.type === "text")
      patch(
        { tx: clamp(a.tx + dx, w - 40), ty: clamp(a.ty + dy, h - 30) },
        false,
      );
    else
      position(
        g.key,
        g.key === "qr"
          ? a
          : g.key.startsWith("new")
            ? a.photos[Number(g.key.slice(3))]
            : g.initial,
        g.type === "size" ? 0 : dx,
        g.type === "size" ? 0 : dy,
        g.type === "size" ? (Math.abs(dx) > Math.abs(dy) ? dx : dy) : 0,
        false,
      );
  }
  function nudge(dx: number, dy: number) {
    if (active && object(active)) position(active, object(active), dx, dy);
  }
  function layer(key: string, item: Row, src: string) {
    const W = key.startsWith("old") && pg ? pg.width : w,
      L = key.startsWith("old") && pg ? pg.height : h;
    return (
      <div
        key={key}
        role="button"
        tabIndex={0}
        aria-label={key === "qr" ? "تحريك الرمز" : "تحريك الصورة"}
        className={"qrObject " + (active === key ? "picked" : "")}
        style={{
          width: (item.size / W) * 100 + "%",
          height: ((key === "qr" ? item.size : item.height) / L) * 100 + "%",
          left: (item.x / W) * 100 + "%",
          top: (item.y / L) * 100 + "%",
        }}
        onPointerDown={(e) => begin(e, "move", key)}
        onKeyDown={(e) => {
          if (e.key.startsWith("Arrow")) {
            e.preventDefault();
            position(
              key,
              item,
              e.key === "ArrowLeft" ? -2 : e.key === "ArrowRight" ? 2 : 0,
              e.key === "ArrowUp" ? -2 : e.key === "ArrowDown" ? 2 : 0,
            );
          }
        }}
      >
        <img
          draggable={false}
          src={src}
          alt={key === "qr" ? "الرمز المدرج" : "صورة المستند"}
        />
        {!key.startsWith("old") && (
          <span
            aria-label="تغيير الحجم"
            onPointerDown={(e) => begin(e, "size", key)}
          />
        )}
      </div>
    );
  }
  async function submit(copy: boolean) {
    B(true);
    M("");
    try {
      const updates = pendingPdf.current?.();
      await save(
        copy
          ? filename.trim() + ed.name.slice(ed.name.lastIndexOf("."))
          : undefined,
        fullMode
          ? snapshot.current?.()
          : updates
            ? {
                ...ed,
                pages: pages.map((p, i) =>
                  i === ed.page ? { ...p, edits: updates } : p,
                ),
              }
            : undefined,
      );
    } catch (e) {
      M((e as Error).message);
    } finally {
      B(false);
    }
  }
  function field(k: string, label: string, max: number, min = 0) {
    return (
      <label>
        {label}
        <input
          type="number"
          value={ed[k] ?? 16}
          min={min}
          max={max}
          onChange={(e) => {
            const v = clamp(+e.target.value, max, min);
            patch(k === "size" ? box(ed.x, ed.y, v) : { [k]: v });
          }}
        />
      </label>
    );
  }
  if (!pg && ed.simple)
    return (
      <section className="simpleWord" translate="no">
        <div className="between">
          <h2>عرض الفقرات</h2>
          <bdi>{ed.name}</bdi>
        </div>
        <p>يُعرض النص هنا بلون واضح. يبقى تنسيق الملف محفوظًا عند تبديل العرض.</p>
        <div className="actions">
          <button
            disabled={busy}
            onClick={() => change({ ...ed, simple: false })}
          >
            عرض التصميم
          </button>
          <button
            disabled={busy}
            className="primary"
            onClick={() =>
              pages?.some((p) => p.signed) ? showCopy(true) : submit(false)
            }
          >
            حفظ التعديلات
          </button>
          <button disabled={busy} onClick={() => change(null)}>
            إغلاق المحرر
          </button>
        </div>
        {problem && <p role="alert">{problem}</p>}
        {ed.lines.map((line: string, i: number) => {
          if (ed.backgrounds?.some((bg: Row) => bg.par === i))
            return <hr key={i} />;
          if (layout && !ed.frames?.[i] && !line) return null;
          return (
            <textarea
              key={i}
              aria-label={"فقرة " + (i + 1)}
              dir="auto"
              rows={Math.max(1, line.split("\n").length)}
              value={line}
              onChange={(e) => editText(i, e.target.value)}
            />
          );
        })}
      </section>
    );
  return (
    <div className="studio" translate="no">
      {rich !== null && !pg && (
        <RichParagraph
          runs={runs(rich)}
          paragraph={rich}
          rtl={
            ed.directions?.[rich] ??
            (paper.paragraphs?.[rich]?.rtl ||
              !/^[a-z]/i.test(ed.lines[rich]?.trim() || ""))
          }
          alignment={
            ed.alignments?.[rich] || paper.paragraphs?.[rich]?.align || ""
          }
          close={() => openRich(null)}
          apply={(value, rtl, align) => {
            const lines = [...ed.lines];
            lines[rich] = value.map((x) => x.text).join("");
            patch({
              lines,
              parts: { ...ed.parts, [rich]: value },
              directions: { ...ed.directions, [rich]: rtl },
              alignments: { ...ed.alignments, [rich]: align },
            });
            openRich(null);
          }}
        />
      )}
      <div className="edithead between">
        <div className="filename">
          <FileText />
          <bdi>{ed.name}</bdi>
          <small>إصدار {ed.rev}</small>
          {draftInfo && <small role="status">{draftInfo}</small>}
          {pg && (
            <small>
              {pg.scanned ? "صفحة مصورة أو بلا نص • استخدم OCR" : "صفحة نصية"}
            </small>
          )}
          {pages?.some((p) => p.signed) && (
            <small role="alert">احفظ نسخة للحفاظ على التوقيع الأصلي</small>
          )}
          {clipboard && (
            <small role="status" className="formatSaved">
              تنسيق محفوظ · <bdi>{clipboard.sourceFont || clipboard.font}</bdi>{" "}
              · {clipboard.fontSize}{" "}
              <span style={{ backgroundColor: clipboard.color }} />{" "}
              <button
                onClick={() => copy(null)}
                aria-label="مسح التنسيق المحفوظ"
              >
                ×
              </button>
            </small>
          )}
        </div>
        <div className="actions">
          {!pg && (
            <button
              disabled={busy || loadingPhoto}
              onClick={async () => {
                B(true);
                try {
                  await exportPDF(fullMode ? snapshot.current?.() : undefined);
                } catch (e: any) {
                  M(e.message);
                } finally {
                  B(false);
                }
              }}
            >
              معاينة الصفحات وتصدير PDF
            </button>
          )}
          {!pg && (
            <button
              disabled={busy || loadingPhoto}
              onClick={() => change({ ...ed, placement: !ed.placement })}
              hidden={!!ed.dirty}
            >
              {fullMode ? "تخطيط الصفحة" : "تحرير المستند"}
            </button>
          )}
          <button
            disabled={busy || loadingPhoto}
            onClick={() =>
              pages?.some((p) => p.signed) ? showCopy(true) : submit(false)
            }
            className="primary"
          >
            <Save /> {busy ? "جارٍ الحفظ…" : "حفظ التعديلات"}
          </button>
          <button
            disabled={busy || loadingPhoto}
            onClick={() => showCopy(!copying)}
          >
            <Copy />
            حفظ نسخة
          </button>
          <button
            aria-label="إغلاق المحرر"
            disabled={busy || loadingPhoto}
            onClick={() => change(null)}
          >
            <X />
          </button>
        </div>
      </div>
      {copying && (
        <form
          className="copybar"
          onSubmit={(e) => {
            e.preventDefault();
            submit(true);
          }}
        >
          <label>
            اسم النسخة{" "}
            <input
              required
              autoFocus
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
            />
          </label>
          <bdi>{ed.name.slice(ed.name.lastIndexOf("."))}</bdi>
          <button className="primary" disabled={!filename.trim() || busy}>
            حفظ في المجلد نفسه
          </button>
          <button
            type="button"
            disabled={busy || loadingPhoto}
            onClick={() => showCopy(false)}
          >
            إلغاء
          </button>
        </form>
      )}
      {problem && <p role="alert">{problem}</p>}
      {fullMode ? (
        <div inert={busy}>
          <FullWord
            ed={ed}
            snapshot={snapshot}
            update={change}
            create={create}
            codes={codes}
            upload={uploadPhoto}
            lock={uploading}
            notify={M}
          />
        </div>
      ) : (
        <div className="editgrid" inert={busy}>
          <div className="workspace">
            <div className="toolbar">
              {!pg && (
                <button
                  className="richLaunch"
                  onClick={() => openRich(ed.paragraph || 0)}
                >
                  تنسيق الفقرة
                </button>
              )}
              <button
                title="تراجع"
                disabled={!past.current.length}
                onClick={() => undo(true)}
              >
                <Undo2 />
              </button>
              <button
                title="إعادة"
                disabled={!future.current.length}
                onClick={() => undo(false)}
              >
                <Redo2 />
              </button>
              {pg?.edits && pg.edits !== image.rendered && (
                <small aria-live="polite">تحديث الورقة…</small>
              )}
              {pg && (
                <>
                  <button
                    title="السابقة"
                    disabled={!ed.page}
                    onClick={() => activate(ed.page - 1)}
                  >
                    <ChevronRight />
                  </button>
                  <span>
                    {ed.page + 1} / {pages.length}
                  </span>
                  <button
                    title="التالية"
                    disabled={ed.page === pages.length - 1}
                    onClick={() => activate(ed.page + 1)}
                  >
                    <ChevronLeft />
                  </button>
                </>
              )}
              {layout && backgrounds.length > 1 && (
                <>
                  <button
                    disabled={!framePage}
                    onClick={() => activate(framePage - 1)}
                  >
                    السابقة
                  </button>
                  <span>
                    {framePage + 1} / {backgrounds.length}
                  </span>
                  <button
                    disabled={framePage === backgrounds.length - 1}
                    onClick={() => activate(framePage + 1)}
                  >
                    التالية
                  </button>
                </>
              )}
              <button
                title="تصغير"
                disabled={zoom <= 50}
                onClick={() => Z(zoom - 25)}
              >
                <ZoomOut />
              </button>
              <button onClick={() => Z(100)}>{zoom}%</button>
              <button
                title="تكبير"
                disabled={zoom >= 250}
                onClick={() => Z(zoom + 25)}
              >
                <ZoomIn />
              </button>
            </div>
            {active &&
              object(active) &&
              (active === "qr" ? qrVisible : onPage(object(active))) && (
                <div className="movePad" dir="ltr">
                  <button
                    aria-label="تحريك لليسار"
                    onClick={() => nudge(-5, 0)}
                  >
                    <ArrowLeft />
                  </button>
                  <button aria-label="تحريك لأعلى" onClick={() => nudge(0, -5)}>
                    <ArrowUp />
                  </button>
                  <span
                    className="dragPad"
                    onPointerDown={(e) => begin(e, "move", active)}
                    onPointerMove={move}
                    onPointerUp={stop}
                    onPointerCancel={stop}
                    onLostPointerCapture={stop}
                  >
                    <Move /> اسحب
                  </span>
                  <button aria-label="تحريك لأسفل" onClick={() => nudge(0, 5)}>
                    <ArrowDown />
                  </button>
                  <button aria-label="تحريك لليمين" onClick={() => nudge(5, 0)}>
                    <ArrowRight />
                  </button>
                  {!active.startsWith("old") && (
                    <button
                      className="red"
                      aria-label="إزالة العنصر"
                      onClick={() => {
                        patch(
                          active === "qr"
                            ? { qr: "" }
                            : {
                                photos: photos.filter(
                                  (_, i) => "new" + i !== active,
                                ),
                              },
                        );
                        focus("");
                      }}
                    >
                      <Trash2 />
                    </button>
                  )}
                </div>
              )}
            <div className={"reader " + (stack.length > 1 ? "multi" : "")}>
              {stack.length > 1 && (
                <nav aria-label="معاينات الصفحات" className="pageRail">
                  {stack.map((p, i) => previewButton(p, i))}
                </nav>
              )}
              <div className="stage" dir="ltr" ref={stageRef}>
                {stack
                  .slice(0, selectedIndex)
                  .map((p, i) => previewButton(p, i, true))}
                <div
                  className="sheet"
                  onPointerDown={(e) => {
                    if (e.target === e.currentTarget) focus("");
                  }}
                  style={{ width: zoom + "%", aspectRatio: w + "/" + h }}
                  onPointerMove={move}
                  onPointerUp={stop}
                  onLostPointerCapture={stop}
                  onPointerCancel={stop}
                >
                  {pg ? (
                    image.src ? (
                      <img
                        className="sheetPage"
                        alt="معاينة الصفحة"
                        style={{
                          width: (pg.width / w) * 100 + "%",
                          height: (pg.height / h) * 100 + "%",
                          transform:
                            "translate(-50%,-50%) rotate(" +
                            pg.rotation +
                            "deg)",
                        }}
                        src={image.src}
                      />
                    ) : (
                      <p>تحميل الصفحة…</p>
                    )
                  ) : (
                    <div
                      className={layout ? "word framed" : "word"}
                      dir="rtl"
                      style={
                        !layout && paper.margins
                          ? { padding: paper.margins.map(paperUnits).join(" ") }
                          : undefined
                      }
                    >
                      {!layout && paper.header && (
                        <div className="pageText" dir="auto">
                          {paper.header}
                        </div>
                      )}
                      {!layout &&
                        !ed.lines.some((v: string) => v.trim()) &&
                        !ed.tables?.length && (
                          <p>
                            لا توجد فقرات نصية قابلة للقراءة هنا. يمكنك الكتابة
                            في المساحة أدناه أو تحويل الصور إلى نص عبر القراءة
                            البصرية.
                          </p>
                        )}
                      {layout && (
                        <img
                          src={backgrounds[framePage].src}
                          alt="خلفية الصفحة"
                          draggable={false}
                        />
                      )}
                      {[
                        ...(ed.content || []),
                        ...ed.lines
                          .map((_: string, index: number) => ({ index }))
                          .slice(
                            ed.content?.filter(
                              (v: Row) => v.index !== undefined,
                            ).length || 0,
                          ),
                      ].map((entry: Row) => {
                        if (entry.table !== undefined)
                          return (
                            <table key={"table" + entry.table}>
                              <tbody>
                                {ed.tables[entry.table].map(
                                  (row: string[], r: number) => (
                                    <tr key={r}>
                                      {row.map((cell, c) => (
                                        <td key={c}>
                                          <textarea
                                            aria-label={
                                              "خلية " + (r + 1) + "-" + (c + 1)
                                            }
                                            rows={1}
                                            value={cell}
                                            onChange={(e) => {
                                              const tables = structuredClone(
                                                ed.tables,
                                              );
                                              tables[entry.table][r][c] =
                                                e.target.value;
                                              patch({ tables });
                                            }}
                                          />
                                        </td>
                                      ))}
                                    </tr>
                                  ),
                                )}
                              </tbody>
                            </table>
                          );
                        const i = entry.index,
                          line = ed.lines[i];
                        const box = ed.frames?.[i];
                        if (layout && (!box || box.page !== framePage))
                          return null;
                        if (entry.split && !line)
                          return <hr key={i} title="فاصل صفحة" />;
                        return (
                          <div key={i} style={{ display: "contents" }}>
                            {!layout &&
                              ed.inline?.[i]?.map((src: string, k: number) => (
                                <img
                                  key={k}
                                  className="wordPhoto"
                                  src={src}
                                  alt="صورة ضمن الفقرة"
                                />
                              ))}
                            {(ed.breaks?.includes(i) ||
                              (!layout &&
                                paper.paragraphs?.[i]?.pageBreak)) && (
                              <hr title="فاصل صفحة" />
                            )}
                            {ed.lists?.[i] && ed.lists[i] !== "Normal" && (
                              <small>
                                {ed.lists[i] === "List Bullet" ? "•" : "١."}
                              </small>
                            )}
                            <WordLine
                              i={i}
                              line={line}
                              w={w}
                              runs={runs(i)}
                              layout={layout}
                              onSelect={(a, b) => chooseParagraph(i, a, b)}
                              onEdit={(text) => editText(i, text)}
                              style={{
                                ...displayStyle(base(i), w),
                                textAlign:
                                  ed.alignments?.[i] ||
                                  paper.paragraphs?.[i]?.align ||
                                  undefined,
                                direction:
                                  ed.directions?.[i] == null
                                    ? paper.paragraphs?.[i]?.rtl
                                      ? "rtl"
                                      : undefined
                                    : ed.directions[i]
                                      ? "rtl"
                                      : "ltr",
                                ...(layout
                                  ? {
                                      top: (box.y / h) * 100 + "%",
                                      left: (box.x / w) * 100 + "%",
                                      width: (box.w / w) * 100 + "%",
                                      height: (box.h / h) * 100 + "%",
                                    }
                                  : {
                                      ...paragraphCSS(i),
                                      fontSize:
                                        "max(14px," +
                                        (base(i).fontSize / w) * 100 +
                                        "cqw)",
                                    }),
                                borderColor:
                                  i === ed.paragraph
                                    ? "#0f766e"
                                    : "transparent",
                              }}
                            />
                          </div>
                        );
                      })}
                      {!layout && paper.footer && (
                        <div className="pageText" dir="auto">
                          {paper.footer}
                        </div>
                      )}
                    </div>
                  )}
                  {!pg && (
                    <WordBlocks
                      items={ed.floaters || []}
                      page={framePage}
                      w={w}
                      h={h}
                      update={(floaters, record) => patch({ floaters }, record)}
                    />
                  )}
                  {pg?.shapes?.map((s: Row, i: number) => (
                    <div
                      key={"shape" + i}
                      style={{
                        position: "absolute",
                        pointerEvents: "none",
                        top: (s.y / h) * 100 + "%",
                        left: (s.x / w) * 100 + "%",
                        width: (s.w / w) * 100 + "%",
                        height: (s.h / h) * 100 + "%",
                        border: "2px solid " + s.color,
                        borderRadius: s.kind === "oval" ? "50%" : 0,
                        zIndex: 2,
                      }}
                    />
                  ))}
                  {pg && ed.text && (
                    <div
                      dir="rtl"
                      onPointerDown={(e) => begin(e, "text")}
                      className="overlayText"
                      style={{
                        top: (ed.ty / h) * 100 + "%",
                        left: (ed.tx / w) * 100 + "%",
                        ...displayStyle(styleOf(ed), w),
                      }}
                    >
                      {ed.text}
                    </div>
                  )}
                  {pg && image.words && (
                    <PdfLayer
                      auto={auto}
                      key={pg.index + ":" + pg.rotation}
                      pg={pg}
                      words={image.words}
                      rendered={pg.edits === image.rendered}
                      pendingPdf={pendingPdf}
                      clipboard={clipboard}
                      copy={copy}
                      sampleLabel={
                        panel === "text" && pickLabel
                          ? (v) => {
                              patch({ ...styleOf(v), manualStyle: true });
                              pickingLabel(false);
                            }
                          : undefined
                      }
                      mode={panel === "erase" ? "erase" : "select"}
                      commit={(edits) =>
                        patch({
                          pages: pages.map((p, i) =>
                            i === ed.page ? { ...p, edits } : p,
                          ),
                        })
                      }
                    />
                  )}
                  <div
                    className="oldObjects"
                    style={
                      pg
                        ? {
                            width: (pg.width / w) * 100 + "%",
                            height: (pg.height / h) * 100 + "%",
                            transform:
                              "translate(-50%,-50%) rotate(" +
                              pg.rotation +
                              "deg)",
                          }
                        : {}
                    }
                  >
                    {existing.map(
                      (item, i) =>
                        (!layout || item.par === backgrounds[framePage].par) &&
                        layer("old" + i, item, item.src),
                    )}
                  </div>
                  {photos.map(
                    (item, i) =>
                      onPage(item) &&
                      layer("new" + i, item, "/api?view=1&id=" + item.id),
                  )}
                  {qrVisible && layer("qr", ed, "/api?view=1&id=" + ed.qr)}
                </div>
                {stack
                  .slice(selectedIndex + 1)
                  .map((p, i) => previewButton(p, i + selectedIndex + 1, true))}
              </div>
            </div>
          </div>
          <div className="properties">
            {pg && (
              <>
                <h3>الصفحات</h3>
                {pg.correction > 0 && (
                  <small>
                    اكتُشف نص جانبي. يمكنك تعديل الاتجاه بزر التدوير.
                  </small>
                )}
                <div className="pages">
                  {pages.map((p, i) => (
                    <button
                      key={p.index}
                      aria-pressed={ed.page === i}
                      onClick={() => activate(i)}
                    >
                      {i + 1}
                    </button>
                  ))}
                </div>
                <div className="actions">
                  <button
                    title="تدوير"
                    onClick={() =>
                      patch({
                        pages: pages.map((v, i) =>
                          i === ed.page
                            ? { ...v, rotation: (v.rotation + 90) % 360 }
                            : v,
                        ),
                        ...(qrVisible
                          ? {
                              x: clamp(h - ed.y - ed.size, h - ed.size),
                              y: clamp(ed.x, w - ed.size),
                            }
                          : {}),
                        photos: photos.map((item) => {
                          if (!onPage(item)) return item;
                          const scale = Math.min(
                            1,
                            h / item.size,
                            w / item.height,
                          );
                          return {
                            ...item,
                            x: clamp(
                              h - item.y - item.height,
                              h - item.size * scale,
                            ),
                            y: clamp(item.x, w - item.height * scale),
                            size: item.size * scale,
                            height: item.height * scale,
                          };
                        }),
                      })
                    }
                  >
                    <RotateCw />
                    تدوير
                  </button>
                  <button
                    title="تقديم"
                    disabled={ed.page === 0}
                    onClick={() => rearrange(-1)}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    title="تأخير"
                    disabled={ed.page === pages.length - 1}
                    onClick={() => rearrange(1)}
                  >
                    <ArrowDown />
                  </button>
                  <button
                    title="حذف الصفحة"
                    disabled={pages.length === 1}
                    onClick={() => rearrange(0)}
                  >
                    <Trash2 />
                  </button>
                </div>
              </>
            )}
            {pg && (
              <div className="segments">
                <button
                  aria-pressed={panel === "select"}
                  onClick={() => H("select")}
                >
                  <TextCursorInput />
                  تحديد النص
                </button>
                <button
                  aria-pressed={panel === "erase"}
                  onClick={() => H("erase")}
                >
                  <Eraser />
                  مسح
                </button>
              </div>
            )}
            <div className="segments">
              <button aria-pressed={panel === "qr"} onClick={() => H("qr")}>
                <QrCode />
                إدراج QR
              </button>
              <button aria-pressed={panel === "text"} onClick={() => H("text")}>
                {pg ? "إضافة نص" : "الفقرات"}
              </button>
              <button
                aria-pressed={panel === "photo"}
                onClick={() => H("photo")}
              >
                <ImagePlus />
                صورة
              </button>
            </div>
            <label className="autoStyle">
              <input
                type="checkbox"
                checked={auto}
                onChange={(e) => autoSet(e.target.checked)}
              />{" "}
              مطابقة التنسيق تلقائيًا
            </label>
            {pg ? (
              <details className="wordTools">
                <summary>إضافة شكل</summary>
                <div className="bar">
                  <button onClick={() => shape({ kind: "rect" })}>
                    مستطيل
                  </button>
                  <button onClick={() => shape({ kind: "oval" })}>
                    بيضاوي
                  </button>
                </div>
                {pg.shapes?.length > 0 && (
                  <>
                    {Object.entries({
                      x: "أفقي",
                      y: "رأسي",
                      w: "العرض",
                      h: "الارتفاع",
                    }).map(([k, label]) => (
                      <label key={k}>
                        {label}
                        <input
                          type="number"
                          value={pg.shapes.at(-1)[k]}
                          onChange={(e) => {
                            const last = pg.shapes.at(-1);
                            const max =
                              k === "x"
                                ? w - last.w
                                : k === "y"
                                  ? h - last.h
                                  : k === "w"
                                    ? w - last.x
                                    : h - last.y;
                            shape({
                              [k]: clamp(
                                +e.target.value,
                                max,
                                ["w", "h"].includes(k) ? 1 : 0,
                              ),
                            });
                          }}
                        />
                      </label>
                    ))}
                    <input
                      aria-label="لون الشكل"
                      type="color"
                      value={pg.shapes.at(-1).color}
                      onChange={(e) => shape({ color: e.target.value })}
                    />
                    <button onClick={() => shape({}, true)}>حذف آخر شكل</button>
                  </>
                )}
              </details>
            ) : (
              <details className="wordTools">
                <summary>بحث واستبدال وتنسيق الفقرات</summary>
                <input
                  placeholder="بحث في الفقرات"
                  value={find}
                  onChange={(e) => F(e.target.value)}
                />
                <input
                  placeholder="النص البديل"
                  value={sub}
                  onChange={(e) => U(e.target.value)}
                />
                {find && (
                  <p>
                    المطابقات{" "}
                    {ed.lines.reduce(
                      (n: number, t: string) => n + t.split(find).length - 1,
                      0,
                    )}
                  </p>
                )}
                <button disabled={!find} onClick={replaceAll}>
                  استبدال الكل
                </button>
                <label>
                  المحاذاة
                  <select
                    value={ed.alignments?.[ed.paragraph] || ""}
                    onChange={(e) =>
                      patch({
                        alignments: {
                          ...ed.alignments,
                          [ed.paragraph]: e.target.value,
                        },
                      })
                    }
                  >
                    <option value="">تلقائية</option>
                    <option value="right">يمين</option>
                    <option value="center">وسط</option>
                    <option value="left">يسار</option>
                    <option value="justify">ضبط</option>
                  </select>
                </label>
                {!layout && (
                  <>
                    <label>
                      تباعد الأسطر
                      <select
                        value={ed.lineSpacing?.[ed.paragraph] || ""}
                        onChange={(e) => {
                          const lineSpacing = { ...ed.lineSpacing };
                          if (e.target.value)
                            lineSpacing[ed.paragraph] = Number(e.target.value);
                          else delete lineSpacing[ed.paragraph];
                          patch({ lineSpacing });
                        }}
                      >
                        <option value="">حسب المستند</option>
                        {[1, 1.15, 1.5, 2, 2.5, 3].map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      تنسيق القائمة
                      <select
                        value={ed.lists?.[ed.paragraph] || "Normal"}
                        onChange={(e) =>
                          patch({
                            lists: {
                              ...ed.lists,
                              [ed.paragraph]: e.target.value,
                            },
                          })
                        }
                      >
                        <option value="Normal">عادي</option>
                        <option value="List Bullet">نقطية</option>
                        <option value="List Number">مرقمة</option>
                      </select>
                    </label>
                    <button onClick={() => addLine(true)}>إضافة صفحة</button>
                    <button
                      onClick={() =>
                        patch({
                          breaks: [
                            ...(ed.breaks || []).filter(
                              (i: number) => i !== ed.paragraph,
                            ),
                            ...((ed.breaks || []).includes(ed.paragraph)
                              ? []
                              : [ed.paragraph]),
                          ],
                        })
                      }
                    >
                      تبديل فاصل قبل الفقرة
                    </button>
                  </>
                )}
              </details>
            )}
            {!pg && (
              <InsertBlock
                disabled={(ed.floaters?.length || 0) >= 50}
                add={(rows, cols, text) => {
                  const items = ed.floaters || [],
                    width = Math.floor(
                      Math.min(w * 0.83, text ? 240 : Math.max(230, cols * 95)),
                    ),
                    height = Math.floor(
                      Math.min(h * 0.7, text ? 57 : rows * 34),
                    );
                  const block = {
                    kind: text ? "text" : "table",
                    page: framePage,
                    par: layout ? backgrounds[framePage].par : ed.paragraph,
                    x: Math.floor((w - width) / 2),
                    y: Math.min(
                      h - height,
                      Math.floor(h * 0.32 + (items.length % 4) * 85),
                    ),
                    width,
                    height,
                    cells: Array.from({ length: rows }, () =>
                      Array(cols).fill(""),
                    ),
                  };
                  patch({ floaters: [...items, block] });
                  requestAnimationFrame(() => {
                    const el =
                      stageRef.current?.querySelector(
                        ".movableWord:last-of-type textarea",
                      ) ||
                      Array.from(
                        stageRef.current?.querySelectorAll(
                          ".movableWord textarea",
                        ) || [],
                      ).at(-1);
                    el?.scrollIntoView({ block: "nearest" });
                  });
                }}
              />
            )}
            {active && active !== "qr" && object(active) && (
              <div className="coords">
                {["x", "y"].map((k, i) => (
                  <label key={k}>
                    {i ? "رأسي" : "أفقي"}
                    <input
                      type="number"
                      min={0}
                      value={Math.round(object(active)[k])}
                      onChange={(e) => {
                        const a = object(active),
                          v = +e.target.value - a[k];
                        const [dx, dy] =
                          active.startsWith("old") && pg
                            ? [
                                [i ? 0 : v, i ? v : 0],
                                [i ? -v : 0, i ? 0 : v],
                                [i ? 0 : -v, i ? -v : 0],
                                [i ? v : 0, i ? 0 : -v],
                              ][pg.rotation / 90]
                            : [i ? 0 : v, i ? v : 0];
                        position(active, a, dx, dy);
                      }}
                    />
                  </label>
                ))}
              </div>
            )}
            {panel === "photo" ? (
              <>
                <label className="btn wide">
                  <ImagePlus />
                  {loadingPhoto ? "تحميل الصورة…" : "رفع صورة وإدراجها"}
                  <input
                    disabled={loadingPhoto}
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.gif,.avif,.bmp"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) addPhoto(f);
                      e.target.value = "";
                    }}
                  />
                </label>
                <select
                  aria-label="صورة من ملفاتي"
                  value=""
                  disabled={loadingPhoto}
                  onChange={(e) => {
                    const f = pictures.find((f) => f.id === e.target.value);
                    if (f) addPhoto(f);
                  }}
                >
                  <option value="">صورة من ملفاتي</option>
                  {pictures.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
                <p>
                  تُحفظ الصورة في ملفاتي. اسحب الصورة لضبط موضعها واسحب الزاوية
                  لتغيير حجمها.
                </p>
              </>
            ) : panel === "erase" ? (
              <p>اسحب مستطيلًا فوق ما تريد مسحه ثم أكّد العملية.</p>
            ) : panel === "select" ? (
              <p>
                {image.words?.length
                  ? "اضغط كلمة أو اسحب عبر كلمات متجاورة، ثم حدّث النص أو احذفه."
                  : "لا يوجد نص قابل للتحديد هنا. حوّل الصفحة إلى Word للتعرّف على النص أو استخدم مسح."}
              </p>
            ) : panel === "qr" ? (
              <>
                <input
                  type="search"
                  aria-label="بحث عن رمز QR"
                  placeholder="بحث عن رمز QR"
                  value={qrQuery}
                  onChange={(e) => setQrQuery(e.target.value)}
                />
                <select
                  aria-label="اختيار الرمز"
                  value={ed.qr || ""}
                  onChange={(e) => {
                    patch({
                      qr: e.target.value,
                      qrPage: pg?.index,
                      qrParagraph: layout
                        ? backgrounds[framePage].par
                        : ed.paragraph,
                      qrWordPage: framePage,
                      ...box(ed.x, ed.y, ed.size),
                    });
                    focus(e.target.value ? "qr" : "");
                  }}
                >
                  <option value="">بدون رمز</option>
                  {codes
                    .filter((x) => x.id === ed.qr || matchQr(x.name))
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                </select>
                <button className="wide" onClick={create}>
                  <Plus />
                  رمز جديد
                </button>
                {ed.qr && (
                  <>
                    <p>
                      اسحب الرمز أو مقبض «اسحب» في أي اتجاه. استمر قرب حافة
                      الصفحة لتمريرها، أو أدخل الإحداثيات أدناه.
                    </p>
                    <div className="coords">
                      {field("x", "أفقي", w - ed.size)}
                      {field("y", "رأسي", h - ed.size)}
                      {field("size", "الحجم", Math.min(w, h), 24)}
                    </div>
                    <input
                      aria-label="حجم الرمز"
                      type="range"
                      min={24}
                      max={Math.min(w, h)}
                      value={ed.size}
                      onChange={(e) => patch(box(ed.x, ed.y, +e.target.value))}
                    />
                    <button
                      onClick={() =>
                        patch(
                          box((w - ed.size) / 2, (h - ed.size) / 2, ed.size),
                        )
                      }
                    >
                      توسيط
                    </button>
                    <button className="red" onClick={() => patch({ qr: "" })}>
                      إزالة
                    </button>
                  </>
                )}
              </>
            ) : (
              <>
                {pg ? (
                  <>
                    <textarea
                      placeholder="اكتب النص هنا"
                      value={ed.text || ""}
                      onChange={(e) => patch({ text: e.target.value })}
                    />
                    <div className="coords">
                      {field("tx", "أفقي", w - 40)}
                      {field("ty", "رأسي", h - 30)}
                    </div>
                  </>
                ) : (
                  <>
                    <p>
                      {sel.i === ed.paragraph && sel.a !== sel.b ? (
                        <>
                          التنسيق للتحديد «
                          <bdi>
                            {ed.lines[ed.paragraph]
                              .slice(sel.a, sel.b)
                              .slice(0, 35)}
                          </bdi>
                          »
                        </>
                      ) : (
                        "تنسيق الفقرة " + (ed.paragraph + 1)
                      )}
                    </p>
                    {layout && (
                      <textarea
                        aria-label="تعديل السطر"
                        dir="auto"
                        value={ed.lines[ed.paragraph]}
                        onSelect={(e) =>
                          chooseParagraph(
                            ed.paragraph,
                            e.currentTarget.selectionStart,
                            e.currentTarget.selectionEnd,
                          )
                        }
                        onChange={(e) => editText(ed.paragraph, e.target.value)}
                      />
                    )}
                    <button
                      className="red"
                      onClick={() => editText(ed.paragraph, "")}
                    >
                      مسح نص الفقرة
                    </button>
                    <Typography
                      value={styleAt(ed.paragraph)}
                      update={(v) => formatLine(v)}
                    />
                    <div className="actions">
                      <button
                        onClick={() => {
                          copy(styleAt(ed.paragraph));
                          pickingWord(false);
                        }}
                      >
                        نسخ التنسيق
                      </button>
                      <button
                        aria-pressed={pickWord}
                        onClick={() => pickingWord(!pickWord)}
                      >
                        {pickWord ? "اختر فقرة المصدر" : "نسخ التنسيق من…"}
                      </button>
                      {clipboard && (
                        <button onClick={() => formatLine(clipboard)}>
                          لصق التنسيق
                        </button>
                      )}
                    </div>
                    <button
                      aria-pressed={!!ed.directions?.[ed.paragraph]}
                      onClick={() =>
                        patch({
                          directions: {
                            ...ed.directions,
                            [ed.paragraph]: !ed.directions?.[ed.paragraph],
                          },
                        })
                      }
                    >
                      يمين إلى يسار
                    </button>
                    {!layout && (
                      <button onClick={() => addLine()}>+ فقرة</button>
                    )}
                  </>
                )}
                {pg && (
                  <>
                    <Typography
                      value={styleOf(ed)}
                      update={(v) => patch({ ...v, manualStyle: true })}
                    />
                    <button
                      aria-pressed={pickLabel}
                      onClick={() => pickingLabel(!pickLabel)}
                    >
                      {pickLabel
                        ? "اضغط نص المصدر أو ألغِ هنا"
                        : "أخذ التنسيق من الصفحة"}
                    </button>
                    {pages.length > 1 && (
                      <button
                        onClick={() =>
                          patch({
                            pages: pages.map((p) =>
                              p.label?.text
                                ? {
                                    ...p,
                                    label: {
                                      ...p.label,
                                      fontSize: ed.fontSize,
                                    },
                                  }
                                : p,
                            ),
                          })
                        }
                      >
                        تطبيق الحجم على النصوص المضافة بكل الصفحات
                      </button>
                    )}
                    <div className="actions">
                      <button onClick={() => copy(styleOf(ed))}>
                        نسخ التنسيق
                      </button>
                      {clipboard && (
                        <button onClick={() => patch(styleOf(clipboard))}>
                          لصق التنسيق
                        </button>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
            <div className="tip">
              {pg ? (
                <>
                  اضغط النص الأصلي لتعديله. تحويل النسخة المحفوظة إلى Word قد
                  يغيّر التخطيط.
                  <select
                    aria-label="طريقة التحويل إلى Word"
                    value={wordMode}
                    onChange={(e) => changeMode(e.target.value)}
                  >
                    <option value="layout">حفظ التخطيط والنص</option>
                    <option value="text">فقرات قابلة للتحرير</option>
                    <option value="ocr">قراءة بصرية للعربية والإنجليزية</option>
                  </select>
                  <button onClick={() => convert(wordMode)}>
                    تحويل إلى Word
                  </button>
                </>
              ) : layout ? (
                "اضغط أي سطر لتعديله. الصور والخلفية ثابتة. راجع السطور الطويلة عند الحفظ."
              ) : (
                "معاينة الفقرات تقريبية. يُثبّت الرمز على صفحة الفقرة المحددة."
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
