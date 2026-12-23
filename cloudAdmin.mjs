import { store, usage, discard } from "./core.mjs";
import { log } from "./state.mjs";
import { createHash } from "node:crypto";
function inventory(d) {
  const rows = new Map();
  for (const a of d.assets.filter((a) => a.state === "ready")) {
    const id = a.node || a.id,
      n = d.nodes.find((n) => n.id === id);
    if (n?.gone) continue;
    const row = rows.get(id) || {
      id,
      owner: a.owner,
      login: d.users.find((u) => u.id === a.owner).login,
      name:
        n?.name ||
        d.jobs.find((j) => j.result === id)?.params.name ||
        "نتيجة معالجة",
      kind: n?.kind || "result",
      target: n?.target,
      created: a.created,
      bytes: 0,
      versions: 0,
      stamp: n?.updated || "",
    };
    row.bytes += a.bytes;
    row.versions++;
    row.stamp = createHash("sha256")
      .update(row.stamp + a.id)
      .digest("hex");
    if (a.created > row.created) row.created = a.created;
    rows.set(id, row);
  }
  return [...rows.values()].sort((a, b) => a.created.localeCompare(b.created));
}
export async function cloudInventory(d, force) {
  const failed = d.assets.filter((a) => a.state === "failed").length;
  return {
    items: inventory(d),
    queue: {
      pending: failed + d.assets.filter((a) => a.state === "trash").length,
      failed,
    },
    usage: await usage(force),
    local: !!store().io.mock,
    missing: [],
  };
}
export function active(d, ids) {
  return d.jobs.some(
    (j) =>
      ["في الانتظار", "قيد المعالجة"].includes(j.status) &&
      d.assets.some(
        (a) =>
          ids.includes(a.node || a.id) &&
          JSON.stringify(j.params).includes(a.id),
      ),
  );
}
export function purge(d, actor, b, deny) {
  if (b.confirm !== "حذف" || !Array.isArray(b.items) || !b.items.length)
    deny("راجع القائمة وأكد الحذف");
  const rows = inventory(d),
    selection = new Map(b.items.map((r) => [r.id, r.stamp]));
  const picked = rows.filter((r) => selection.get(r.id) === r.stamp);
  if (picked.length !== b.items.length)
    deny("تغيرت القائمة. حدّثها وأعد الاختيار");
  if (
    rows.some(
      (r) => r.target && selection.has(r.target) && !selection.has(r.id),
    )
  )
    deny("حدد الرموز المرتبطة أيضًا قبل حذف ملفاتها");
  const ids = picked.map((x) => x.id);
  if (active(d, ids)) deny("بعض الملفات قيد المعالجة، انتظر اكتمال المهام");
  for (const n of d.nodes)
    if (ids.includes(n.id) && !n.system_folder)
      Object.assign(n, { gone: true, shared: false });
  for (const r of picked)
    log(d, actor, r.owner, "تفريغ التخزين", r.name + " • " + r.id);
  discard(d, ids);
  return { count: picked.length };
}
