// Preloaded only by the CLI fixture: use real, local Git and a synthetic GitHub response.
// No signing, building, tag creation or upload subprocess is permitted by this stub.
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";

const original = childProcess.spawnSync;
childProcess.spawnSync = (command, args, options) => {
  if (command === "git" && ["branch", "status", "fetch", "rev-parse"].includes(args[0])) {
    return original(command, args, options);
  }
  if (command === "gh" && args[0] === "api") {
    const scenario = process.env.RELEASE_GATE_TEST_CI;
    assert.ok(["pending", "success"].includes(scenario), `Unexpected CI query: ${scenario}`);
    const match = args[1].match(/^repos\/flyl1u\/fly-island\/commits\/([a-f0-9]{40})\/check-runs\?/);
    assert.ok(match, "Expected check-runs query for the fixture commit");
    const check = { name: "check", head_sha: match[1], app: { slug: "github-actions" },
      status: scenario === "success" ? "completed" : "in_progress", conclusion: scenario === "success" ? "success" : null };
    return { status: 0, stdout: JSON.stringify([{ check_runs: [check] }]), stderr: "" };
  }
  throw new Error(`Unexpected subprocess during release preflight: ${command} ${args.join(" ")}`);
};
syncBuiltinESMExports();
