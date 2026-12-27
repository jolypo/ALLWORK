import { report } from "./diagnostics.mjs";
import QR from "qrcode";
import { assetKey, now } from "./state.mjs";
export const store = () => process.__qrDocuments;
export const streamAsset = (id) => store().io.streamKey(assetKey(id));
export const read = (id) => store().io.readKey(assetKey(id));
export async function stage(d, owner, b, id = crypto.randomUUID()) {
  if (!Number.isSafeInteger(b.length) || b.length <= 0) throw Error("size");
  store().prepare(d, id, b);
  d.assets.push({
    id,
    owner,
    bytes: b.length,
    state: "ready",
    created: now(),
    node: null,
  });
  return id;
}
export function discard(d, ids) {
  for (const a of d.assets)
    if (ids.includes(a.node || a.id) && a.state === "ready") {
      a.state = "trash";
      for (const j of d.jobs)
        if (j.result === a.id)
          Object.assign(j, { result: null, status: "حُذفت النتيجة" });
    }
}
export async function clean() {
  if (!store().current.assets.some((a) => a.state === "trash")) return;
  await store().transaction(async (d) => {
    for (const a of d.assets.filter((a) => a.state === "trash").slice(0, 5)) {
      try {
        await store().io.removeKey(assetKey(a.id));
        a.state = "deleted";
      } catch (e) {
        report("TRASH", e);
        a.state = "failed";
      }
    }
  });
}
export const qr = (token) =>
  QR.toBuffer(process.env.APP_URL + "/api?q=" + token, {
    width: 1200,
    margin: 4,
    errorCorrectionLevel: "H",
  });
let cache;
export async function usage(force = false) {
  if (!force && cache && Date.now() - cache.time < 300000) return cache;
  try {
    return (cache = await store().io.usage());
  } catch (e) {
    report("USAGE", e);
    return null;
  }
}
