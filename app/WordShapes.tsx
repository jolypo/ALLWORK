"use client";
import { useState, useRef, type RefObject } from "react";
import { Shapes, SquareDashed, Trash2, ArrowUp, ArrowDown } from "lucide-react";
type Row = Record<string, any>;
const kinds: Row = {
  text: "مربع نص",
  rect: "مستطيل",
  roundRect: "مستطيل مستدير",
  ellipse: "بيضاوي",
  diamond: "معيّن",
  triangle: "مثلث",
  rightArrow: "سهم",
};
const positions: Row = { right: "يمين", center: "وسط", left: "يسار" };
function draw(el: HTMLElement, s: Row) {
  el.contentEditable = "false";
  el.dataset.figure = JSON.stringify(s);
  el.setAttribute("role", "button");
  el.tabIndex = 0;
  el.setAttribute("aria-label", "تنسيق " + kinds[s.kind]);
  el.style.textAlign = s.position;
  const box = document.createElement("span");
  box.className = "wordFigure";
  box.style.width = s.width + "pt";
  box.style.aspectRatio = s.width + " / " + s.height;
  const ns = "http://www.w3.org/2000/svg",
    svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 " + s.width + " " + s.height);
  svg.setAttribute("preserveAspectRatio", "none");
  const W = s.width,
    H = s.height;
  const paths: Row = {
    diamond: [
      [0, H / 2],
      [W / 2, 0],
      [W, H / 2],
      [W / 2, H],
    ],
    triangle: [
      [0, H],
      [W / 2, 0],
      [W, H],
    ],
    rightArrow: [
      [0, H / 4],
      [W * 0.65, H / 4],
      [W * 0.65, 0],
      [W, H / 2],
      [W * 0.65, H],
      [W * 0.65, H * 0.75],
      [0, H * 0.75],
    ],
  };
  const poly = paths[s.kind];
  const shape = document.createElementNS(
    ns,
    poly ? "polygon" : s.kind === "ellipse" ? "ellipse" : "rect",
  );
  const attrs: Row = poly
    ? { points: poly.join(" ") }
    : s.kind === "ellipse"
      ? { cx: W / 2, cy: H / 2, rx: W / 2, ry: H / 2 }
      : {
          width: W,
          height: H,
          rx: s.kind === "roundRect" ? Math.min(W, H) / 6 : 0,
        };
  for (const [k, v] of Object.entries({
    ...attrs,
    fill: s.fill,
    stroke: s.stroke,
    "stroke-width": s.thickness,
  }))
    shape.setAttribute(k, String(v));
  svg.append(shape);
  const label = document.createElement("span");
  label.textContent = s.text;
  label.dir = "auto";
  Object.assign(label.style, {
    fontFamily: s.font + ', "IBM Plex Sans Arabic"',
    fontSize: s.fontSize + "pt",
    fontWeight: s.bold ? "bold" : "normal",
    fontStyle: s.italic ? "italic" : "normal",
    color: s.color,
    textAlign: s.align,
  });
  box.append(svg, label);
  el.replaceChildren(box);
}
export function shapeNode(s: Row) {
  const el = document.createElement("div");
  draw(el, s);
  return el;
}
export function useWordShapes(
  area: RefObject<HTMLElement | null>,
  changed: () => void,
  fonts: string[],
  ready: boolean,
  history: () => void,
) {
  const [spec, set] = useState<Row | null>(null),
    active = useRef<HTMLElement | null>(null);
  function choose(el: HTMLElement | null) {
    active.current = el;
    set(el?.dataset.figure ? JSON.parse(el.dataset.figure) : null);
  }
  function add(kind: string) {
    const root = area.current;
    if (!root) return;
    const node = shapeNode({
      kind,
      text: kind === "text" ? "اكتب هنا" : "",
      width: kind === "text" ? 210 : 130,
      height: kind === "text" ? 60 : 85,
      fill: kind === "text" ? "#ffffff" : "#ccfbf1",
      stroke: "#0f766e",
      thickness: 1.5,
      font: "Arial",
      fontSize: 15,
      bold: false,
      italic: false,
      color: "#13233a",
      position: "center",
      align: "center",
    });
    const sel = window.getSelection();
    let prev: Node | null = active.current || sel?.anchorNode || null;
    while (prev && prev.parentNode !== root) prev = prev.parentNode;
    root.insertBefore(node, prev?.nextSibling || null);
    if (!node.nextSibling) {
      const p = document.createElement("p");
      p.append(document.createElement("br"));
      root.append(p);
    }
    choose(node);
    node.scrollIntoView({ block: "nearest" });
    history();
    changed();
  }
  function patch(diff: Row) {
    if (!active.current?.isConnected || !spec) return choose(null);
    const s = { ...spec, ...diff };
    draw(active.current, s);
    set(s);
    changed();
  }
  function move(up: boolean) {
    const node = active.current,
      other = up ? node?.previousElementSibling : node?.nextElementSibling;
    if (!other || !node) return;
    if (up) other.before(node);
    else other.after(node);
    node.scrollIntoView({ block: "nearest" });
    history();
    changed();
  }
  function options(key: string, label: string, opts: Row) {
    return (
      <label>
        {label}
        <select
          value={spec?.[key]}
          onChange={(e) => patch({ [key]: e.target.value })}
        >
          {Object.keys(opts).map((k) => (
            <option value={k} key={k}>
              {opts[k]}
            </option>
          ))}
        </select>
      </label>
    );
  }
  function number(key: string, label: string, min: number, max: number) {
    return (
      <label>
        {label}
        <input
          type="number"
          min={min}
          max={max}
          step={key === "thickness" ? 0.5 : 1}
          value={spec?.[key] ?? ""}
          onChange={(e) => {
            const v = +e.target.value;
            if (v >= min && v <= max) patch({ [key]: v });
            else set({ ...spec, [key]: e.target.value });
          }}
          onBlur={() => {
            const v = +spec?.[key];
            patch({ [key]: Math.min(max, Math.max(min, v)) });
          }}
        />
      </label>
    );
  }
  const buttons = (
    <>
      <button disabled={!ready} onClick={() => add("text")}>
        <SquareDashed />
        مربع نص
      </button>
      <button disabled={!ready} onClick={() => add("rect")}>
        <Shapes />
        إدراج شكل
      </button>
    </>
  );
  const panel = spec && (
    <div className="shapeTools">
      <input
        aria-label="نص الشكل"
        placeholder="اكتب نص الشكل"
        maxLength={2000}
        value={spec.text}
        onChange={(e) => patch({ text: e.target.value })}
      />
      {options("kind", "الشكل", kinds)}
      {options("font", "الخط", Object.fromEntries(fonts.map((f) => [f, f])))}
      {number("fontSize", "الخط", 6, 96)}
      {(["bold", "italic"] as const).map((k) => (
        <button
          key={k}
          aria-pressed={spec[k]}
          onClick={() => patch({ [k]: !spec[k] })}
        >
          {k === "bold" ? "عريض" : "مائل"}
        </button>
      ))}
      {options("align", "النص", positions)}
      {(["color", "fill", "stroke"] as const).map((k, i) => (
        <label key={k}>
          {["لون النص", "التعبئة", "الإطار"][i]}
          <input
            type="color"
            value={spec[k]}
            onChange={(e) => patch({ [k]: e.target.value })}
          />
        </label>
      ))}
      {number("thickness", "السُمك", 0, 12)}
      {number("width", "العرض", 42, 500)}
      {number("height", "الارتفاع", 24, 600)}
      {options("position", "الموضع", positions)}
      <button aria-label="تحريك الشكل لأعلى" onClick={() => move(true)}>
        <ArrowUp />
      </button>
      <button aria-label="تحريك الشكل لأسفل" onClick={() => move(false)}>
        <ArrowDown />
      </button>
      <button
        className="red"
        aria-label="حذف الشكل"
        onClick={() => {
          active.current?.remove();
          choose(null);
          history();
          changed();
        }}
      >
        <Trash2 />
      </button>
      <button
        className="primary"
        onClick={() => {
          history();
          choose(null);
        }}
      >
        تم
      </button>
    </div>
  );
  return {
    buttons,
    panel,
    select: (target: HTMLElement) => {
      if (area.current?.contains(target))
        choose(target.closest<HTMLElement>("[data-figure]"));
    },
  };
}
