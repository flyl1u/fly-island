import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cargoJobs, machine, parallelCargo, yieldToDesktop } from "./machine-budget.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const pnpm = process.env.npm_execpath;
if (!pnpm) throw new Error("Run this script with pnpm verify.");

const groups = new Set(process.argv.slice(2));
const allowed = ["frontend", "regression", "native", "desktop"];
if ([...groups].some((name) => !allowed.includes(name))) {
  throw new Error(`Expected one or more of: ${allowed.join(", ")}`);
}
const selected = (name) => groups.size === 0 || groups.has(name);
const budget = machine();
yieldToDesktop();
const jobs = String(cargoJobs(budget));
const cargoEnv = { ...process.env, CARGO_BUILD_JOBS: process.env.CARGO_BUILD_JOBS ?? jobs };
const sharedTargetRoot = process.env.FLY_ISLAND_VERIFY_TARGET_ROOT;
const targetDirectory = (group, ...local) => sharedTargetRoot
  ? path.resolve(root, sharedTargetRoot, group)
  : path.join(root, ...local);
// Separate target directories let native tests and release compilation use Cargo simultaneously.
const desktopEnv = { ...cargoEnv, CARGO_TARGET_DIR: process.env.CARGO_TARGET_DIR ?? targetDirectory("desktop", "src-tauri", "target", "verify-build") };
const testsEnv = { ...cargoEnv, CARGO_TARGET_DIR: targetDirectory("native", "src-tauri", "target") };
const pluginsEnv = { ...cargoEnv, CARGO_TARGET_DIR: targetDirectory("plugins", "plugins", "target") };

function run(label, command, args, env = process.env) {
  return new Promise((resolve) => {
    const started = Date.now();
    console.log(`[${label}] Starting`);
    const child = spawn(command, args, { cwd: root, env, stdio: "inherit" });
    child.once("error", (error) => {
      console.error(`[${label}] ${error.message}`);
      resolve({ label, passed: false });
    });
    child.once("close", (code, signal) => {
      const elapsed = Math.round((Date.now() - started) / 1000);
      const passed = code === 0;
      console.log(`[${label}] ${passed ? "Passed" : `Failed (${code ?? signal})`} in ${elapsed}s`);
      resolve({ label, passed });
    });
  });
}

const runPnpm = (label, args, env) => run(label, process.execPath, [pnpm, ...args], env);
const runCargo = (label, args) => run(label, "cargo", args, testsEnv);

async function nativeTests() {
  // The host tests launch this example and share its debug target directory.
  const fixture = await runCargo("Plugin test fixture", ["build", "--locked", "--manifest-path", "plugins/example-hello/Cargo.toml"]);
  if (!fixture.passed) return [fixture];
  const host = await runCargo("Rust host tests", ["test", "--locked", "--manifest-path", "src-tauri/Cargo.toml"]);
  return [fixture, host];
}

const tasks = [];
if (selected("frontend")) {
  tasks.push(runPnpm("Frontend checks", ["check"]));
  // The desktop build already runs the frontend build as a prerequisite.
  if (!selected("desktop")) tasks.push(runPnpm("Frontend build", ["build"]));
}
if (selected("regression")) tasks.push(runPnpm("Browser regressions", ["test:regression"]));
const cargoTasks = [];
if (selected("native")) {
  cargoTasks.push(nativeTests);
  cargoTasks.push(() => run("Plugin tests", "cargo", ["test", "--locked", "--manifest-path", "plugins/Cargo.toml", "--workspace"], pluginsEnv));
}
if (selected("desktop")) cargoTasks.push(() => runPnpm("Desktop build", ["tauri", "build", "--no-bundle"], desktopEnv));
if (parallelCargo(budget)) {
  tasks.push(...cargoTasks.map((task) => task()));
} else {
  // Each Cargo build holds several gigabytes; side by side they push a 16 GB PC into swap.
  tasks.push((async () => {
    const results = [];
    for (const task of cargoTasks) results.push(await task());
    return results.flat();
  })());
}
console.log(`[Verify] ${budget.cores} cores, ${budget.memoryGb.toFixed(0)} GB: ${jobs} Cargo jobs, Cargo builds ${parallelCargo(budget) ? "side by side" : "one after another"}`);

const results = (await Promise.all(tasks)).flat();
const failures = results.filter((result) => !result.passed).map((result) => result.label);
if (failures.length) {
  console.error(`Verification failed: ${failures.join(", ")}`);
  process.exitCode = 1;
} else {
  console.log(`Verification passed: ${results.map(({ label }) => label).join(", ")}`);
}
