import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { remote } from "./cloudStorage.mjs";
import { assetKey, validate, openState } from "./state.mjs";
import { pathToFileURL } from "node:url";
export async function migrate(io, env, data, localDir) {
  return openState(io, env, async () => {
    const d = structuredClone(data);
    d.settings = { schema: 10, session: randomUUID() };
    d.audit = d.audit.map((x) => ({ ...x, id: randomUUID() }));
    if (
      d.assets.some((x) => ["trash", "pending", "failed"].includes(x.state)) ||
      d.jobs.some((j) => ["في الانتظار", "قيد المعالجة"].includes(j.status))
    )
      throw Error("Unfinished operations");
    validate(d);
    for (const a of d.assets.filter((a) => a.state === "ready")) {
      const path = assetKey(a.id);
      const bytes = localDir
        ? await readFile(join(localDir, a.id))
        : await io.readKey("docs/" + a.id);
      if (bytes.length !== a.bytes) throw Error("Size mismatch");
      if (!(await io.exists(path))) await io.writeKey(path, bytes);
      if (!(await io.readKey(path)).equals(bytes))
        throw Error("Copy not verified");
    }
    return d;
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const [action, file, arg] = process.argv.slice(2);
    if (action === "import-v9" && file)
      await migrate(
        remote,
        process.env,
        JSON.parse(await readFile(file, "utf8")),
        arg,
      );
    else if (action === "recover" && file && arg === "--confirm")
      await openState(remote, process.env, undefined, file);
    else throw Error();
    console.log("تم التحقق وحفظ الإصدار الجديد");
  } catch {
    console.error(
      "تعذرت الصيانة. راجع المصدر وإعدادات الحساب وسلامة البيانات والملفات قبل إعادة المحاولة.",
    );
    process.exitCode = 1;
  }
}
