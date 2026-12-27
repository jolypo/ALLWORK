import { useLayoutEffect, useRef } from "react";
import { displayStyle, ensureFont } from "./Typography";
type Row = Record<string, any>;
export function sliceRuns(runs: Row[], start: number, end = Infinity) {
  let at = 0;
  return runs.flatMap((r) => {
    const a = at;
    at += r.text.length;
    const text = r.text.slice(Math.max(0, start - a), Math.max(0, end - a));
    return text ? [{ ...r, text }] : [];
  });
}
export function at(runs: Row[], offset: number) {
  for (const run of runs) {
    if (offset < run.text.length) return run;
    offset -= run.text.length;
  }
  return runs.at(-1);
}
export default function WordLine({
  runs,
  line,
  i,
  layout,
  w,
  style,
  onSelect,
  onEdit,
}: {
  runs: Row[];
  line: string;
  i: number;
  layout: boolean;
  w: number;
  style: React.CSSProperties;
  onSelect: (a: number, b: number) => void;
  onEdit: (text: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef("");
  function selection() {
    const el = ref.current!,
      sel = window.getSelection();
    if (
      !sel?.rangeCount ||
      !el.contains(sel.anchorNode) ||
      !el.contains(sel.focusNode)
    )
      return;
    const range = sel.getRangeAt(0),
      pre = range.cloneRange();
    pre.selectNodeContents(el);
    pre.setEnd(range.startContainer, range.startOffset);
    const a = pre.toString().length;
    return [a, a + range.toString().length];
  }
  function read() {
    const pos = selection();
    if (pos) onSelect(pos[0], pos[1]);
  }
  useLayoutEffect(() => {
    const el = ref.current!;
    const id = JSON.stringify([runs, layout, w]);
    if (id === last.current && el.textContent === line) return;
    const pos = document.activeElement === el ? selection() : undefined;
    last.current = id;
    const spans = runs.map((run) => {
      const span = document.createElement("span");
      span.textContent = run.text;
      ensureFont(run).catch(() => {});
      const css = displayStyle(run, w);
      if (!layout) css.fontSize = "max(14px," + css.fontSize + ")";
      Object.assign(span.style, css);
      return span;
    });
    el.replaceChildren(...spans);
    if (pos && spans.length) {
      const locate = (n: number): [Node, number] => {
        for (const s of spans) {
          if (n <= s.textContent!.length) return [s.firstChild!, n];
          n -= s.textContent!.length;
        }
        return [el, spans.length];
      };
      window
        .getSelection()
        ?.setBaseAndExtent(...locate(pos[0]), ...locate(pos[1]));
    }
  });
  const latest = useRef(read);
  useLayoutEffect(() => {
    latest.current = read;
  });
  useLayoutEffect(() => {
    const update = () => {
      if (document.activeElement === ref.current) latest.current();
    };
    document.addEventListener("selectionchange", update);
    return () => document.removeEventListener("selectionchange", update);
  }, []);
  return (
    <div
      ref={ref}
      contentEditable="plaintext-only"
      role="textbox"
      aria-multiline="true"
      className="wordLine"
      aria-label={"فقرة " + (i + 1)}
      dir="auto"
      style={style}
      onFocus={read}
      onPointerUp={read}
      onKeyUp={read}
      onBeforeInput={(e) => {
        if ((e.nativeEvent as InputEvent).inputType === "insertParagraph") {
          e.preventDefault();
          document.execCommand("insertText", false, "\n");
        }
      }}
      onCompositionEnd={(e) => onEdit(e.currentTarget.innerText)}
      onInput={(e) => {
        if (!(e.nativeEvent as InputEvent).isComposing)
          onEdit(
            e.currentTarget.innerText.replace(/\n$/, (end) =>
              e.currentTarget.lastChild?.nodeName === "BR" ? "" : end,
            ),
          );
      }}
    />
  );
}
