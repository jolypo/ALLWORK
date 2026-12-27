import path from "node:path";
import { spawn } from "node:child_process";
const engineCodes = {
  42: "overflow",
  43: "protected",
  44: "ENOMEM",
  45: "missingModule",
  46: "timeout",
  47: "ENOSPC",
  48: "badZip",
  49: "office",
  50: "ocr",
  51: "invalidDocument",
  52: "officeInvalid",
};
export function engine(args, dir, input, timeout) {
  const local = process.env.ENGINE_SANDBOX !== "1";
  const env = {
    PATH: local ? process.env.PATH : "/opt/venv/bin:/usr/bin:/bin",
    HOME: dir,
    TMPDIR: dir,
    LANG: "C.UTF-8",
    OMP_THREAD_LIMIT: "2",
  };
  if (process.env.TESSDATA_PREFIX)
    env.TESSDATA_PREFIX = process.env.TESSDATA_PREFIX;
  const cmd = local
    ? ["python3", path.resolve("engine.py")]
    : [
        "bwrap",
        "--unshare-all",
        "--die-with-parent",
        "--new-session",
        "--ro-bind",
        "/usr",
        "/usr",
        "--ro-bind",
        "/etc",
        "/etc",
        "--ro-bind",
        "/opt",
        "/opt",
        "--symlink",
        "usr/bin",
        "/bin",
        "--symlink",
        "usr/lib",
        "/lib",
        "--symlink",
        "usr/lib64",
        "/lib64",
        "--proc",
        "/proc",
        "--dev",
        "/dev",
        "--tmpfs",
        "/tmp",
        "--bind",
        dir,
        dir,
        "--chdir",
        dir,
        "--ro-bind",
        path.resolve("public/fonts"),
        "/public/fonts",
        "--ro-bind",
        path.resolve("engine.py"),
        "/engine.py",
        "python3",
        "/engine.py",
      ];
  return new Promise((resolve, reject) => {
    const child = spawn(
      "prlimit",
      [
        "--cpu=150",
        "--as=3221225472",
        "--fsize=104857600",
        "--",
        ...cmd,
        ...args,
      ],
      { cwd: dir, detached: true, env, stdio: ["pipe", "pipe", "ignore"] },
    );
    let total = 0,
      expired = false;
    const chunks = [];
    const kill = () => {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {}
    };
    const timer = setTimeout(() => {
      expired = true;
      kill();
    }, timeout);
    child.stdout.on("data", (v) => {
      if ((total += v.length) > 18000000) kill();
      else chunks.push(v);
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
    child.once("error", reject);
    child.once("close", (code, signal) => {
      clearTimeout(timer);
      if (code === 0 && !expired) resolve(Buffer.concat(chunks));
      else
        reject(
          Error(
            expired
              ? "timeout"
              : total > 18000000
                ? "engineLimit"
                : signal
                  ? "engineKilled"
                  : engineCodes[code] || "engine",
          ),
        );
    });
  });
}
