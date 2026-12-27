"use client";
import { FileText } from "lucide-react";
import { useEffect, useSyncExternalStore, useRef } from "react";
const tasks = new Map<symbol, string>();
const listeners = new Set<() => void>();
const send = () => listeners.forEach((f) => f());
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
const snapshot = () => Array.from(tasks.values()).at(-1) || "";
export async function monitor<T>(
  label: string,
  work: (update: (value: string) => void) => Promise<T>,
) {
  if (!label) return work(() => {});
  const id = Symbol();
  tasks.set(id, label);
  send();
  try {
    return await work((value) => {
      if (tasks.has(id)) {
        tasks.set(id, value);
        send();
      }
    });
  } finally {
    tasks.delete(id);
    send();
  }
}
export function transition(label: string) {
  void monitor(
    label,
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}
export function Busy() {
  const label = useSyncExternalStore(subscribe, snapshot, () => "");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || !node.showPopover) return;
    if (label && !node.matches(":popover-open")) node.showPopover();
    if (!label && node.matches(":popover-open")) node.hidePopover();
  }, [label]);
  return (
    <div ref={ref} className="waitLayer" popover="manual" data-active={!!label}>
      <div role="status" aria-live="polite">
        <span aria-hidden="true" className="loadingDoc">
          <FileText />
        </span>
        <strong>وثائق</strong>
        <span>{label}</span>
        {label.includes("٪") && (
          <progress
            max={100}
            value={Number(label.match(/[0-9]+/)?.[0] || 0)}
            aria-label="نسبة الرفع"
          />
        )}
      </div>
    </div>
  );
}
