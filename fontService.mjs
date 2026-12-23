import fs from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import families from "./public/fonts/online.json" with { type: "json" };
const command = promisify(execFile);
const pending = new Map();
async function download(url) {
  const r = await command(
    "curl",
    [
      "--fail",
      "--silent",
      "--max-time",
      "10",
      "--max-filesize",
      "5000000",
      url,
    ],
    { encoding: "buffer", maxBuffer: 5000000 },
  );
  return r.stdout;
}
async function fetchFont(font, weight) {
  const query = encodeURIComponent(font).replaceAll("%20", "+");
  const css = await download(
    "https://fonts.googleapis.com/css2?family=" +
      query +
      (font === "Molle" ? ":ital,wght@1," : ":wght@") +
      weight +
      "&display=swap",
  );
  const url = css
    .toString()
    .match(/url\((https:\/\/fonts\.gstatic\.com\/s\/[\w/-]+\.ttf)\)/)?.[1];
  if (!url) throw Error("font unavailable");
  const buf = await download(url);
  if (buf.readUInt32BE() !== 0x10000) throw Error("invalid font");
  return buf;
}
export async function fontData(font, bold = false) {
  if (!Object.hasOwn(families, font)) throw Error("unknown font");
  const weight = families[font][bold ? 1 : 0];
  const key = Buffer.from(font).toString("hex") + "-" + weight;
  const path = ".font-cache/" + key + ".ttf";
  try {
    return await fs.readFile(path);
  } catch {}
  if (!pending.has(key)) {
    if (pending.size >= 8) throw Error("font busy");
    pending.set(
      key,
      fetchFont(font, weight)
        .then(async (buf) => {
          await fs.mkdir(".font-cache", { recursive: true });
          const tmp = path + randomUUID();
          await fs.writeFile(tmp, buf);
          await fs.rename(tmp, path);
          return buf;
        })
        .finally(() => pending.delete(key)),
    );
  }
  return pending.get(key);
}
export async function prepareFonts(dir, p) {
  if (p.op !== "edit") return;
  const needed = new Map();
  for (const page of p.options.pages) {
    for (const v of [...(page.edits || []), page.label || p.options]) {
      if (v?.text && Object.hasOwn(families, v.font))
        needed.set(v.font + "-" + Number(!!v.bold), v);
    }
  }
  if (needed.size > 16) throw Error("font count");
  const manifest = {};
  const entries = Array.from(needed);
  for (let i = 0; i < entries.length; i += 4)
    await Promise.all(
      entries.slice(i, i + 4).map(async ([key, v], j) => {
        const filename = "online" + (i + j) + ".ttf";
        const buf = await fontData(v.font, !!v.bold);
        await fs.writeFile(dir + "/" + filename, buf);
        manifest[key] = filename;
      }),
    );
  await fs.writeFile(dir + "/fonts.json", JSON.stringify(manifest));
}
