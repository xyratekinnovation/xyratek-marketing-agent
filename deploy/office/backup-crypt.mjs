// Encrypts and decrypts backups, so a copy in Google Drive is useless to anyone without the backup passphrase.
// Runs inside the workers image (Node only, no packages):
//   node backup-crypt.mjs seal <plain file> <encrypted file>
//   node backup-crypt.mjs open <encrypted file> <plain file>
// The passphrase comes from BACKUP_PASSPHRASE. AES-256-GCM with a key from scrypt; a wrong passphrase or a
// damaged file is refused, and nothing half-written is left behind.
// File: "XYBK1\n" | salt (16) | iv (12) | encrypted data | tag (16)
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  openSync,
  readSync,
  closeSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { pipeline } from "node:stream/promises";

const MAGIC = Buffer.from("XYBK1\n");
const HEAD = MAGIC.length + 16 + 12;
const TAG = 16;

function keyFrom(passphrase, salt) {
  return scryptSync(passphrase, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}

export function passphrase(env = process.env) {
  const p = env.BACKUP_PASSPHRASE ?? "";
  if (p.length < 16) throw new Error("BACKUP_PASSPHRASE is missing or shorter than 16 characters.");
  return p;
}

export async function seal(from, to, pass) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(pass, salt), iv);
  const tmp = `${to}.partial`;
  const out = createWriteStream(tmp);
  out.write(Buffer.concat([MAGIC, salt, iv]));
  try {
    await pipeline(createReadStream(from), cipher, out, { end: false });
    await new Promise((resolve, reject) => out.end(cipher.getAuthTag(), (e) => (e ? reject(e) : resolve())));
    renameSync(tmp, to);
  } catch (e) {
    out.destroy();
    rmSync(tmp, { force: true });
    throw e;
  }
}

export async function open(from, to, pass) {
  const size = statSync(from).size;
  if (size < HEAD + TAG) throw new Error("Not a Xyratek backup (too short).");
  const fd = openSync(from, "r");
  const head = Buffer.alloc(HEAD);
  const tag = Buffer.alloc(TAG);
  readSync(fd, head, 0, HEAD, 0);
  readSync(fd, tag, 0, TAG, size - TAG);
  closeSync(fd);
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("Not a Xyratek backup.");
  const salt = head.subarray(MAGIC.length, MAGIC.length + 16);
  const iv = head.subarray(MAGIC.length + 16, HEAD);
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(pass, salt), iv);
  decipher.setAuthTag(tag);
  const tmp = `${to}.partial`;
  try {
    await pipeline(createReadStream(from, { start: HEAD, end: size - TAG - 1 }), decipher, createWriteStream(tmp));
    renameSync(tmp, to);
  } catch {
    rmSync(tmp, { force: true });
    throw new Error("Could not open the backup: wrong passphrase, or the file is damaged.");
  }
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop());
if (isMain) {
  const [what, from, to] = process.argv.slice(2);
  try {
    if (!["seal", "open"].includes(what) || !from || !to) {
      throw new Error("Use: node backup-crypt.mjs seal|open <from> <to>");
    }
    await (what === "seal" ? seal : open)(from, to, passphrase());
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}
