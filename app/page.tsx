"use client";
import CompressionSize, {
  targetBytes,
  invalidCompression,
  compressionReport,
} from "./CompressionSize";
import StorageSummary, { bytes } from "./StorageSummary";
import { folderScope, matcher, normalizeSearch } from "./search";
import PdfDesk from "./PdfDesk";
import { monitor, transition } from "./Busy";
import Backups from "./Backups";
import { useState, useEffect, useRef } from "react";
import {
  Search,
  Files,
  LockKeyhole,
  FolderPlus,
  QrCode,
  Settings2,
  Users,
  Folder,
  FileText,
  Moon,
  Menu,
  Upload,
  Layers,
} from "lucide-react";
import CloudPanel from "./CloudPanel";
import { Cloud } from "lucide-react";
import AccountForm from "./AccountForm";
import EditorGuard from "./EditorGuard";
import Editor from "./Editor";
import QrDialog from "./QrDialog";
import { raster, imageOutput } from "./formats";
import { Plus, Images, Combine, Minimize2 } from "lucide-react";
import { unzipSync } from "fflate";
type Row = Record<string, any>;
const tabs = ["ملفاتي", "رموز QR", "أدوات الملفات", "الإدارة", "Cloudinary"],
  icons = [Files, QrCode, Settings2, Users, Cloud];
