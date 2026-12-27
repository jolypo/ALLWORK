// Kept on the single worker host only. Untrusted requests never supply a path.
import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { report } from "./diagnostics.mjs";
const items = (process.__docsTemporary ??= new Map());
export function register(owner, name, bytes, dir) {
  const records = [...items.values()];
  if (
    records
      .filter((v) => v.owner === owner)
      .reduce((s, v) => s + v.bytes, bytes) > 180000000 ||
    records.reduce((s, v) => s + v.bytes, bytes) > 600000000 ||
    items.size >= 250
  )
    return null;
  const temp = "tmp-" + randomUUID();
  const timer = setTimeout(() => void release(temp, owner), 30 * 60000);
  timer.unref();
  items.set(temp, { owner, name, bytes, dir, timer });
  return temp;
}
export function temporary(temp, owner) {
  const rec = items.get(temp);
  if (rec && rec.owner === owner)
    return { temp, name: rec.name, bytes: rec.bytes };
}
export async function copyInput(temp, owner, dest) {
  const rec = items.get(temp);
  if (!rec || rec.owner !== owner) throw Error("expiredInput");
  await fs.copyFile(rec.dir + "/source", dest);
}
export async function release(temp, owner) {
  const rec = items.get(temp);
  if (!rec || rec.owner !== owner) return;
  items.delete(temp);
  clearTimeout(rec.timer);
  await fs
    .rm(rec.dir, { force: true, recursive: true })
    .catch((e) => report("CLEANUP", e));
}
