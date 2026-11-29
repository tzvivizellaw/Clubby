/**
 * גיבוי מוצפן: pg_dump → AES-256-GCM (מפתח BACKUP_ENCRYPTION_KEY) → backups/ffos-<ts>.dump.enc
 * שחזור: npx tsx scripts/backup.ts --restore backups/<file>  (משחזר ל-DATABASE_URL)
 */
import { spawnSync } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

function key(): Buffer {
  const k = Buffer.from(process.env.BACKUP_ENCRYPTION_KEY ?? "", "base64");
  if (k.length !== 32) throw new Error("BACKUP_ENCRYPTION_KEY must be 32 bytes base64");
  return k;
}
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL not set");

const restoreIdx = process.argv.indexOf("--restore");
if (restoreIdx > 0) {
  const file = process.argv[restoreIdx + 1]!;
  const buf = readFileSync(file);
  const iv = buf.subarray(4, 16), tag = buf.subarray(16, 32), data = buf.subarray(32);
  if (buf.subarray(0, 4).toString() !== "FFB1") throw new Error("Not a Family Finance backup");
  const d = createDecipheriv("aes-256-gcm", key(), iv); d.setAuthTag(tag);
  const dump = Buffer.concat([d.update(data), d.final()]);
  const r = spawnSync("pg_restore", ["--clean", "--if-exists", "--no-owner", "-d", url], { input: dump, stdio: ["pipe", "inherit", "inherit"] });
  process.exit(r.status ?? 1);
} else {
  const r = spawnSync("pg_dump", ["-Fc", url], { maxBuffer: 1024 * 1024 * 1024 });
  if (r.status !== 0) { console.error(r.stderr.toString()); process.exit(1); }
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(r.stdout), c.final()]);
  mkdirSync("backups", { recursive: true });
  const out = `backups/ffos-${new Date().toISOString().replace(/[:.]/g, "-")}.dump.enc`;
  writeFileSync(out, Buffer.concat([Buffer.from("FFB1"), iv, c.getAuthTag(), enc]), { mode: 0o600 });
  console.log(`Encrypted backup written: ${out}`);
}
