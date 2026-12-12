import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const frontendDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = resolve(frontendDir, "src");
const validatorPath = process.env.AGENTICA_VALIDATOR_PATH;

if (!validatorPath) {
  console.log(
    [
      "[check:tokens] AGENTICA_VALIDATOR_PATH is not set (manual local check; not required in CI).",
      "To run the external Design System validator locally:",
      '  PowerShell: $env:AGENTICA_VALIDATOR_PATH="..\\..\\agentica-handoff\\Agentica_Design_System\\exports\\validate-tokens.py"; pnpm check:tokens',
      `  Direct    : python -B <path-to-validate-tokens.py> --scan-src "${srcDir}"`,
    ].join("\n"),
  );
  process.exit(0);
}

const resolvedValidator = resolve(frontendDir, validatorPath);
const result = spawnSync(
  "python",
  ["-B", resolvedValidator, "--scan-src", srcDir],
  { stdio: "inherit" },
);

if (result.error) {
  console.error(`[check:tokens] Failed to execute python: ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status ?? 1);
