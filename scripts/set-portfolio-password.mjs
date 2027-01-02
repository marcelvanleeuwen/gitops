// Sets a new login password for Portfolioapp in apps/portfolioapp/portfolio-env.sops.yaml.
// Makes the hash in the same way as "npm run hash-password" of the app; the other settings stay the same.
// Needs the private age key on this computer.
//   node scripts/set-portfolio-password.mjs
import { spawnSync } from "node:child_process";
import { randomBytes, scrypt } from "node:crypto";
import { writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const root = fileURLToPath(new URL("..", import.meta.url));
const file = "apps/portfolioapp/portfolio-env.sops.yaml";
const env = { SOPS_AGE_KEY_FILE: join(homedir(), ".config/sops/age/gitops.txt"), ...process.env };

function sops(args, input) {
  const r = spawnSync("sops", args, { cwd: root, env, input, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`sops failed, nothing changed: ${r.stderr || r.error}`);
  return r.stdout;
}

/** Reads a line from the terminal without showing what is typed. */
function askHidden(question) {
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    if (!input.isTTY) return reject(new Error("Run this in a terminal, nothing changed."));
    process.stdout.write(question);
    input.setRawMode(true);
    input.resume();
    input.setEncoding("utf8");
    let text = "";
    const done = (error) => {
      input.setRawMode(false);
      input.pause();
      input.off("data", onData);
      process.stdout.write("\n");
      error ? reject(error) : resolve(text);
    };
    const onData = (chunk) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") return done();
        if (char === "\u0003" || char === "\u0004") return done(new Error("Stopped, nothing changed."));
        // Arrow keys and other special keys start with ESC: they would silently end up in the password.
        if (char === "\u001b") return done(new Error("Do not use arrow keys or other special keys, nothing changed."));
        if (char === "\u0015") text = ""; // Ctrl+U clears what was typed
        else if (char === "\u007f" || char === "\b") text = text.slice(0, -1);
        else if (char >= " ") text += char;
      }
    };
    input.on("data", onData);
  });
}

try {
  const secret = JSON.parse(sops(["decrypt", "--output-type", "json", file]));
  const password = await askHidden("New password for Portfolioapp: ");
  if (password.length < 12) throw new Error("Use at least 12 characters, nothing changed.");
  if ((await askHidden("Type it again: ")) !== password) throw new Error("The passwords are not the same, nothing changed.");

  const salt = randomBytes(16);
  const key = await promisify(scrypt)(password, salt, 64);
  secret.stringData.APP_PASSWORD_HASH = `scrypt:${salt.toString("hex")}:${key.toString("hex")}`;

  writeFileSync(join(root, file), sops(["encrypt", "--filename-override", file, "--input-type", "json", "--output-type", "yaml", "/dev/stdin"], JSON.stringify(secret)));
  console.log(`\nThe new password is encrypted in ${file}. It works after a push to GitHub, when Flux has applied it,`);
  console.log("and a restart of the app: kubectl -n portfolioapp rollout restart deploy/portfolioapp");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
