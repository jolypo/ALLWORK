import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
const secret = randomUUID();
function run(script, env = {}) {
  const result = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", script],
    {
      encoding: "utf8",
      env: { PATH: process.env.PATH, TEST_SECRET: secret, ...env },
      timeout: 18000,
    },
  );
  assert(
    !result.stderr.includes(secret) && !result.stdout.includes(secret),
    "unsafe log",
  );
  return result;
}
const check = run(`
import {report,trace,traceId} from './diagnostics.mjs'
const secret=process.env.TEST_SECRET
await Promise.all(['upload','download'].map(op=>trace(async()=>{
 const id=traceId()
 await new Promise(r=>setTimeout(r,10))
 report(op,Error(secret+'\\nFake log'),500,secret,secret)
 if(traceId()!==id)throw Error('scope')
})))
report(secret,{message:secret,uploadReason:secret,code:secret},403)
report('ENGINE',Error('timeout'),0,'word')
report('STREAM',{cause:{code:'ECONNRESET'}})
report('CLEANUP',{code:'ENOSPC'})
report('login',null,403,'','بيانات الدخول غير صحيحة')
`);
assert.equal(check.status, 0);
assert.equal(new Set(check.stderr.match(/مرجع [0-9a-f-]+/g)).size, 2);
for (const term of [
  "انتهت المهلة",
  "تحويل إلى Word",
  "انقطع الاتصال",
  "نفدت مساحة",
  "بيانات الدخول غير صحيحة",
])
  assert(check.stderr.includes(term));
const missing = run("await import('./server.mjs')");
assert.equal(missing.status, 1);
assert.match(missing.stderr, /MISSING.*CLOUDINARY_API_KEY/);
const rejected = run(
  `
import {v2 as sdk} from 'cloudinary'

sdk.api.resources=async()=>({resources:[]})
sdk.api.resource=async()=>{throw {error:{http_code:404}}}
globalThis.fetch=async()=>Response.json({error:{message:'Insufficient permissions '+process.env.TEST_SECRET}},{status:403})
await import('./server.mjs')
`,
  {
    APP_URL: "http://localhost:3000",
    CLOUDINARY_API_KEY: secret,
    CLOUDINARY_API_SECRET: secret,
    CLOUDINARY_CLOUD_NAME: "test",
    SESSION_SECRET: randomUUID(),
    DATA_ENCRYPTION_KEY: randomUUID(),
    INITIAL_ADMIN_PASSWORD: secret,
    INITIAL_USER1_PASSWORD: secret,
    INITIAL_USER2_PASSWORD: secret,
  },
);
assert.equal(rejected.status, 1);
assert.match(
  rejected.stderr,
  /CLOUD_UPLOAD_REVISION.*رفع نسخة بيانات النظام.*HTTP 403.*PERMISSION/,
);
console.log(rejected.stderr.trim());
console.log(
  "PASS Arabic diagnostics, concurrent traces, startup failure, provider 403 and redaction",
);