const ops: Record<string, string> = {
  pdf: "Word إلى PDF",
  word: "PDF إلى Word",
  pictures: "صور إلى PDF",
  merge: "دمج PDF",
  compress: "ضغط PDF",
  image: "تحويل الصور",
  edit: "تحرير PDF",
  wordpdf: "تصدير Word إلى PDF",
  docedit: "تحرير Word",
};
const ext = (n: Row) => n.name.split(".").pop().toLowerCase();
async function api(
  action: string,
  data: Row = {},
  file?: File,
  progress?: (n: number) => void,
) {
  const labels: Record<string, string> = {
    login: "جارٍ تسجيل الدخول…",
    logout: "جارٍ تسجيل الخروج…",
    upload: "جارٍ رفع الملف…",
    qr: "جارٍ إنشاء رمز QR…",
    inspect: "جارٍ فتح المستند…",
    save: "جارٍ حفظ التعديلات…",
    restoreVersion: "جارٍ استعادة الإصدار…",
    download: "جارٍ تجهيز الملف للتحميل…",
    process:
      data.op === "compress"
        ? "جارٍ ضغط الملف…"
        : data.op === "merge"
          ? "جارٍ دمج الملفات…"
          : "جارٍ تحويل المستند…",
  };
  const label =
    ["status", "draft", "list"].includes(action) ||
    data.thumbs ||
    data.page != null
      ? ""
      : labels[action] || "جارٍ تحديث البيانات…";
  return monitor(label, async (update) => {
    const body = JSON.stringify({ ...data, action });
    if (file) {
      if (file.size > 104857600)
        throw Error(
          "يتطلب Cloudinary تقسيم الملفات الأكبر من 100 ميغابايت. يعتمد الموقع طلب رفع واحدًا فقط.",
        );
      return new Promise<any>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/api");
        xhr.setRequestHeader("x-app", "1");
        xhr.setRequestHeader("content-type", "application/octet-stream");
        xhr.setRequestHeader("x-file-meta", encodeURIComponent(body));
        xhr.responseType = "json";
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable && e.total) {
            const percent = Math.floor((100 * e.loaded) / e.total);
            update(
              percent === 100
                ? data.toolInput
                  ? "جارٍ فحص الملف للتحويل…"
                  : "جارٍ فحص الملف وحفظه…"
                : "جارٍ رفع الملف… " + percent + "٪",
            );
            progress?.(percent);
          }
        };
        xhr.onerror = () => reject(Error("تعذر الاتصال"));
        xhr.onload = () =>
          xhr.status === 200
            ? resolve(xhr.response)
            : reject(
                Error(
                  xhr.response?.message ||
                    (xhr.status === 413
                      ? "رفض الخادم حجم الطلب"
                      : "تعذر الرفع (" + xhr.status + ")"),
                ),
              );
        xhr.send(file);
      });
    }
    const r = await fetch("/api", {
      method: "POST",
      headers: { "x-app": "1" },
      body,
    });
    const v = await r.json();
    if (!r.ok) throw Error(v.message);
    return v;
  });
}
function DocumentMark({ format }: { format: string }) {
  if (!["docx", "pdf"].includes(format)) return <FileText size={18} />;
  return (
    <span aria-hidden="true" className={"docMark " + format}>
      {format === "pdf" ? "PDF" : "W"}
    </span>
  );
}
export default function Page() {
  const [library, librarySet] = useState("");
  const [desk, setDesk] = useState<Row | null>(null);
  const [draftInfo, draftStatus] = useState("");
  const [d, set] = useState<Row>({}),
    [view, changeView] = useState("auto"),
    [creating, showCreate] = useState(false),
    [folderName, setFolderName] = useState(""),
    [folderBusy, folderSaving] = useState(false),
    [owner, O] = useState(""),
    [tab, T] = useState(0),
    [parent, P] = useState(""),
    [search, S] = useState(""),
    [message, M] = useState(""),
    [menu, U] = useState(false),
    [selected, A] = useState<Row[]>([]),
    [op, B] = useState("pdf"),
    [opt, C] = useState<Row>({
      wordMode: "layout",
      mode: "normal",
      quality: 75,
      dpi: 150,
      format: "jpg",
      paper: "auto",
      margin: 0,
    }),
    [editor, E] = useState<Row | null>(null),
    [image, I] = useState<Row>({}),
    [converting, progressWord] = useState(""),
    [opening, openJob] = useState(""),
    [dest, D] = useState(""),
    [modal, Q] = useState<Row | null>(null),
    [replace, R] = useState(false);
  const accepts =
    op === "pdf"
      ? ["docx"]
      : op === "image" || op === "pictures"
        ? raster
        : ["pdf"];
  const drag = useRef(0),
    key = useRef(""),
    pending = useRef("");
  const { me, nodes = [], users = [], jobs = [], audit = [], usage } = d,
    other = owner && owner !== me?.id;
  const nodesOf = (kind: string): Row[] =>
    nodes.filter((x: Row) => x.kind === kind);
  const dirs = nodesOf("dir"),
    qrRoot = dirs.find((x) => x.system_folder),
    codes = nodesOf("qr"),
    linked = new Set(codes.map((q) => q.target).filter(Boolean)),
    files = nodesOf("file");
  const url = (x: Row, view = false) =>
    "/api?owner=" + owner + "&id=" + x.id + (view ? "&view=1" : "");
  const current = users.find((x: Row) => x.id === owner) || me;
  const update = (v: Row) => C({ ...opt, ...v });
  async function refresh() {
    try {
      set(await api("list", { owner }));
    } catch (e) {
      if (String(e).includes("سجّل")) set({ me: null });
      else M(String(e));
    }
  }
  useEffect(() => {
    changeView(localStorage.fileView || "auto");
    document.documentElement.dataset.theme =
      localStorage.theme ||
      (matchMedia("(prefers-color-scheme:dark)").matches ? "dark" : "light");
    void monitor("جارٍ تحميل الصفحة…", refresh);
  }, [owner]);
  useEffect(() => {
    if (
      jobs.some((j: Row) => ["في الانتظار", "قيد المعالجة"].includes(j.status))
    ) {
      const t = setTimeout(refresh, 2500);
      return () => clearTimeout(t);
    }
  }, [d]);
  useEffect(() => {
    if (
      !message.startsWith("تم بنجاح") &&
      !message.startsWith("حُفظ") &&
      !message.startsWith("تم الحفظ")
    )
      return;
    const timer = setTimeout(() => M(""), 2400);
    return () => clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    if (!editor || !me || !editor.dirty) return;
    const cache = "draft-" + me.id;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const {
          backgrounds,
          paperLayout,
          inline,
          existing,
          styles,
          runs,
          frames,
          content,
          ...data
        } = editor;
        const delta = {
          ...data,
          positions: existing?.map(({ x, y, moved }: Row) => ({ x, y, moved })),
        };
        sessionStorage.setItem(cache, JSON.stringify(delta));
        if (active) draftStatus("مسودة محلية");
        await api("draft", { id: editor.id, rev: editor.rev, data: delta });
        if (active) draftStatus("حُفظت المسودة تلقائيًا");
      } catch {
        if (active) draftStatus("تعذّر حفظ المسودة تلقائيًا");
      }
    }, 1800);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [editor, me?.id]);
  const pg = editor?.pages?.[editor.page];
  useEffect(() => {
    let active = true;
    if (!pg) I({});
    if (pg)
      api("inspect", {
        id: editor!.id,
        page: pg.index,
        rich: true,
        edits: pg.edits,
      })
        .then(
          (v) =>
            active &&
            I({ ...v, page: pg.index, doc: editor!.id, rendered: pg.edits }),
        )
        .catch(
          () =>
            active &&
            M("تعذّر تحديث المعاينة، راجع الخط والاتصال ثم أعد المحاولة"),
        );
    return () => {
      active = false;
    };
  }, [editor?.id, pg?.index, pg?.edits]);
  async function run(fn: () => Promise<any>, quiet = false) {
    M("يرجى الانتظار…");
    try {
      const v = await fn();
      await refresh();
      M(quiet ? "" : "تم بنجاح");
      return v;
    } catch (e) {
      M((e as Error).message);
    }
  }
  function doIt(a: string, b: Row = {}) {
    return run(() => api(a, { owner, ...b }));
  }
  function go(t: number, o = owner, kind = "") {
    librarySet(kind);
    transition("جارٍ تحميل الصفحة…");
    if (o !== owner) {
      set({});
      O(o);
      D("");
      A([]);
    }
    showCreate(false);
    T(t);
    Q(null);
    P("");
    S("");
    U(false);
    E(null);
    M("");
  }
  function path(x: Row): string {
    const par = dirs.find((i) => i.id === x.parent);
    return (par ? path(par) + " / " : "") + x.name;
  }
  const folders = (value: string, change: (s: string) => void) => (
    <select
      aria-label="المجلد"
      value={value}
      onChange={(e) => change(e.target.value)}
    >
      <option value="">ملفاتي</option>
      {dirs.map((x) => (
        <option key={x.id} value={x.id}>
          {path(x)}
        </option>
      ))}
    </select>
  );
  async function add(x: Row) {
    const meta = ext(x) === "pdf" ? await api("inspect", { id: x.id }) : null;
    return {
      ...x,
      pages: meta?.length,
      hasImages: meta?.[0]?.hasImages,
    };
  }
  async function upload(list: File[], folder = false) {
    if (tab === 2 && list.some((f) => !accepts.includes(ext(f))))
      throw Error("صيغة غير مناسبة للأداة المحددة");
    const entries: [string, File | null][] = [];
    for (const f of list) {
      if (
        folder &&
        f.name.toLowerCase().endsWith(".zip") &&
        !f.webkitRelativePath
      ) {
        if (f.size > 60000000)
          throw Error("يتجاوز الأرشيف ميزانية فك الضغط الآمن");
        let total = 0,
          count = 0;
        const zip = unzipSync(new Uint8Array(await f.arrayBuffer()), {
          filter: (z) => {
            if ((total += z.originalSize) > 60000000 || ++count > 300)
              throw Error("الأرشيف كبير");
            return true;
          },
        });
        for (const [k, v] of Object.entries(zip))
          entries.push([
            k,
            k.endsWith("/")
              ? null
              : new File([new Uint8Array(v)], k.split("/").pop()!),
          ]);
      } else entries.push([f.webkitRelativePath || f.name, f]);
    }
    if (
      entries.some(([k]) =>
        k
          .replace(/\/$/, "")
          .split("/")
          .some((p) => !p || p === ".." || p === "." || /[\\:]/.test(p)),
      )
    )
      throw Error("مسار غير صالح");

    for (const [k, f] of entries) {
      M(
        "رفع " +
          k +
          " • " +
          (entries.findIndex((x) => x[0] === k) + 1) +
          " / " +
          entries.length,
      );
      let id = parent;
      const parts = k.split("/");
      parts.pop();
      for (const part of parts)
        id = (await api("folder", { name: part, parent: id, owner })).id;
      if (f) {
        await api(
          "upload",
          { parent: id, owner, name: f.name, replace },
          f,
          (n) => M(k + " • " + n + "%"),
        );
      }
    }
  }
  const conversionLock = useRef(false);
  const [toolError, toolMessage] = useState("");
  const toolJob = useRef({ key: "", id: "" });
  async function temporarySource(f: File) {
    return api("upload", { toolInput: true, name: f.name }, f);
  }
  async function chooseSource(list: File[]) {
    if (!list.length) return;
    M("");
    toolMessage("");
    try {
      const many = op === "merge" || op === "pictures";
      if (!many && list.length !== 1) throw Error("اختر ملفًا واحدًا");
      if (list.some((f) => !accepts.includes(ext(f)) || !f.size))
        throw Error("اختر ملفًا صالحًا للصيغة المحددة");
      const next = many ? [...selected] : [];
      if (
        next.length + list.length > 30 ||
        next.reduce((sum, x) => sum + x.bytes, 0) +
          list.reduce((sum, x) => sum + x.size, 0) >
          60000000
      )
        throw Error("اختر حتى 30 ملفًا بمجموع 60 ميغابايت");
      for (const f of list) {
        const local = {
          id: crypto.randomUUID(),
          name: f.name,
          bytes: f.size,
          local: f,
        };
        next.push(
          op === "merge"
            ? { ...local, ...(await temporarySource(f)), staged: Date.now() }
            : local,
        );
      }
      if (op === "compress") update({ targetMB: undefined });
      A(next);
    } catch (e) {
      toolMessage((e as Error).message);
    }
  }
  async function convertSelected() {
    if (conversionLock.current || !selected.length) return;
    conversionLock.current = true;
    M("");
    toolMessage("");
    try {
      await monitor("جارٍ تجهيز الملفات…", async (update) => {
        const signature = JSON.stringify([
          op,
          selected.map((v) => v.id),
          opt,
          dest,
        ]);
        if (toolJob.current.key !== signature) {
          const ids = [];
          for (const item of selected) {
            ids.push(
              item.local && (!item.staged || Date.now() - item.staged > 1500000)
                ? (await temporarySource(item.local)).id
                : item.id,
            );
          }
          const id = crypto.randomUUID();
          const request = {
            id,
            ids,
            op: op === "pictures" ? "pdf" : op,
            options:
              op === "compress" && opt.mode === "custom"
                ? {
                    ...opt,
                    targetMB:
                      targetBytes(selected[0].bytes, opt.targetMB) / 1e6,
                  }
                : opt,
            autoSave: true,
            parent: dest,
          };
          toolJob.current = { key: signature, id };
          try {
            await api("process", request);
          } catch (e) {
            try {
              await api("status", { id });
            } catch {
              toolJob.current = { key: "", id: "" };
              throw e;
            }
          }
        }
        const id = toolJob.current.id;
        for (let i = 0; i < 280; i++) {
          const job = await api("status", { id });
          if (job.error || ["ألغيت", "تعذرت"].includes(job.status)) {
            toolJob.current = { key: "", id: "" };
            throw Error(job.error || job.status);
          }
          if (job.result && job.saved) {
            update("اكتمل التحويل، جارٍ فتح ملفاتي…");
            const data = await api("list", { owner });
            const result = data.nodes.find((x: Row) => x.id === job.saved);
            if (!result) throw Error("تم الحفظ. حدّث ملفاتي لعرض النتيجة.");
            set(data);
            A([]);
            toolJob.current = { key: "", id: "" };
            go(0);
            P(result.parent || "");
            S("");
            M(
              op === "compress"
                ? "نتيجة الضغط • " + result.name + " • " + compressionReport(job)
                : "تم الحفظ في ملفاتي • " + result.name,
            );
            window.scrollTo(0, 0);
            return;
          }
          update(
            job.status === "في الانتظار"
              ? "بانتظار بدء المعالجة…"
              : op === "pdf"
                ? "جارٍ تحويل Word إلى PDF…"
                : op === "word"
                  ? "جارٍ تحويل PDF إلى Word…"
                  : op === "compress"
                    ? "جارٍ ضغط الملف وقياس الحجم…"
                    : "جارٍ معالجة الملفات…",
          );
          await new Promise((r) => setTimeout(r, 1400));
        }
        throw Error("المهمة مستمرة. سيظهر الناتج في ملفاتي عند اكتمالها.");
      });
    } catch (e) {
      toolMessage((e as Error).message);
      await refresh();
    } finally {
      conversionLock.current = false;
    }
  }
  function chooser(title: string, folder = false, zip = false) {
    return (
      <label className="btn">
        <Upload size={16} />
        {title}
        <input
          type="file"
          multiple={tab !== 2 || op === "merge" || op === "pictures"}
          {...(folder ? { webkitdirectory: "" } : {})}
          accept={
            zip
              ? ".zip"
              : tab === 2
                ? accepts.map((x) => "." + x).join(",")
                : undefined
          }
          onChange={(e) => {
            const list = Array.from(e.target.files || []);
            e.target.value = "";
            if (tab === 2) void chooseSource(list);
            else run(() => upload(list, folder || zip));
          }}
        />
      </label>
    );
  }
  function createQR(file?: Row) {
    Q({ file, editor: !!editor });
  }
  async function makeCode({ file, id, code, name }: Row) {
    if (file) {
      id = (await api("upload", { name: file.name, qrUpload: true }, file)).id;
    }
    const n = code
      ? await api("bind", { code, id })
      : await api("qr", { id, name });
    await refresh();
    return n;
  }
  async function edit(n: Row, draft?: Row) {
    draftStatus("");
    const data = await api("inspect", { id: n.id, rich: true });
    E({
      ...n,
      page: 0,
      paragraph: 0,
      tx: 36,
      ty: 200,
      fontSize: ext(n) === "pdf" ? 16 : undefined,
      color: "#13233a",
      x: 30,
      y: 30,
      size: 100,
      ...(ext(n) === "pdf"
        ? { pages: data }
        : {
            ...data,
            paragraph: Number(Object.keys(data.frames || {})[0] || 0),
            lines: data.lines.length ? data.lines : [""],
          }),
      ...draft,
      ...(draft?.positions
        ? {
            existing: data.existing?.map((item: Row, i: number) => ({
              ...item,
              ...draft.positions[i],
            })),
          }
        : {}),
      id: n.id,
      rev: n.rev,
      parent: n.parent,
      name: n.name,
    });
  }
  async function openWord(j: Row, folder = dest) {
    const file = j.saved
      ? (files.find((x) => x.id === j.saved) ??
        (await api("list")).nodes.find((x: Row) => x.id === j.saved))
      : await api("save", {
          job: j.id,
          parent: folder,
          name:
            j.params.inputs[0].name.replace(/\.pdf$/i, "").slice(0, 130) +
            ".docx",
        });
    if (!file) throw Error("تعذر العثور على مستند Word");
    await edit(file);
    T(0);
    P(file.parent || "");
    S("");
    window.scrollTo(0, 0);
    await refresh();
  }
  useEffect(() => {
    if (!opening) return;
    const j = jobs.find((x: Row) => x.id === opening);
    if (j?.error) {
      openJob("");
      M(j.error);
    }
    if (j?.result) {
      openJob("");
      if (tab === 2 && !editor) run(() => openWord(j));
    }
  }, [opening, d]);
  const conversion = useRef<HTMLDialogElement>(null);
  const activeWord = useRef("");
  async function convertHere(source: Row, wordMode: string) {
    if (activeWord.current) return;
    const id = crypto.randomUUID();
    activeWord.current = id;
    progressWord("جارٍ إرسال المستند…");
    conversion.current?.showModal();
    M("");
    try {
      try {
        sessionStorage.setItem("draft-" + me.id, JSON.stringify(source));
      } catch {}
      await api("process", {
        op: "word",
        id,
        ids: [source.id],
        options: { rev: source.rev, wordMode },
      });
      for (let i = 0; i < 210; i++) {
        if (activeWord.current !== id) return;
        const job = await api("status", { id });
        if (activeWord.current !== id) return;
        if (job.error) throw Error(job.error);
        if (job.result) {
          progressWord("جارٍ فتح النصوص والصور…");
          await openWord(job, source.parent || "");
          M("حُفظ مستند Word وفُتح للتحرير");
          return;
        }
        progressWord(
          job.status === "في الانتظار"
            ? "في الانتظار…"
            : "جارٍ تحويل الصفحات إلى Word…",
        );
        await new Promise((resolve) => setTimeout(resolve, 1100));
      }
      throw Error("طالت المعالجة. يمكنك متابعة المهمة من النتائج.");
    } catch (error) {
      if (activeWord.current === id) M((error as Error).message);
    } finally {
      if (activeWord.current === id) {
        activeWord.current = "";
        conversion.current?.close();
        progressWord("");
        await refresh();
      }
    }
  }
  async function processJob(
    ed?: Row,
    copyName?: string,
    source?: Row,
    layout = false,
    exportPDF = false,
  ) {
    const copy = !!copyName;
    const title = copyName || ed?.name;
    if (ed && !title) return;
    if (ed)
      try {
        sessionStorage.setItem("draft-" + me.id, JSON.stringify(ed));
      } catch {
        M("مساحة المسودة غير كافية، جارٍ الحفظ مباشرة");
      }

    const { id, rev, pages, lines, ...rest } = ed || {};
    const payload = {
      ids: ed ? [id] : source ? [source.id] : selected.map((x) => x.id),
      op: ed
        ? pages
          ? "edit"
          : exportPDF
            ? "wordpdf"
            : "docedit"
        : source
          ? "word"
          : op,
      options: ed
        ? {
            ...rest,
            tables: rest.full ? undefined : rest.tables,
            listKinds: undefined,
            inlineMeta: undefined,
            paperLayout: undefined,
            backgrounds: undefined,
            styles: undefined,
            runs: undefined,
            inline: undefined,
            simple: undefined,
            frames: undefined,
            content: undefined,
            existing: rest.existing
              ?.filter((x: Row) => x.moved)
              .map(({ par, index, x, y }: Row) => ({ par, index, x, y })),
            rev,
            pages,
            lines: rest.full ? undefined : lines,
          }
        : layout
          ? { ...opt, wordMode: "layout" }
          : opt,
      qr: ed?.qr,
    };
    if (pending.current !== JSON.stringify(payload)) {
      key.current = crypto.randomUUID();
      pending.current = JSON.stringify(payload);
    }
    key.current ||= crypto.randomUUID();
    await api("process", { ...payload, id: key.current });
    const job = key.current;
    if (ed) {
      for (let i = 0; i < 200; i++) {
        const j = await api("status", { id: job });
        if (j.error) {
          key.current = "";
          throw Error(j.error);
        }
        if (j.result) {
          if (exportPDF) {
            setDesk({ job: j.id, name: "معاينة الطباعة · " + ed.name });
            key.current = "";
            await refresh();
            return;
          }
          if (!j.saved)
            await api("save", {
              job,
              version: !copy,
              name: title,
              parent: ed.parent,
            });
          key.current = "";
          sessionStorage.removeItem("draft-" + me.id);
          E(null);
          T(0);
          P(ed.parent || "");
          S("");
          M(copy ? "حُفظت النسخة في ملفاتي" : "حُفظ الإصدار الجديد");
          await refresh();
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1300));
      }
      throw Error(
        "ما زالت المهمة في قائمة النتائج. يمكنك متابعة الحفظ من أدوات الملفات.",
      );
    }
    if (payload.op === "word") openJob(job);
    if (source) {
      E(null);
      B("word");
      A([source]);
    }
    key.current = "";
    T(2);
    await refresh();
    requestAnimationFrame(() =>
      document
        .getElementById("results")
        ?.scrollIntoView({ behavior: "smooth" }),
    );
  }
  function reorder(arr: any[], i: number, j: number) {
    const next = [...arr];
    next.splice(j, 0, ...next.splice(i, 1));
    return next;
  }
  function arrows(arr: any[], i: number, change: (a: any[]) => void) {
    return (
      <>
        <button disabled={!i} onClick={() => change(reorder(arr, i, i - 1))}>
          أعلى
        </button>
        <button
          disabled={i === arr.length - 1}
          onClick={() => change(reorder(arr, i, i + 1))}
        >
          أسفل
        </button>
        <button
          className="red"
          onClick={() => change(arr.filter((_, k) => k !== i))}
        >
          حذف
        </button>
      </>
    );
  }
  const login = me?.temporary ? "تغيير كلمة المرور" : "تسجيل الدخول";
  if (!me || me.temporary)
    return (
      <main className="auth">
        <section>
          <Layers size={36} />
          <h1>وثائق</h1>
          {d.me === undefined ? (
            <p role="status">جارٍ تحميل الحساب…</p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const b = Object.fromEntries(new FormData(e.currentTarget));
                void monitor(
                  me ? "جارٍ تحديث كلمة المرور…" : "جارٍ تسجيل الدخول…",
                  () => doIt(me ? "password" : "login", b),
                );
              }}
            >
              <h2>{login}</h2>
              {!me && (
                <input
                  name="login"
                  autoCapitalize="none"
                  autoCorrect="off"
                  autoComplete="username"
                  spellCheck={false}
                  dir="auto"
                  required
                  placeholder="اسم الدخول"
                />
              )}
              <input
                type="password"
                name="password"
                required
                placeholder={me ? "كلمة جديدة من 12 حرفًا" : "كلمة المرور"}
              />
              <button className="primary">{login}</button>
            </form>
          )}
          <p role="alert">{message}</p>
        </section>
      </main>
    );
  const searching = !!normalizeSearch(search);
  const matches = matcher(search);
  const byId = new Map<string, Row>(nodes.map((x: Row) => [x.id, x]));
  const scope = searching && tab === 0 ? folderScope(dirs, parent) : null;
  const pageTitle =
    library === "docx"
      ? "مستندات Word"
      : library === "pdf"
        ? "ملفات PDF"
        : tabs[tab];
  const folderLabel = byId.get(parent)?.name || "ملفاتي";
  const searchLabel = library
    ? "بحث في " + pageTitle
    : tab === 1
      ? "ابحث باسم الرمز أو الملف المرتبط"
      : parent
        ? "بحث داخل هذا المجلد"
        : "بحث في جميع ملفاتي";
  const shown: Row[] =
    tab === 1
      ? codes.filter(
          (x) =>
            !searching ||
            matches(x.name) ||
            matches(byId.get(x.target)?.name || ""),
        )
      : tab === 0
        ? nodes.filter((x: Row) => {
            if (library)
              return (
                x.kind === "file" &&
                ext(x) === library &&
                (!searching || matches(x.name))
              );
            if (x.kind === "qr" || x.id === parent) return false;
            const attachment = parent === qrRoot?.id && linked.has(x.id);
            if (!searching) return (x.parent || "") === parent || attachment;
            return (
              (scope?.has(x.parent || "") || attachment) && matches(x.name)
            );
          })
        : [];
  shown.sort((a, b) => Number(b.system_folder) - Number(a.system_folder));
  const crumbs: Row[] = [];
  for (
    let item = dirs.find((x) => x.id === parent);
    item && !crumbs.includes(item);
    item = dirs.find((x) => x.id === item?.parent)
  )
    crumbs.unshift(item);
  function enter(id: string) {
    librarySet("");
    transition("جارٍ فتح المجلد…");
    S("");
    P(id);
    showCreate(false);
  }
  const ed = editor;
  return (
    <>
      {desk && (
        <PdfDesk
          key={desk.id || desk.job}
          file={desk}
          previewOnly={!!desk.job}
          api={api}
          refresh={refresh}
          folders={folders}
          bytes={bytes}
          close={() => setDesk(null)}
        />
      )}
      {modal && (
        <QrDialog
          initial={modal}
          files={files}
          path={path}
          create={makeCode}
          close={() => Q(null)}
          finish={(n) => {
            Q(null);
            if (ed)
              E({
                ...ed,
                qr: n.id,
                qrPage: pg?.index,
                qrParagraph:
                  ed.backgrounds?.[ed.wordPage || 0]?.par ?? ed.paragraph,
                qrWordPage: ed.wordPage || 0,
              });
            else go(1);
          }}
        />
      )}
      <aside className={menu ? "open" : ""}>
        <h2>
          <Layers /> وثائق
        </h2>
        <small className="navLabel">إدارة الملفات</small>
        {[0, 1, 5, 6, 2, 3, 4].map((i) => {
          if (i > 4) {
            const kind = i === 5 ? "docx" : "pdf";
            return (
              <button
                key={kind}
                className={tab === 0 && library === kind ? "primary" : ""}
                onClick={() => go(0, "", kind)}
              >
                <DocumentMark format={kind} />
                {i === 5 ? "مستندات Word" : "ملفات PDF"}
              </button>
            );
          }
          const t = tabs[i];
          const Icon = icons[i];
          return i >= 3 && !me.admin ? null : (
            <button
              key={t}
              className={tab === i && !library ? "primary" : ""}
              onClick={() => go(i, i === 3 ? owner : "")}
            >
              <Icon size={20} />
              {t}
            </button>
          );
        })}
        <footer>
          {me.login}
          <p>
            مساحتي • <bdi>{bytes(d.total)}</bdi>
          </p>
          <button
            onClick={() => {
              const root = document.documentElement;
              root.dataset.theme = localStorage.theme =
                root.dataset.theme === "dark" ? "light" : "dark";
            }}
          >
            <Moon size={17} />
            المظهر
          </button>
          <button
            onClick={() =>
              api("logout").then(() => {
                sessionStorage.clear();
                location.reload();
              })
            }
          >
            خروج
          </button>
        </footer>
      </aside>
      <main className={ed ? "editing" : ""}>
        <header>
          <button className="mobile" onClick={() => U(!menu)}>
            <Menu />
          </button>
          <h1>{ed ? "تحرير المستند" : pageTitle}</h1>
          <span className="identity">
            مساحة <bdi>{current.login}</bdi>
          </span>
          {!ed && !other && tab < 2 && (
            <button className="primary newcode" onClick={() => createQR()}>
              <Plus size={18} />
              رمز QR جديد
            </button>
          )}
          {other && <button onClick={() => go(3)}>أعماله</button>}
        </header>
        {message && (
          <div role="status" onClick={() => M("")}>
            {message}
          </div>
        )}
        <dialog
          className="convertBox"
          ref={conversion}
          onCancel={(e) => e.preventDefault()}
          aria-label="تحويل PDF إلى Word"
        >
          <h2>تحويل إلى Word</h2>
          <progress aria-label="تقدّم التحويل" />
          <p aria-live="polite">{converting}</p>
          <small>سيُحفظ المستند بجوار الملف الأصلي ويفتح هنا تلقائيًا.</small>
          <button
            disabled={converting.includes("فتح النصوص")}
            onClick={() => {
              activeWord.current = "";
              conversion.current?.close();
              progressWord("");
              M("يمكنك متابعة التحويل من النتائج");
              refresh();
            }}
          >
            متابعة في الخلفية
          </button>
        </dialog>
        {ed ? (
          <EditorGuard
            key={ed.id + ":" + !!ed.simple}
            word={!!ed.lines}
            simple={!!ed.simple}
            toggle={() => E({ ...ed, simple: true })}
            close={() => E(null)}
          >
            <Editor
              account={me.id}
              draftInfo={draftInfo}
              exportPDF={(latest) =>
                monitor("جارٍ تجهيز صفحات Word…", () =>
                  processJob(latest || ed, undefined, undefined, false, true),
                )
              }
              key={ed.id}
              ed={ed}
              codes={codes}
              thumbnails={(thumbs) => api("inspect", { id: ed.id, thumbs })}
              image={
                !pg || (pg.index === image.page && image.doc === ed.id)
                  ? image
                  : {}
              }
              pictures={files.filter((f) =>
                ["jpg", "jpeg", "png", "webp", "gif", "avif", "bmp"].includes(
                  ext(f),
                ),
              )}
              uploadPhoto={async (file) => {
                const f = await api("upload", { name: file.name }, file);
                await refresh();
                return f;
              }}
              change={E}
              create={() => createQR(ed)}
              save={(copy, latest) =>
                monitor("جارٍ حفظ التعديلات…", () =>
                  processJob(latest || ed, copy),
                )
              }
              convert={(mode) => convertHere(ed, mode)}
            />
          </EditorGuard>
        ) : tab < 2 ? (
          <section className="libraryPanel">
            <div className="bar fileActions">
              <div className="fileSearch">
                <Search size={18} aria-hidden="true" />
                <input
                  type="search"
                  aria-label={searchLabel}
                  placeholder={searchLabel}
                  value={search}
                  onChange={(e) => S(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") S("");
                  }}
                />
                <button
                  type="button"
                  className="primary searchSubmit"
                  onClick={(e) => {
                    e.currentTarget.parentElement
                      ?.querySelector("input")
                      ?.focus();
                    if (searching)
                      document
                        .querySelector(".fileView")
                        ?.scrollIntoView({ block: "nearest" });
                  }}
                >
                  بحث
                </button>
              </div>
              {library ? (
                <>
                  <button
                    className="primary"
                    onClick={() => {
                      go(2);
                      B(library === "docx" ? "pdf" : "word");
                      A([]);
                      D("");
                    }}
                  >
                    {library === "docx" ? "Word إلى PDF" : "PDF إلى Word"}
                  </button>
                  <button onClick={() => go(0)}>كل ملفاتي</button>
                  <small>{shown.length} ملف في جميع المجلدات</small>
                </>
              ) : tab === 0 ? (
                <>
                  {chooser("رفع ملفات")}
                  {chooser("رفع مجلد", true)}
                  {chooser("استيراد ZIP", false, true)}
                  <select
                    onChange={(e) => R(!!+e.target.value)}
                    value={+replace}
                  >
                    <option value="0">الاحتفاظ بالنسختين</option>
                    <option value="1">استبدال</option>
                  </select>
                  <button
                    className="primary"
                    onClick={() => {
                      setFolderName("");
                      showCreate(true);
                    }}
                  >
                    <FolderPlus size={18} /> مجلد جديد
                  </button>
                </>
              ) : (
                <strong>
                  {codes.length} رمز • اختر رمزًا لإدارة المشاركة أو تنزيله
                </strong>
              )}
            </div>
            {tab === 0 && creating && (
              <form
                className="folderForm"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (folderBusy || !folderName.trim()) return;
                  folderSaving(true);
                  try {
                    const n = await doIt("folder", {
                      name: folderName.trim(),
                      parent,
                    });
                    if (n?.id) enter(n.id);
                  } finally {
                    folderSaving(false);
                  }
                }}
              >
                <input
                  autoFocus
                  required
                  maxLength={150}
                  placeholder="اسم المجلد"
                  value={folderName}
                  onChange={(e) => setFolderName(e.target.value)}
                />
                <button
                  className="primary"
                  disabled={folderBusy || !folderName.trim()}
                >
                  إنشاء وفتح
                </button>
                <button type="button" onClick={() => showCreate(false)}>
                  إلغاء
                </button>
              </form>
            )}
            {tab === 0 && !library && (
              <nav className="crumbs" aria-label="مسار المجلد">
                <button onClick={() => enter("")}>ملفاتي</button>
                {crumbs.map((c) => (
                  <span key={c.id}>
                    {" "}
                    /{" "}
                    <button
                      aria-current={parent === c.id ? "page" : undefined}
                      onClick={() => enter(c.id)}
                    >
                      {c.name}
                    </button>
                  </span>
                ))}
                {parent && (
                  <button onClick={() => enter(crumbs.at(-1)?.parent || "")}>
                    رجوع
                  </button>
                )}
              </nav>
            )}
            {tab === 0 && parent === qrRoot?.id && (
              <p className="qrNotice">
                يضم هذا المجلد مرفقات الرموز. تظهر الملفات المرتبطة من مجلدات
                أخرى هنا دون تكرارها. يبقى الملف محميًا ما دام مرتبطًا برمز.
              </p>
            )}
            {tab === 0 && !library && (
              <div className="bar locationRow">
                {folders(parent, enter)}
                <button
                  onClick={() => {
                    T(1);
                    S("");
                  }}
                >
                  <QrCode size={16} />
                  رموز QR
                </button>
              </div>
            )}
            {searching && (
              <div className="bar searchSummary">
                <span role="status">
                  عدد النتائج {shown.length} في{" "}
                  <bdi>
                    {library ? pageTitle : tab === 1 ? "رموز QR" : folderLabel}
                  </bdi>
                  {tab === 0 && parent ? " والمجلدات الفرعية" : ""}
                </span>
                <button onClick={() => S("")}>مسح البحث</button>
              </div>
            )}
            <div className="actions viewSwitch">
              {[
                ["auto", "افتراضي"],
                ["cards", "بطاقات"],
                ["grid", "جدول"],
              ].map(([key, title]) => (
                <button
                  key={key}
                  aria-pressed={view === key}
                  onClick={() => {
                    changeView(key);
                    localStorage.fileView = key;
                  }}
                >
                  {title}
                </button>
              ))}
            </div>
            {!shown.length && (
              <p className="emptyLibrary">
                {searching ? "لا توجد نتائج مطابقة" : "لا توجد ملفات هنا بعد"}
              </p>
            )}
            <div className={"fileView " + view}>
              <table>
                <thead>
                  <tr>
                    {["الاسم", "النوع", "الحجم", "آخر تحديث", "الإجراءات"].map(
                      (t) => (
                        <th key={t}>{t}</th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((x) => (
                    <tr key={x.id}>
                      <td>
                        {x.kind === "dir" ? (
                          <button
                            onClick={() => {
                              enter(x.id);
                            }}
                          >
                            <Folder />
                            {x.name}
                            {x.system_folder && (
                              <LockKeyhole size={16} aria-label="مجلد نظام" />
                            )}
                          </button>
                        ) : !other && ext(x) === "docx" ? (
                          <button
                            className="wordLink"
                            onClick={() => run(() => edit(x), true)}
                          >
                            <DocumentMark format={ext(x)} />
                            <bdi>{x.name}</bdi>
                          </button>
                        ) : (
                          <a
                            href={url(x, true)}
                            target="_blank"
                            onClick={(e) => {
                              if (!other && ext(x) === "pdf") {
                                e.preventDefault();
                                setDesk(x);
                              }
                            }}
                          >
                            {tab === 1 ? (
                              <img width="75" src={url(x, true)} alt="QR" />
                            ) : (
                              <DocumentMark format={ext(x)} />
                            )}{" "}
                            <bdi>{x.name}</bdi>
                          </a>
                        )}
                        {(searching || library) && tab === 0 && (
                          <button
                            className="resultPath"
                            onClick={() => enter(x.parent || "")}
                            title="فتح المجلد الحاوي"
                          >
                            <Folder size={15} />
                            <bdi>
                              ملفاتي
                              {byId.has(x.parent)
                                ? " / " + path(byId.get(x.parent)!)
                                : ""}
                            </bdi>
                          </button>
                        )}
                        {searching && tab === 1 && byId.has(x.target) && (
                          <div className="sourceName">
                            الملف المرتبط ·{" "}
                            <bdi>{byId.get(x.target)?.name}</bdi>
                          </div>
                        )}
                      </td>
                      <td>{x.kind === "dir" ? "مجلد" : ext(x)}</td>
                      <td>
                        <bdi>{x.bytes ? bytes(x.bytes) : "—"}</bdi>
                      </td>
                      <td>
                        {new Date(x.updated).toLocaleString("ar-EG", {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </td>
                      <td>
                        <a
                          href={url(x)}
                          onClick={() => transition("جارٍ تجهيز الملف للتحميل…")}
                        >
                          تنزيل
                        </a>
                        {x.system_folder && (
                          <small className="linkinfo">مجلد نظام محمي</small>
                        )}
                        {!other && !x.system_folder && (
                          <>
                            <button
                              onClick={() => {
                                const name = prompt("الاسم", x.name);
                                if (name) doIt("rename", { id: x.id, name });
                              }}
                            >
                              تسمية
                            </button>
                            {tab === 1 ? (
                              <>
                                {!x.target ? (
                                  <button
                                    className="primary"
                                    onClick={() => Q({ code: x })}
                                  >
                                    ربط بملف
                                  </button>
                                ) : (
                                  <>
                                    <small className="linkinfo">
                                      <bdi>
                                        {files.find((f) => f.id === x.target)
                                          ?.name || "ملف محذوف"}
                                      </bdi>{" "}
                                      • {x.shared ? "مشترك" : "خاص"}
                                    </small>
                                    <button
                                      onClick={() =>
                                        doIt("share", { id: x.id })
                                      }
                                    >
                                      {x.shared
                                        ? "إلغاء المشاركة"
                                        : "مشاركة بالرابط"}
                                    </button>
                                  </>
                                )}
                                <button
                                  onClick={() =>
                                    navigator.clipboard.writeText(
                                      location.origin + "/api?q=" + x.token,
                                    )
                                  }
                                >
                                  نسخ الرابط
                                </button>
                              </>
                            ) : (
                              <>
                                {folders(x.parent || "", (parent) =>
                                  doIt("move", { id: x.id, parent }),
                                )}
                                {x.kind === "file" && (
                                  <>
                                    {ext(x) === "pdf" && (
                                      <button onClick={() => setDesk(x)}>
                                        تقليل حجم الملف
                                      </button>
                                    )}
                                    {x.rev > 1 && (
                                      <button
                                        onClick={() => {
                                          if (
                                            confirm(
                                              "ستُحفظ نسخة من الإصدار السابق كإصدار جديد وتُحسب مساحتها. هل تتابع؟",
                                            )
                                          )
                                            doIt("restoreVersion", {
                                              id: x.id,
                                              rev: x.rev,
                                            });
                                        }}
                                      >
                                        استعادة الإصدار السابق
                                      </button>
                                    )}
                                    <button onClick={() => createQR(x)}>
                                      + QR
                                    </button>
                                    {(raster.includes(ext(x)) ||
                                      ext(x) === "docx") && (
                                      <button
                                        onClick={() => {
                                          go(2);
                                          B(
                                            ext(x) === "docx"
                                              ? "pdf"
                                              : "pictures",
                                          );
                                          D(x.parent || "");
                                          toolMessage("");
                                          A([x]);
                                        }}
                                      >
                                        تحويل إلى PDF
                                      </button>
                                    )}
                                    {["docx", "pdf"].includes(ext(x)) && (
                                      <button
                                        onClick={() => run(() => edit(x), true)}
                                      >
                                        تحرير
                                      </button>
                                    )}
                                  </>
                                )}
                              </>
                            )}
                            {linked.has(x.id) ? (
                              <small className="linkinfo">
                                <LockKeyhole size={14} /> مرتبط برمز QR
                              </small>
                            ) : (
                              <button
                                className="red"
                                onClick={() =>
                                  confirm("حذف " + x.name + "؟") &&
                                  doIt("delete", { id: x.id })
                                }
                              >
                                حذف
                              </button>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!shown.length && (
              <p>
                {searching
                  ? tab === 1
                    ? "لم نجد رمزًا مطابقًا. جرّب اسم الرمز أو الملف المرتبط."
                    : "لم نجد ملفات أو مجلدات مطابقة هنا."
                  : "لا توجد عناصر هنا بعد."}
              </p>
            )}
          </section>
        ) : tab === 4 && me.admin ? (
          <CloudPanel api={api} bytes={bytes} refresh={refresh} />
        ) : tab === 2 ? (
          <>
            <section className="tools">
              <div className="toolgrid">
                {Object.entries(ops)
                  .slice(0, 6)
                  .map(([k, v]) => (
                    <button
                      key={k}
                      className={op === k ? "primary" : ""}
                      onClick={() => {
                        B(k);
                        toolMessage("");
                        M("");
                        if (k !== op) A([]);
                      }}
                    >
                      {k === "pdf" || k === "word" ? (
                        <span
                          aria-hidden="true"
                          dir="ltr"
                          className="convertMarks"
                        >
                          <DocumentMark format={k === "pdf" ? "docx" : "pdf"} />{" "}
                          →{" "}
                          <DocumentMark
                            format={k === "word" ? "docx" : "pdf"}
                          />
                        </span>
                      ) : k === "merge" ? (
                        <Combine />
                      ) : k === "image" || k === "pictures" ? (
                        <Images />
                      ) : (
                        <Minimize2 />
                      )}
                      {v}
                    </button>
                  ))}
              </div>
              <p>
                {op === "pdf"
                  ? "اختر مستند Word بصيغة DOCX. سيُحفظ ملف PDF فقط."
                  : op === "pictures"
                    ? "اختر صورة أو أكثر ورتّبها حسب ترتيب صفحات PDF."
                    : op === "image"
                      ? "اختر صورة واحدة وحدد صيغة الناتج."
                      : op === "word"
                        ? "يُحفظ مستند DOCX قابل للتحرير في ملفاتي. يدعم التعرّف العربي والإنجليزي وقد يختلف التخطيط."
                        : op === "merge"
                          ? "اسحب الملفات لترتيبها"
                          : "ملف PDF واحد"}
              </p>
              {op === "word" && (
                <label>
                  طريقة التحويل{" "}
                  <select
                    value={opt.wordMode}
                    onChange={(e) => update({ wordMode: e.target.value })}
                  >
                    <option value="layout">الحفاظ على التصميم والصور</option>
                    <option value="flow">فقرات وجداول قابلة للتحرير</option>
                    <option value="ocr">
                      قراءة بصرية للنص العربي والإنجليزي
                    </option>
                  </select>
                  <p className="note">
                    تبقى لغة النص الأصلية. للصفحات المصورة أو مختلفة المقاس قد
                    تُستخدم الفقرات بدل التخطيط.
                  </p>
                </label>
              )}
              {(op === "image" || op === "pictures") && (
                <>
                  <div className="formats" dir="ltr">
                    {raster.map((f) => (
                      <small key={f}>{f.toUpperCase()}</small>
                    ))}
                  </div>
                  <p className="note">
                    للصور المتحركة ومتعددة الصفحات نستخدم الإطار الأول.
                  </p>
                </>
              )}
              <div className="bar source">
                {chooser("اختيار من الجهاز")}
                <input
                  type="search"
                  placeholder="بحث عن ملف للأداة"
                  aria-label="بحث عن ملف للأداة"
                  value={search}
                  onChange={(e) => S(e.target.value)}
                />
                <select
                  value=""
                  onChange={(e) => {
                    const x = files.find((x) => x.id === e.target.value)!;
                    if (!x) return;
                    toolMessage("");
                    M("");
                    if (op === "compress") update({ targetMB: undefined });
                    add(x)
                      .then((v) =>
                        A(
                          op === "merge" || op === "pictures"
                            ? [...selected, v]
                            : [v],
                        ),
                      )
                      .catch((e) => toolMessage(e.message));
                  }}
                >
                  <option value="">من ملفاتي</option>
                  {files
                    .filter((x) => accepts.includes(ext(x)) && matches(x.name))
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {path(x)}
                      </option>
                    ))}
                </select>
              </div>
              {selected.map((x, i) => (
                <div
                  key={i}
                  className="bar"
                  draggable
                  onDragStart={() => (drag.current = i)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => A(reorder(selected, drag.current, i))}
                >
                  <strong>{i + 1}</strong>
                  {[
                    "jpg",
                    "jpeg",
                    "webp",
                    "gif",
                    "png",
                    "avif",
                    "bmp",
                  ].includes(ext(x)) &&
                    !x.local && (
                      <img
                        alt=""
                        width={54}
                        height={54}
                        style={{ objectFit: "contain" }}
                        src={url(x, true)}
                      />
                    )}
                  <bdi>
                    {x.name} • {bytes(x.bytes)}
                  </bdi>
                  {x.pages && x.pages + " صفحة"}
                  {arrows(selected, i, A)}
                </div>
              ))}
              {op === "image" && (
                <label>
                  تحويل إلى{" "}
                  <select
                    value={opt.format}
                    onChange={(e) => update({ format: e.target.value })}
                  >
                    {imageOutput.map((f) => (
                      <option key={f} value={f}>
                        {f.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {op === "pictures" && selected.some((x) => ext(x) !== "docx") && (
                <div className="bar">
                  <label>
                    حجم الصفحة{" "}
                    <select
                      value={opt.paper}
                      onChange={(e) => update({ paper: e.target.value })}
                    >
                      <option value="auto">A4 تلقائي</option>
                      <option value="portrait">A4 عمودي</option>
                      <option value="landscape">A4 أفقي</option>
                      <option value="fit">بنسبة الصورة</option>
                    </select>
                  </label>
                  <label>
                    الهوامش{" "}
                    <select
                      value={opt.margin}
                      onChange={(e) => update({ margin: +e.target.value })}
                    >
                      <option value="0">بدون</option>
                      <option value="18">صغيرة</option>
                      <option value="36">متوسطة</option>
                      <option value="54">كبيرة</option>
                    </select>
                  </label>
                </div>
              )}
              {op === "compress" && (
                <>
                  <select
                    value={opt.mode}
                    onChange={(e) => update({ mode: e.target.value })}
                  >
                    <option value="normal">عادي</option>
                    <option value="medium">متوسط</option>
                    <option value="high">عالي</option>
                    <option value="custom">مخصص</option>
                  </select>
                  {opt.mode === "custom" && (
                    <CompressionSize
                      size={selected[0]?.bytes || 0}
                      images={selected[0]?.hasImages}
                      options={opt}
                      update={update}
                    />
                  )}
                </>
              )}
              {selected.length > 1 &&
                (op === "image" ||
                  op === "compress" ||
                  op === "word" ||
                  selected.some((x) => ext(x) === "docx")) && (
                  <p role="alert">
                    تحتاج هذه العملية إلى ملف واحد. احذف الملفات الإضافية من
                    القائمة.
                  </p>
                )}
              <div className="toolDest">
                <label>حفظ الناتج في {folders(dest, D)}</label>
                <small>
                  فقط الناتج يُضاف إلى ملفاتي. الملفات المختارة من جهازك مؤقتة.
                </small>
              </div>
              {toolError && <p role="alert">{toolError}</p>}
              <button
                className="primary"
                disabled={
                  !selected.length ||
                  (op === "compress" &&
                    opt.mode === "custom" &&
                    invalidCompression(opt)) ||
                  !!opening ||
                  message === "يرجى الانتظار…" ||
                  (selected.length > 1 &&
                    (op === "image" ||
                      op === "compress" ||
                      op === "word" ||
                      selected.some((x) => ext(x) === "docx")))
                }
                onClick={convertSelected}
              >
                {op === "word"
                  ? "تحويل إلى Word"
                  : op === "pdf" || op === "pictures"
                    ? "تحويل إلى PDF"
                    : ops[op]}
              </button>
            </section>
            <button
              onClick={() => {
                run(async () => {
                  const local = JSON.parse(
                    sessionStorage.getItem("draft-" + me.id) || "null",
                  );
                  const draft = local || (await api("lastDraft")).data;
                  if (!draft) throw Error("لا توجد مسودة");
                  const file = files.find((f) => f.id === draft.id);
                  if (!file || file.rev !== draft.rev)
                    throw Error("الملف لم يعد متاحًا أو تغير إصداره");
                  await edit(file, draft);
                });
              }}
            >
              استعادة آخر تعديل
            </button>
            <h2 id="results">النتائج</h2>
            {opening && (
              <p>
                جارٍ تحويل الملف. سيُحفظ مستند DOCX ويفتح تلقائيًا عند اكتماله.{" "}
                <button onClick={() => openJob("")}>
                  إلغاء الفتح التلقائي
                </button>
              </p>
            )}
          </>
        ) : (
          <section className="accounts">
            <StorageSummary users={users} usage={usage} />
            <h2>المستخدمون ({users.length})</h2>
            <Backups call={api} />
            <input
              className="adminSearch"
              aria-label="بحث عن مستخدم"
              placeholder="بحث"
              value={search}
              onChange={(e) => S(e.target.value)}
            />
            <AccountForm
              submit={async (data) => {
                const result = await doIt("create", data);
                if (result) {
                  S("");
                  M("تم بنجاح إنشاء حساب " + data.login);
                }
                return !!result;
              }}
            />
            <p>
              مرتب حسب الاستخدام، يشمل الإصدارات والنتائج والرموز مرة واحدة.
            </p>
            {users
              .filter((x: Row) => matches(x.login))
              .map((x: Row) => (
                <div className="bar memberRow" key={x.id}>
                  <div className="memberInfo">
                    <strong>{x.login}</strong>
                    <span>
                      {x.admin ? "مدير" : "مستخدم"} •{" "}
                      {x.enabled ? "نشط" : "معطل"}
                    </span>
                    <span>
                      {x.count} ملف • {x.folders} مجلد
                    </span>
                    <b>
                      المساحة المستخدمة <bdi>{bytes(x.bytes)}</bdi>
                    </b>
                  </div>
                  <button onClick={() => go(0, x.id)}>ملفاته</button>
                  <button onClick={() => go(3, x.id)}>أعماله</button>
                  <button
                    onClick={() => {
                      const login = prompt("اسم الدخول الجديد", x.login);
                      if (login && login !== x.login)
                        doIt("renameUser", { id: x.id, login });
                    }}
                  >
                    تعديل الاسم
                  </button>
                  {x.id !== me.id && (
                    <>
                      <button
                        onClick={() => {
                          if (
                            confirm(
                              "تغيير صلاحيات " + x.login + " وإنهاء جلساته؟",
                            )
                          )
                            doIt("role", { id: x.id });
                        }}
                      >
                        {x.admin ? "تعيين كمستخدم" : "تعيين كمدير"}
                      </button>
                      <button onClick={() => doIt("toggle", { id: x.id })}>
                        {x.enabled ? "تعطيل" : "تفعيل"}
                      </button>
                      <button onClick={() => doIt("revoke", { id: x.id })}>
                        إلغاء الجلسات
                      </button>
                      <button
                        onClick={() => {
                          const password = prompt("كلمة مؤقتة");
                          if (password) doIt("reset", { password, id: x.id });
                        }}
                      >
                        إعادة تعيين
                      </button>
                    </>
                  )}
                </div>
              ))}
            <button onClick={() => go(4, "")}>إدارة مساحة Cloudinary</button>
            <h3>أعمال {current.login}</h3>
            {audit.map((x: Row, i: number) => (
              <p key={i}>
                {x.login || "زائر"} • {ops[x.action] || x.action} • {x.item} •{" "}
                {new Date(x.t).toLocaleString()}
              </p>
            ))}
          </section>
        )}
        {!ed &&
          tab >= 2 &&
          tab < 4 &&
          jobs.map((j: Row) => {
            const p = j.params,
              n = p.inputs[0];
            return (
              <section key={j.id}>
                <strong>
                  {p.op === "pdf" && ext(n) !== "docx"
                    ? ops.pictures
                    : ops[p.op]}{" "}
                  • {n.name}{" "}
                  {p.op === "image" && " ← " + p.options.format.toUpperCase()}
                </strong>{" "}
                {j.status} {j.error} • {new Date(j.updated).toLocaleString()}
                {j.result && (
                  <div className="bar">
                    <bdi>
                      {bytes(n.bytes)} → {bytes(j.bytes)}
                    </bdi>
                    {p.op === "compress" && compressionReport(j)}
                    <a href={"/api?owner=" + owner + "&job=" + j.id}>تنزيل</a>
                    {p.op === "word" &&
                      !other &&
                      files.some((x) => x.id === p.source) && (
                        <button
                          disabled={!!opening}
                          onClick={() => {
                            B("word");
                            update({ wordMode: "layout" });
                            run(() =>
                              processJob(
                                undefined,
                                undefined,
                                files.find((x) => x.id === p.source),
                                true,
                              ),
                            );
                          }}
                        >
                          إعادة التحويل مع التصميم
                        </button>
                      )}
                    {p.op === "word" && !other && (
                      <button
                        className="primary"
                        onClick={() => run(() => openWord(j))}
                      >
                        {j.saved ? "فتح في محرر Word" : "حفظ وفتح في محرر Word"}
                      </button>
                    )}
                    {!j.saved && !other && (
                      <>
                        <button
                          onClick={() => {
                            const name = prompt("اسم الملف", p.name);
                            if (name)
                              doIt("save", { name, parent: dest, job: j.id });
                          }}
                        >
                          {p.op.endsWith("edit") ? "حفظ نسخة" : "حفظ في ملفاتي"}
                        </button>
                        {p.op.endsWith("edit") && (
                          <button
                            onClick={() =>
                              doIt("save", {
                                name: n.name,
                                version: true,
                                job: j.id,
                              })
                            }
                          >
                            حفظ التعديلات
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
                {j.status === "تعذرت" && j.tries < 3 && !other && (
                  <button onClick={() => doIt("retry", { id: j.id })}>
                    إعادة المحاولة
                  </button>
                )}
              </section>
            );
          })}
      </main>
    </>
  );
}
