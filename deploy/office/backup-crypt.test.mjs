// node --test deploy/office/backup-crypt.test.mjs (run by CI)
import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { open, passphrase, seal } from "./backup-crypt.mjs";

const dir = mkdtempSync(join(tmpdir(), "xybk-"));
const plain = join(dir, "db.dump");
const sealed = join(dir, "db.xybk");
const back = join(dir, "db.back");
const data = randomBytes(300_000);
writeFileSync(plain, data);
const pass = "correct horse battery staple";

test("a backup comes back exactly as it was, and is not readable without the passphrase", async () => {
  await seal(plain, sealed, pass);
  const bytes = readFileSync(sealed);
  assert.equal(bytes.subarray(0, 6).toString(), "XYBK1\n");
  assert.equal(bytes.includes(data.subarray(0, 64)), false);
  await open(sealed, back, pass);
  assert.deepEqual(readFileSync(back), data);
});

test("a wrong passphrase or a damaged file is refused, and leaves nothing behind", async () => {
  const out = join(dir, "wrong.back");
  await assert.rejects(open(sealed, out, "not the right passphrase"), /wrong passphrase/);
  assert.equal(existsSync(out), false);
  assert.equal(existsSync(`${out}.partial`), false);
  const damaged = join(dir, "damaged.xybk");
  const bytes = readFileSync(sealed);
  bytes[5000] ^= 1;
  writeFileSync(damaged, bytes);
  await assert.rejects(open(damaged, join(dir, "damaged.back"), pass), /damaged/);
});

test("the passphrase must be set and long enough", () => {
  assert.throws(() => passphrase({}), /BACKUP_PASSPHRASE/);
  assert.throws(() => passphrase({ BACKUP_PASSPHRASE: "short" }), /shorter than 16/);
  assert.equal(passphrase({ BACKUP_PASSPHRASE: pass }), pass);
});
