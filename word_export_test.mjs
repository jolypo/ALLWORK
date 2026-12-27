import { engine } from "./runner.mjs";
import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
const dir = await fs.mkdtemp("/tmp/docs-");
try {
  execFileSync(
    "python3",
    [
      "-c",
      `from docx import Document
d=Document()
d.add_heading("وثائق تجريبية",0)
d.add_paragraph("تجربة تحويل مستند باللغة العربية")
d.add_paragraph("Document test")
d.save("0.docx")`,
    ],
    { cwd: dir },
  );
  await fs.writeFile(
    dir + "/params",
    JSON.stringify({
      op: "pdf",
      name: "out.pdf",
      inputs: [{ name: "document.docx" }],
      options: {},
    }),
  );
  console.time("convert");
  await engine(["run"], dir, null, 180000);
  console.timeEnd("convert");
  execFileSync(
    "python3",
    [
      "-c",
      'import fitz;d=fitz.open("out.pdf");assert len(d)==1 and "Document test" in d[0].get_text()',
    ],
    { cwd: dir },
  );
  console.log("PASS");
} finally {
  await fs.rm(dir, { recursive: true, force: true });
}
