import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mockStore, root } from "./cloudStorage.mjs";
import { openState, log } from "./state.mjs";
import { migrate } from "./maintenance.mjs";
import { recover } from "./worker.mjs";
const dir = await mkdtemp(join(tmpdir(), "qr-test-"));
try {
  const io = await mockStore(dir);
  const env = {
    DATA_ENCRYPTION_KEY: uuid(),
    INITIAL_ADMIN_PASSWORD: uuid(),
    INITIAL_USER1_PASSWORD: uuid(),
    INITIAL_USER2_PASSWORD: uuid(),
  };
  const s = await openState(io, env);
  const key = { DATA_ENCRYPTION_KEY: env.DATA_ENCRYPTION_KEY };
  const [admin, user1, user2] = s.current.users;
  const write = (x, user) => log(x, user.id, user.id, "test", uuid());
  await Promise.all(
    [user1, user2].map((u) =>
      s.transaction(async (d) => {
        await new Promise((r) => setTimeout(r, 15));
        write(d, u);
      }),
    ),
  );
  assert.equal(s.current.audit.length, 2);
  assert.equal((await s.backupNames()).length, 2);
  assert.equal((await openState(io, key)).revision, 3);
  await assert.rejects(s.transaction((d) => (d.users = [])));
  await assert.rejects(s.transaction((d) => (d.users[0].enabled = false)));
  await assert.rejects(openState(io, { DATA_ENCRYPTION_KEY: uuid() }));
  const keys = await io.list(root);
  for (const k of keys)
    assert(!(await io.readKey(k)).includes(Buffer.from(admin.hash)));
  const fail = async () => {
    throw Error("offline");
  };
  for (const method of ["list", "readKey", "exists"])
    await assert.rejects(openState({ ...io, [method]: fail }, env));
  assert.deepEqual(await io.list(root), keys);
  const migration = await mockStore(join(dir, "migration"));
  const source = structuredClone(s.current);
  const file = uuid(),
    binary = Buffer.from("old document");
  source.nodes.push({
    id: uuid(),
    name: "قديم.txt",
    owner: admin.id,
    kind: "file",
    parent: null,
    rev: 1,
  });
  source.assets.push({
    id: file,
    owner: admin.id,
    node: source.nodes.at(-1).id,
    rev: 1,
    state: "ready",
    bytes: binary.length,
  });
  await migration.writeKey("docs/" + file, binary);
  const imported = await migrate(migration, key, source);
  assert(
    (await migration.readKey("QR_DOCUMENTS/user_files/" + file)).equals(binary),
  );
  assert((await migration.readKey("docs/" + file)).equals(binary));
  await assert.rejects(migrate(migration, key, source));
  await imported.transaction((d) => write(d, user1));
  const saved = (await imported.backupNames())[0];
  const last = (await migration.list(root + "revisions/")).sort().at(-1);
  await migration.removeKey(last);
  await migration.writeKey(last, Buffer.from("corrupt"));
  await assert.rejects(openState(migration, env));
  const rescued = await openState(migration, key, undefined, saved);
  assert.equal(rescued.revision, 3);
  assert.equal(rescued.current.users[0].hash, admin.hash);
  assert.equal((await migration.list(root + "quarantine/")).length, 1);
  console.log(
    "PASS migration, original retained, invalid snapshot refused, emergency recovery",
  );
  const interrupted = await openState({ ...io, writeKey: fail }, key);
  await assert.rejects(interrupted.transaction((d) => write(d, admin)));
  assert.deepEqual(await io.list(root), keys);
  await s.transaction((d) => {
    const id = uuid();
    d.assets.push({ id, owner: user1.id, bytes: 1, state: "ready" });
    d.jobs.push({
      id: uuid(),
      owner: user1.id,
      status: "قيد المعالجة",
      params: { inputs: [{ asset: id }] },
      tries: 1,
    });
  });
  const restart = await openState(io, key);
  await recover(restart);
  assert.equal(restart.current.jobs[0].status, "في الانتظار");
  const stale = await openState(io, key);
  await restart.transaction((d) => write(d, user1));
  await assert.rejects(stale.transaction((d) => write(d, user2)));
  assert(!stale.healthy);
  const uncertain = await openState(
    {
      ...io,
      async writeKey(k, b) {
        await io.writeKey(k, b);
        if (k.includes("revisions/")) throw Error("timeout");
      },
    },
    key,
  );
  await assert.rejects(uncertain.transaction((d) => write(d, user2)));
  assert(!uncertain.healthy);
  assert.equal((await openState(io, key)).current.audit.length, 4);
  console.log(
    "PASS concurrent writers, encrypted backups, bad key, outage, validation, restart, job recovery, conflicting and uncertain commits",
  );
} finally {
  await rm(dir, { recursive: true, force: true });
}
