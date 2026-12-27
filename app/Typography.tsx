import catalog from "../public/fonts/catalog.json";
import online from "../public/fonts/online.json";
import { useState, useEffect } from "react";
const fonts: Record<string, number[]> = online;
const local = [
  "Arial",
  "Calibri",
  "Times New Roman",
  "Courier New",
  ...catalog.map((f) => f.name),
];
const names = Object.keys(fonts);
const loading = new Map<string, Promise<void>>();
export function ensureFont(v: Style) {
  if (!Object.hasOwn(fonts, v.font)) return Promise.resolve();
  const weight = v.bold ? "700" : "400",
    key = v.font + weight;
  if (!loading.has(key)) {
    const face = new FontFace(
      v.font,
      "url(/api?font=" +
        encodeURIComponent(v.font) +
        "&bold=" +
        (v.bold ? 1 : 0) +
        ")",
      { weight },
    );
    loading.set(
      key,
      face
        .load()
        .then((f) => {
          document.fonts.add(f);
        })
        .catch((e) => {
          loading.delete(key);
          throw e;
        }),
    );
  }
  return loading.get(key)!;
}

import { Bold, Italic } from "lucide-react";
type Style = Record<string, any>;
export function styleOf(v: Style = {}) {
  return {
    embedded: v.embedded,
    underline: v.underline,
    strike: v.strike,
    opacity: v.opacity ?? 1,
    spacing: v.spacing ?? 0,
    scale: v.scale ?? 100,
    baselineShift: v.baselineShift ?? 0,
    direction: v.direction,
    turn: v.turn,
    sourceFont: v.sourceFont || "",
    font: v.font || "Arial",
    color: v.color || "#13233a",
    fontSize: v.fontSize || 14,
    bold: !!v.bold,
    italic: !!v.italic,
  };
}
export function displayStyle(v: Style, width: number) {
  return {
    fontFamily: (v.font || "Arial") + ', "IBM Plex Sans Arabic",sans-serif',
    fontSize: (v.fontSize / width) * 100 + "cqw",
    fontStyle: v.italic ? "italic" : "normal",
    fontWeight: v.bold ? 700 : 400,
    color: v.color,
    textDecoration:
      [v.underline ? "underline" : "", v.strike ? "line-through" : ""]
        .join(" ")
        .trim() || "none",
    opacity: v.opacity ?? 1,
    letterSpacing: (v.spacing || 0) + "pt",
  };
}
export default function Typography({
  value,
  update,
}: {
  value: Style;
  update: (v: Style) => void;
}) {
  const [draft, write] = useState<string | null>(null);
  const [query, search] = useState(""),
    [status, notify] = useState("");

  const matches = query
    ? names.filter((f) => f.toLowerCase().includes(query.trim().toLowerCase()))
    : names.filter((f) => fonts[f][2]);
  const options = Array.from(new Set([...local, value.font, ...matches]));
  useEffect(() => {
    let live = true;
    if (Object.hasOwn(fonts, value.font)) {
      notify("جارٍ تحميل الخط…");
      ensureFont(value)
        .then(() => live && notify("تم تحميل الخط من Google Fonts"))
        .catch(
          () =>
            live && notify("تعذّر تحميل الخط. اختر خطًا محليًا أو أعد المحاولة."),
        );
    } else notify("");
    return () => {
      live = false;
    };
  }, [value.font, value.bold]);
  return (
    <div className="typebar">
      {value.sourceFont && (
        <small>
          خط المصدر <bdi>{value.sourceFont}</bdi>
          {value.embedded ? " · مضمّن في الأصل" : ""}
          {!value.sourceFont
            .toLowerCase()
            .replace(/[^a-z0-9]/g, "")
            .startsWith(value.font.toLowerCase().replace(/[^a-z0-9]/g, "")) &&
            " · الخط البديل أدناه"}
        </small>
      )}
      <select
        aria-label="نوع الخط"
        value={value.font}
        onChange={(e) => update({ font: e.target.value, sourceFont: "" })}
      >
        {options.map((f) => (
          <option value={f} style={{ fontFamily: f }} key={f}>
            {f === value.font && value.sourceFont && value.sourceFont !== f
              ? value.sourceFont + " · " + f
              : f}
          </option>
        ))}
      </select>
      <details className="findFont">
        <summary>بحث في Google Fonts ({names.length + catalog.length})</summary>
        <input
          type="search"
          placeholder="اكتب اسم الخط"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        {query && (
          <div>
            {[...local, ...names]
              .filter((f) =>
                f.toLowerCase().includes(query.trim().toLowerCase()),
              )
              .slice(0, 30)
              .map((f) => (
                <button
                  key={f}
                  onClick={() => {
                    update({ font: f, sourceFont: "" });
                    search("");
                  }}
                >
                  {f}
                </button>
              ))}
          </div>
        )}
      </details>
      {status && <small aria-live="polite">{status}</small>}
      <div className="sizeRow">
        <label>حجم الخط</label>
        <select
          aria-label="حجم الخط"
          value={value.fontSize}
          onChange={(e) => {
            if (e.target.value === "custom") {
              write(String(value.fontSize));
              return;
            }
            write(null);
            update({ fontSize: Number(e.target.value) });
          }}
        >
          {Array.from(
            new Set([
              6,
              8,
              9,
              10,
              11,
              12,
              13,
              14,
              16,
              18,
              20,
              22,
              24,
              26,
              28,
              32,
              36,
              40,
              44,
              48,
              54,
              60,
              64,
              72,
              80,
              96,
              120,
              144,
              value.fontSize,
            ]),
          )
            .sort((a, b) => a - b)
            .map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          <option value="custom">مخصص…</option>
        </select>
      </div>
      {draft !== null && (
        <input
          autoFocus
          aria-label="حجم مخصص"
          type="number"
          min={4}
          max={144}
          step="any"
          value={draft}
          onChange={(e) => {
            write(e.target.value);
            if (+e.target.value >= 4 && +e.target.value <= 144)
              update({ fontSize: +e.target.value });
          }}
          onBlur={() => write(null)}
        />
      )}
      <div className="actions">
        <input
          aria-label="لون النص المحدد"
          type="color"
          value={value.color}
          onChange={(e) => update({ color: e.target.value })}
        />
        <button
          aria-label="عريض"
          aria-pressed={value.bold}
          onClick={() => update({ bold: !value.bold })}
        >
          <Bold />
        </button>
        <button
          aria-label="مائل"
          aria-pressed={value.italic}
          onClick={() => update({ italic: !value.italic })}
        >
          <Italic />
        </button>
      </div>
    </div>
  );
}
