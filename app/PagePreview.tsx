import { useEffect, useRef, useState } from "react";
type Row = Record<string, any>;
type Props = {
  item: Row;
  order: number;
  chosen: boolean;
  select: () => void;
  load: (i: number) => Promise<string>;
  zoom?: number;
};
export default function PagePreview({
  item,
  order,
  chosen,
  select,
  load,
  zoom,
}: Props) {
  const ref = useRef<HTMLButtonElement>(null);
  const [src, setSrc] = useState(item.src || "");
  const [failed, fail] = useState(false);
  const { width, height, rotation = 0 } = item,
    rotated = rotation % 180 !== 0;
  const w = rotated ? height : width,
    h = rotated ? width : height;
  useEffect(() => {
    if (src || !ref.current) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        obs.disconnect();
        load(item.index)
          .then(setSrc)
          .catch(() => fail(true));
      },
      { root: ref.current.parentElement, rootMargin: "200px" },
    );
    obs.observe(ref.current);
    return () => obs.disconnect();
  }, [item.index, src]);
  useEffect(() => {
    const el = ref.current;
    if (!chosen || zoom || !el) return;
    const rail = el.parentElement!;
    const r = rail.getBoundingClientRect(),
      b = el.getBoundingClientRect();
    if (b.top < r.top || b.bottom > r.bottom)
      rail.scrollTop += b.top - r.top - 12;
    if (b.left < r.left || b.right > r.right)
      rail.scrollLeft += b.left - r.left - r.width / 2 + b.width / 2;
  }, [chosen, zoom, order]);
  return (
    <button
      type="button"
      className={zoom ? "nextPaper" : "miniPage"}
      ref={ref}
      aria-label={(zoom ? "تحرير الصفحة " : "الصفحة ") + (order + 1)}
      aria-current={chosen ? "page" : undefined}
      onClick={select}
      style={zoom ? { width: zoom + "%", aspectRatio: w + "/" + h } : undefined}
    >
      <span className="previewBody" style={{ aspectRatio: w + "/" + h }}>
        {src ? (
          <img
            alt=""
            draggable={false}
            style={{
              width: (width / w) * 100 + "%",
              height: (height / h) * 100 + "%",
              transform: "translate(-50%,-50%) rotate(" + rotation + "deg)",
            }}
            src={src}
          />
        ) : (
          <small>{failed ? "فتح" : "…"}</small>
        )}
      </span>
      <b>
        {order + 1}
        {zoom ? " • اضغط للتحرير" : ""}
      </b>
    </button>
  );
}
