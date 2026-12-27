"use client";
import { useEffect, useRef, useState } from "react";
import { displayStyle } from "./Typography";
type Row = Record<string, any>;
export async function load() {
  const $ = (await import("jquery")).default;
  Object.assign(window, { jQuery: $ });
  await import("summernote/dist/summernote-lite.js");
  await import("summernote/dist/lang/summernote-ar-AR.js");
  return $;
}
export function docxRuns(root: HTMLElement, original: Row[]) {
  const output: Row[] = [];
  const append = (text: string, node: HTMLElement) => {
    if (!text) return;
    const css = getComputedStyle(node);
    const src =
      original[Number(node.closest<HTMLElement>("[data-run]")?.dataset.run)] ||
      original[0] ||
      {};
    const rgb = css.color.match(/\d+/g)?.slice(0, 3);
    const color =
      rgb?.length === 3
        ? "#" + rgb.map((n) => Number(n).toString(16).padStart(2, "0")).join("")
        : "#13233a";
    let decoration = "";
    for (
      let el: HTMLElement | null = node;
      el && el !== root;
      el = el.parentElement
    )
      decoration += getComputedStyle(el).textDecorationLine + " ";
    output.push({
      ...(src.image ? {} : src),
      text,
      edited: true,
      color,
      font: css.fontFamily.split(",")[0].replace(/["']/g, "").trim(),
      fontSize: Math.round(parseFloat(css.fontSize) * 1.5) / 2,
      bold: Number(css.fontWeight) >= 600,
      italic: css.fontStyle === "italic",
      underline: decoration.includes("underline"),
      strike: decoration.includes("line-through"),
    });
  };
  function visit(element: HTMLElement) {
    for (const child of Array.from(element.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE)
        append((child.textContent || "").replace(/\u200b/g, ""), element);
      else if (child instanceof HTMLElement) {
        if (child instanceof HTMLImageElement && child.dataset.image) {
          output.push({
            image: child.dataset.image,
            index: Number(child.dataset.index || 0),
            id: child.dataset.id,
            width: parseFloat(child.style.width) * 0.75 || 100,
          });
          continue;
        }
        if (child.tagName === "BR") {
          if (child.nextSibling || child.previousSibling) append("\n", element);
          continue;
        }
        if (["P", "DIV"].includes(child.tagName) && child.previousSibling)
          append("\n", child);
        visit(child);
      }
    }
  }
  visit(root);
  return output;
}
export default function RichParagraph({
  runs,
  paragraph,
  rtl,
  alignment,
  close,
  apply,
}: {
  runs: Row[];
  paragraph: number;
  rtl: boolean;
  alignment: string;
  close: () => void;
  apply: (runs: Row[], rtl: boolean, align: string) => void;
}) {
  const modal = useRef<HTMLDialogElement>(null),
    host = useRef<HTMLDivElement>(null),
    content = useRef<HTMLElement | null>(null);
  const [direction, dir] = useState(rtl),
    [align, setAlign] = useState(alignment || ""),
    [ready, set] = useState(false),
    [error, fail] = useState("");
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    let active = true,
      editor: any;
    const plain = (e: ClipboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      document.execCommand(
        "insertText",
        false,
        e.clipboardData?.getData("text/plain") || "",
      );
    };
    dialog.addEventListener("paste", plain, true);
    load()
      .then(($) => {
        if (!active) return;
        const source = document.createElement("div");
        for (const [index, run] of runs.entries()) {
          const span = document.createElement("span");
          span.dataset.run = String(index);
          span.textContent = run.text;
          Object.assign(span.style, displayStyle(run, 600), {
            fontSize: (run.fontSize || 12) + "pt",
            fontWeight: run.bold ? "bold" : "normal",
          });
          source.append(span);
        }
        editor = $(host.current!);
        editor.summernote({
          lang: "ar-AR",
          height: 245,
          disableDragAndDrop: true,
          disableResizeEditor: true,
          disableGrammar: true,
          shortcuts: false,
          dialogsInBody: false,
          toolbar: [
            ["history", ["undo", "redo"]],
            [
              "style",
              ["bold", "italic", "underline", "strikethrough", "clear"],
            ],
            ["font", ["fontname", "fontsize", "forecolor"]],
          ],
          fontNames: [
            "Arial",
            "Calibri",
            "Times New Roman",
            "Cairo",
            "Tajawal",
            "Amiri",
            "IBM Plex Sans Arabic",
          ],
          fontNamesIgnoreCheck: [
            "Arial",
            "Calibri",
            "Times New Roman",
            "Cairo",
            "Tajawal",
            "Amiri",
            "IBM Plex Sans Arabic",
          ],
          fontSizes: [
            "8",
            "10",
            "11",
            "12",
            "14",
            "16",
            "18",
            "20",
            "24",
            "28",
            "32",
            "36",
            "48",
            "64",
            "72",
          ],
          fontSizeUnits: ["pt"],
          popover: { image: [], link: [], air: [] },
        });
        editor.summernote("code", source.innerHTML || "<p><br></p>");
        const area = dialog.querySelector<HTMLElement>(".note-editable")!;
        content.current = area;
        area.setAttribute("aria-label", "نص الفقرة");
        area.setAttribute("role", "textbox");
        area.setAttribute("translate", "no");
        set(true);
      })
      .catch(() =>
        fail("تعذر تحميل أدوات التنسيق. أغلق النافذة وأعد المحاولة."),
      );
    return () => {
      active = false;
      dialog.removeEventListener("paste", plain, true);
      editor?.summernote("destroy");
      dialog.close();
    };
  }, []);
  useEffect(() => {
    if (content.current) {
      content.current.dir = direction ? "rtl" : "ltr";
      content.current.style.textAlign = align || "start";
    }
  }, [direction, align, ready]);
  return (
    <dialog
      className="richPanel"
      dir="rtl"
      ref={modal}
      aria-label="تنسيق الفقرة"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="between">
        <h2>تنسيق الفقرة {paragraph + 1}</h2>
        <button onClick={close}>إغلاق</button>
      </div>
      <div className="bar">
        <button aria-pressed={direction} onClick={() => dir(true)}>
          يمين إلى يسار
        </button>
        <button aria-pressed={!direction} onClick={() => dir(false)}>
          يسار إلى يمين
        </button>
        <select
          aria-label="محاذاة الفقرة"
          value={align}
          onChange={(e) => setAlign(e.target.value)}
        >
          <option value="">تلقائية</option>
          <option value="right">يمين</option>
          <option value="center">وسط</option>
          <option value="left">يسار</option>
          <option value="justify">ضبط</option>
        </select>
      </div>
      {!ready && !error && <p role="status">جارٍ تحميل محرر الفقرات…</p>}
      <div ref={host} />
      {error && <p role="alert">{error}</p>}
      <div className="bar">
        <button
          className="primary"
          disabled={!ready}
          onClick={() => {
            const parts = docxRuns(content.current!, runs);
            if (parts.length > 10000)
              return fail("الفقرة طويلة جدًا، قسّمها إلى فقرات أصغر");
            apply(parts, direction, align);
          }}
        >
          تطبيق على المستند
        </button>
        <button onClick={close}>إلغاء</button>
      </div>
    </dialog>
  );
}
