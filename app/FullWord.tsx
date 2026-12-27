"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import { shapeNode, useWordShapes } from "./WordShapes";
import { load, docxRuns } from "./RichParagraph";
import { displayStyle } from "./Typography";
import catalog from "../public/fonts/catalog.json";
type Row = Record<string, any>;
const names = Array.from(
  new Set([
    "Arial",
    "Calibri",
    "Times New Roman",
    "Courier New",
    ...catalog.map((x) => x.name),
  ]),
);
function imageNode(v: Row, src: string) {
  const img = document.createElement("img");
  img.dataset.image = v.image;
  if (v.id) img.dataset.id = v.id;
  img.dataset.index = String(v.index || 0);
  img.src = src;
  img.alt = v.image === "qr" ? "رمز QR" : "صورة";
  img.style.width = ((v.width || 100) * 4) / 3 + "px";
  img.draggable = false;
  return img;
}
function renderRuns(el: HTMLElement, parts: Row[], ed: Row, para: number) {
  for (const [i, v] of parts.entries()) {
    if (v.image) {
      const src =
        v.image === "original"
          ? ed.inline?.[para]?.[v.preview ?? v.index]
          : "/api?view=1&id=" + encodeURIComponent(v.id);
      if (src) el.append(imageNode(v, src));
      continue;
    }
    const s = document.createElement("span");
    s.textContent = v.text;
    s.dataset.run = String(i);
    if (v.fontSize)
      Object.assign(s.style, displayStyle(v, 600), {
        fontSize: v.fontSize + "pt",
      });
    el.append(s);
  }
  if (!el.childNodes.length) el.append(document.createElement("br"));
}
function inlineRuns(runs: Row[], meta: Row[]) {
  const out: Row[] = [];
  let offset = 0,
    k = 0;
  function pushImage() {
    const v = meta[k];
    out.push({
      image: "original",
      index: v.index,
      preview: k++,
      width: v.width,
    });
  }
  for (const run of runs) {
    let text = run.text;
    while (k < meta.length && meta[k].offset <= offset + text.length) {
      const at = Math.max(0, meta[k].offset - offset);
      if (at) out.push({ ...run, text: text.slice(0, at) });
      text = text.slice(at);
      offset += at;
      pushImage();
    }
    if (text) out.push({ ...run, text });
    offset += text.length;
  }
  while (k < meta.length) pushImage();
  return out;
}
function build(ed: Row) {
  const div = document.createElement("div");
  const blocks: Row[] =
    ed.full ||
    ed.content?.map((v: Row) => {
      if (v.table != null)
        return {
          source: v.table,
          rows: ed.tables[v.table].map((row: string[]) =>
            row.map((text) => ({ text, runs: [{ text }], keep: true })),
          ),
          keep: true,
        };
      if (v.shape) return { source: v.index, shape: v.shape, runs: [] };
      const i = v.index,
        fmt = ed.paperLayout?.paragraphs?.[i] || {};
      const parts = ed.parts?.[i] || ed.runs?.[i] || [];
      const runs =
        parts.map((r: Row) => r.text).join("") === ed.lines[i]
          ? parts
          : [{ ...ed.styles[i], text: ed.lines[i] }];
      return {
        source: i,
        keep: !ed.parts?.[i],
        rtl:
          ed.directions?.[i] ??
          (fmt.rtl || !/^[a-z]/i.test(ed.lines[i].trim())),
        align: ed.alignments?.[i] || fmt.align,
        pageBreak: fmt.pageBreak,
        list: ed.listKinds?.[i],
        runs: inlineRuns(runs, ed.inlineMeta?.[i] || []),
      };
    }) ||
    [];
  for (const b of blocks) {
    let el: HTMLElement;
    if (b.shape) {
      el = shapeNode(b.shape);
      div.append(el);
    } else if (b.rows) {
      const table = document.createElement("table");
      table.className = "table table-bordered";
      for (const row of b.rows) {
        const tr = table.insertRow();
        for (const cell of row) {
          const td = tr.insertCell();
          renderRuns(td, cell.runs, ed, -1);
          if (cell.align) td.style.textAlign = cell.align;
          if (cell.rtl != null) td.dir = cell.rtl ? "rtl" : "ltr";
        }
      }
      el = table;
      div.append(el);
    } else {
      const list = b.list === "ul" || b.list === "ol" ? b.list : "";
      el = document.createElement(list ? "li" : "p");
      if (list) {
        if (div.lastElementChild?.localName !== list)
          div.append(document.createElement(list));
        div.lastElementChild!.append(el);
      } else div.append(el);
      el.dir = b.rtl ? "rtl" : "ltr";
      el.style.textAlign = b.align || "";
      if (b.pageBreak) el.dataset.break = "1";
      renderRuns(el, b.runs, ed, b.source);
    }
    if (b.source != null) el.dataset.source = String(b.source);
  }
  return { blocks, html: div.innerHTML || "<p><br></p>" };
}
export default function FullWord({
  ed,
  snapshot,
  update,
  create,
  codes,
  upload,
  lock,
  notify,
}: {
  ed: Row;
  snapshot: RefObject<null | (() => Row)>;
  update: (v: Row) => void;
  create: () => void;
  codes: Row[];
  upload: (file: File) => Promise<Row>;
  lock: (v: boolean) => void;
  notify: (s: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null),
    wrap = useRef<HTMLDivElement>(null);
  const latest = useRef({ ed, update });
  latest.current = { ed, update };
  const edit = useRef<any>(null),
    area = useRef<HTMLElement | null>(null);
  const [ready, set] = useState(false),
    [qr, select] = useState(""),
    [size, resize] = useState(100);
  const picking = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function flush() {
    clearTimeout(timer.current);
    if (snapshot.current) latest.current.update(snapshot.current());
  }
  function changed() {
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 380);
  }
  function insert(v: Row) {
    const root = area.current;
    if (!root || !v.id) return;
    if (
      v.image === "photo" &&
      root.querySelectorAll('img[data-image="photo"]').length >= 8
    ) {
      notify("احفظ المستند قبل إدراج صور إضافية");
      return;
    }
    if (v.image === "qr")
      root
        .querySelectorAll('img[data-image="qr"]')
        .forEach((el) => el.remove());
    const node = imageNode(v, "/api?view=1&id=" + encodeURIComponent(v.id));
    edit.current.summernote("editor.restoreRange");
    edit.current.summernote("editor.insertNode", node);
    changed();
  }
  const last = useRef(ed.qr);
  useEffect(() => {
    if (
      ready &&
      ed.qr &&
      last.current !== ed.qr &&
      !area.current?.querySelector('img[data-image="qr"]')
    )
      insert({ id: ed.qr, image: "qr", width: size });
    last.current = ed.qr;
  }, [ed.qr, ready]);
  useEffect(() => {
    let alive = true;
    const container = wrap.current!;
    const paste = (e: ClipboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      document.execCommand(
        "insertText",
        false,
        e.clipboardData?.getData("text/plain") || "",
      );
    };
    container.addEventListener("paste", paste, true);
    load()
      .then(($) => {
        if (!alive) return;
        const { blocks, html } = build(ed);
        const editor = (edit.current = $(host.current!));
        let initialized = false;
        editor.summernote({
          lang: "ar-AR",
          disableDragAndDrop: true,
          disableResizeEditor: true,
          shortcuts: false,
          disableGrammar: true,
          toolbar: [
            ["history", ["undo", "redo"]],
            ["font", ["fontname", "fontsize", "forecolor"]],
            [
              "style",
              ["bold", "italic", "underline", "strikethrough", "clear"],
            ],
            ["para", ["ul", "ol", "paragraph"]],
            ["insert", ["table"]],
          ],
          fontNames: names,
          fontNamesIgnoreCheck: names,
          fontSizes: [
            "8",
            "9",
            "10",
            "11",
            "12",
            "14",
            "16",
            "18",
            "20",
            "22",
            "24",
            "26",
            "28",
            "32",
            "36",
            "48",
            "64",
            "72",
          ],
          fontSizeUnits: ["pt"],
          popover: {
            image: [],
            link: [],
            air: [],
            table: [["delete", ["deleteTable"]]],
          },
          callbacks: {
            onChange: () => {
              if (initialized) changed();
            },
          },
        });
        editor.summernote("code", html);
        const root = (area.current =
          container.querySelector<HTMLElement>(".note-editable")!);
        root.dir = "rtl";
        root.setAttribute("role", "textbox");
        root.setAttribute("aria-label", "تحرير مستند Word");
        root.setAttribute("aria-multiline", "true");
        const originals = new Map<string, Row>();
        for (const node of Array.from(
          root.querySelectorAll<HTMLElement>("[data-source]"),
        )) {
          const i = Number(node.dataset.source),
            table = node.tagName === "TABLE";
          const b = blocks.find((v) => v.source === i && !!v.rows === table);
          originals.set((table ? "t" : "p") + i, {
            b,
            html: node.outerHTML,
            inner: node.innerHTML,
            cells: table
              ? Array.from(node.querySelectorAll("tr"), (r) =>
                  Array.from(r.cells, (c) => c.outerHTML),
                )
              : [],
          });
        }
        function read() {
          const full: Row[] = [],
            photos: Row[] = [],
            seen = new Set<string>();
          let qr: string | undefined;
          const readText = (node: HTMLElement, old?: Row) => {
            const css = getComputedStyle(node);
            return {
              rtl: css.direction === "rtl",
              align: css.textAlign,
              runs: docxRuns(node, old?.runs || []),
            };
          };
          function block(el: HTMLElement) {
            if (el.dataset.figure) {
              full.push({
                source:
                  el.dataset.source == null
                    ? undefined
                    : Number(el.dataset.source),
                shape: JSON.parse(el.dataset.figure),
                runs: [],
              });
              return;
            }
            if (["UL", "OL"].includes(el.tagName)) {
              Array.from(el.children).forEach((c) => block(c as HTMLElement));
              return;
            }
            if (el instanceof HTMLImageElement && el.dataset.image) {
              full.push({
                rtl: true,
                runs: [
                  {
                    image: el.dataset.image,
                    id: el.dataset.id,
                    index: Number(el.dataset.index || 0),
                    width: parseFloat(el.style.width) * 0.75,
                  },
                ],
              });
              return;
            }
            const table = el instanceof HTMLTableElement,
              key = (table ? "t" : "p") + el.dataset.source;
            const orig = seen.has(key) ? undefined : originals.get(key);
            seen.add(key);
            const old = orig?.b,
              source = old?.source;
            const list =
              el.tagName === "LI"
                ? el.parentElement?.localName
                : old?.list && old.list !== "off"
                  ? "off"
                  : undefined;
            if (
              orig &&
              orig.html === el.outerHTML &&
              (!old.list || old.list === list)
            ) {
              full.push(old);
              return;
            }
            if (table) {
              const rows = Array.from(el.rows, (r, ri) =>
                Array.from(r.cells, (c, ci) => {
                  const saved = old?.rows?.[ri]?.[ci];
                  return saved && orig?.cells[ri]?.[ci] === c.outerHTML
                    ? saved
                    : { text: c.innerText, ...readText(c, saved) };
                }),
              );
              if (rows.length) full.push({ source, rows });
            } else
              full.push({
                source,
                list,
                pageBreak: !!el.dataset.break,
                keepText: !!old?.keep && orig?.inner === el.innerHTML,
                ...readText(el, old),
              });
          }
          for (const node of Array.from(root.childNodes)) {
            if (node instanceof HTMLElement) block(node);
            else if (node.textContent)
              full.push({ rtl: true, runs: [{ text: node.textContent }] });
          }
          for (const b of full)
            for (const part of b.rows ? b.rows.flat() : [b])
              for (const run of part.runs) {
                if (run.image === "qr") qr = run.id;
                if (run.image === "photo") {
                  run.index = photos.length;
                  photos.push({ id: run.id });
                }
              }
          return { ...latest.current.ed, full, photos, qr, dirty: true };
        }
        snapshot.current = () => {
          clearTimeout(timer.current);
          return read();
        };
        initialized = true;
        set(true);
      })
      .catch(() => notify("تعذّر فتح المحرر. أعد فتح المستند."));
    return () => {
      alive = false;
      clearTimeout(timer.current);
      snapshot.current = null;
      container.removeEventListener("paste", paste, true);
      edit.current?.summernote("destroy");
      edit.current = null;
    };
  }, []);
  const shapes = useWordShapes(area, changed, names, ready, () =>
    edit.current?.summernote("editor.afterCommand"),
  );
  function direction(dir: string) {
    const root = area.current!,
      sel = window.getSelection();
    if (!sel?.rangeCount) return;
    const range = sel.getRangeAt(0);
    for (const el of Array.from(
      root.querySelectorAll<HTMLElement>("p,li,td,div"),
    )) {
      if (range.intersectsNode(el)) {
        el.dir = dir;
        el.style.textAlign = dir === "rtl" ? "right" : "left";
      }
    }
    changed();
  }
  return (
    <section
      className="fullWord richPanel"
      ref={wrap}
      onClick={(e) => shapes.select(e.target as HTMLElement)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.target as HTMLElement).dataset.figure) {
          e.preventDefault();
          shapes.select(e.target as HTMLElement);
        }
      }}
    >
      {!ready && <p role="status">جارٍ فتح المستند…</p>}
      <div
        className="wordCommands"
        onMouseDown={(e) => {
          if ((e.target as Element).closest("button")) e.preventDefault();
        }}
      >
        <button onClick={() => direction("rtl")}>يمين إلى يسار</button>
        <button onClick={() => direction("ltr")}>يسار إلى يمين</button>
        <button
          onClick={() => {
            edit.current.summernote("editor.saveRange");
            picking.current?.click();
          }}
        >
          إدراج صورة
        </button>
        {shapes.buttons}
        <input
          hidden
          type="file"
          ref={picking}
          accept="image/jpeg,image/png,image/webp"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            e.target.value = "";
            lock(true);
            try {
              const n = await upload(file);
              insert({ image: "photo", id: n.id, width: 180 });
            } catch (err: any) {
              notify(err.message);
            } finally {
              lock(false);
            }
          }}
        />
      </div>
      {shapes.panel}
      <div ref={host} />
      <div className="wordCommands qrCommands">
        <select
          aria-label="اختيار رمز"
          value={qr}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">اختر رمز QR</option>
          {codes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <label>
          الحجم{" "}
          <input
            aria-label="حجم الرمز"
            type="number"
            min="30"
            max="360"
            value={size}
            onChange={(e) => resize(+e.target.value)}
          />
        </label>
        <button
          disabled={!ready || !qr}
          onClick={() =>
            insert({
              image: "qr",
              id: qr,
              width: Math.min(360, Math.max(30, size)),
            })
          }
        >
          إدراج QR
        </button>
        <button
          onClick={() => {
            edit.current.summernote("editor.saveRange");
            create();
          }}
        >
          إنشاء رمز
        </button>
      </div>
    </section>
  );
}
