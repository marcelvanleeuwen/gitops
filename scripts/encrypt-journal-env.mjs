// Reads journal.env from stdin and writes it encrypted to apps/journalapp/journal-env.sops.yaml.
// Prints only the names, never the values, and never writes an unencrypted file.
//   ssh root@NODE pct exec 401 -- cat /etc/journal/journal.env | node scripts/encrypt-journal-env.mjs
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const file = "apps/journalapp/journal-env.sops.yaml";
const skip = new Set(["DATABASE_URL", "APP_PORT", "PORT"]); // set in app.yaml
const required = ["APP_USERNAME", "APP_PASSWORD_HASH", "APP_TOTP_SECRET", "SESSION_SECRET", "NEXT_SERVER_ACTIONS_ENCRYPTION_KEY"];

const stringData = {};
for (const line of readFileSync(0, "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/);
  if (m && !skip.has(m[1])) stringData[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, "$2");
}
const missing = required.filter((k) => !stringData[k]);
if (missing.length) {
  console.error(`Nothing written. Missing: ${missing.join(", ")}`);
  process.exit(1);
}
const secret = { apiVersion: "v1", kind: "Secret", metadata: { name: "journal-env", namespace: "journalapp" }, type: "Opaque", stringData };
const sops = spawnSync("sops", ["encrypt", "--filename-override", file, "--input-type", "json", "--output-type", "yaml", "/dev/stdin"], {
  cwd: root, input: JSON.stringify(secret), encoding: "utf8",
});
if (sops.status !== 0) {
  console.error(`Nothing written. sops failed: ${sops.stderr || sops.error}`);
  process.exit(1);
}
writeFileSync(root + file, sops.stdout);
console.log(`Written to ${file}, encrypted: ${Object.keys(stringData).join(", ")}`);
const empty = Object.keys(stringData).filter((k) => !stringData[k]);
if (empty.length) console.log(`Empty: ${empty.join(", ")}`);
