// Sets a new username, password and 2FA for Portfolioapp in apps/portfolioapp/portfolio-env.sops.yaml.
// Uses "npm run setup-login" of the app; the other settings stay the same. Needs the private age key on this computer.
//   node scripts/set-portfolio-login.mjs
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const app = process.env.PORTFOLIOAPP_DIR ?? join(root, "../portfolioapp");
const file = "apps/portfolioapp/portfolio-env.sops.yaml";
const env = { SOPS_AGE_KEY_FILE: join(homedir(), ".config/sops/age/gitops.txt"), ...process.env };
const names = ["APP_USERNAME", "APP_PASSWORD_HASH", "APP_TOTP_SECRET"];

function sops(args, input) {
  const r = spawnSync("sops", args, { cwd: root, env, input, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`sops failed, nothing changed: ${r.stderr || r.error}`);
  return r.stdout;
}

const secret = JSON.parse(sops(["decrypt", "--output-type", "json", file]));
const dir = mkdtempSync(join(tmpdir(), "portfolio-login-")); // only readable by this user
try {
  const login = join(dir, "login.env");
  // The current username, if there is one, is offered as the default.
  const username = secret.stringData.APP_USERNAME;
  writeFileSync(login, username ? `APP_USERNAME='${username}'\n` : "", { mode: 0o600 });
  const setup = spawnSync(process.execPath, [join(app, "scripts/setup-login.mjs"), login], { stdio: "inherit" });
  if (setup.status !== 0) throw new Error("The login setup stopped, nothing changed.");
  const text = readFileSync(login, "utf8");
  for (const name of names) {
    const value = text.match(new RegExp(`^${name}='(.+)'$`, "m"))?.[1];
    if (!value) throw new Error(`${name} is missing, nothing changed.`);
    secret.stringData[name] = value;
  }
  writeFileSync(join(root, file), sops(["encrypt", "--filename-override", file, "--input-type", "json", "--output-type", "yaml", "/dev/stdin"], JSON.stringify(secret)));
  console.log(`\nThe new login is encrypted in ${file}. It works after a push to GitHub, when Flux has applied it,`);
  console.log("and a restart of the app: kubectl -n portfolioapp rollout restart deploy/portfolioapp");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
