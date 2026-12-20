#!/usr/bin/env node
/**
 * OMP 隔离宿主接线探针：只在临时 HOME/profile 中安装和回滚，只读取 get_state，
 * 不发送模型提示，不触碰真实用户配置或工作区。
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  MANAGED_POINTER,
  ompProfileEnable,
  ompProfileRollback,
  ompProfileStatus,
} from "./value-gated-activation-host-adapter.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SKILL_FILE = join(ROOT, "shared-skills/value-gated-activation/SKILL.md");
const PROBE_PROFILE = "vga-probe";
const PROBE_MODEL = "openai/gpt-4o-mini";
const ORIGINAL_APPEND_SENTINEL = "KEEP_ORIGINAL_OMP_APPEND_PROBE";
const PROBE_SCHEMA = "value-gated-activation.omp-host-probe/v1";

export function ompVersion() {
  const result = spawnSync("omp", ["--version"], { encoding: "utf8", timeout: 10_000 });
  if (result.error || result.status !== 0) return null;
  return (result.stdout || "").trim() || null;
}

function isolatedEnv(home) {
  return {
    PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
    HOME: home,
    TMPDIR: join(home, "tmp"),
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_CACHE_HOME: join(home, ".cache"),
    XDG_DATA_HOME: join(home, ".local", "share"),
    XDG_STATE_HOME: join(home, ".local", "state"),
    DO_NOT_TRACK: "1",
    OPENAI_API_KEY: "probe-placeholder-not-a-secret",
  };
}

export function readOmpState({ home, profile = PROBE_PROFILE, timeoutMs = 20_000 }) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      "omp",
      [
        "--profile",
        profile,
        "--model",
        PROBE_MODEL,
        "--mode",
        "rpc",
        "--no-session",
        "--no-extensions",
        "--no-ui",
      ],
      {
        cwd: join(home, "work"),
        env: isolatedEnv(home),
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    let buffer = "";
    let stderr = "";
    let sent = false;
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill("SIGTERM");
      } catch {
        // 进程已退出时无需处理。
      }
      if (error) reject(error);
      else resolvePromise(value);
    };
    const timer = setTimeout(() => {
      finish(new Error(`OMP get_state 超时；stderr=${stderr.slice(-800)}`));
    }, timeoutMs);
    child.stdin.on("error", () => {});
    child.stderr.on("data", (chunk) => {
      stderr = `${stderr}${chunk.toString()}`.slice(-4000);
    });
    child.on("error", (error) => finish(error));
    child.on("exit", (code) => {
      if (!settled) {
        finish(new Error(`OMP 在 get_state 前退出（code=${code}）；stderr=${stderr.slice(-800)}`));
      }
    });
    child.stdout.on("data", (chunk) => {
      buffer += chunk.toString();
      let newline;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        if (
          !sent &&
          (message.type === "ready" || message.type === "available_commands_update")
        ) {
          sent = true;
          child.stdin.write(`${JSON.stringify({ type: "get_state", id: "vga-probe" })}\n`);
          continue;
        }
        if (message.type === "response" && message.command === "get_state") {
          if (!message.success || !message.data) {
            finish(new Error("OMP get_state 返回失败"));
            return;
          }
          const parts = Array.isArray(message.data.systemPrompt)
            ? message.data.systemPrompt
            : [String(message.data.systemPrompt ?? "")];
          finish(null, {
            systemPrompt: parts.join("\n"),
            stateKeys: Object.keys(message.data),
          });
        }
      }
    });
  });
}

export async function probeOmpHost({ timeoutMs = 20_000 } = {}) {
  const version = ompVersion();
  if (!version) {
    return {
      schema: PROBE_SCHEMA,
      ok: true,
      skipped: true,
      reason: "omp-not-installed",
    };
  }
  const home = mkdtempSync(join(tmpdir(), "vga-omp-host-probe-"));
  const profileAgent = join(home, ".omp", "profiles", PROBE_PROFILE, "agent");
  mkdirSync(join(home, "work"), { recursive: true });
  for (const dir of [
    "tmp",
    ".config",
    ".cache",
    ".local/share",
    ".local/state",
  ]) {
    mkdirSync(join(home, dir), { recursive: true });
  }
  mkdirSync(profileAgent, { recursive: true, mode: 0o700 });
  const originalAppend = `${ORIGINAL_APPEND_SENTINEL}\n`;
  writeFileSync(join(profileAgent, "APPEND_SYSTEM.md"), originalAppend, { mode: 0o600 });
  const skillText = readFileSync(SKILL_FILE, "utf8");
  try {
    const firstEnable = ompProfileEnable({ home, profile: PROBE_PROFILE });
    const secondEnable = ompProfileEnable({ home, profile: PROBE_PROFILE });
    const enabledStatus = ompProfileStatus({ home, profile: PROBE_PROFILE });
    const enabledState = await readOmpState({ home, profile: PROBE_PROFILE, timeoutMs });
    const enabledPrompt = enabledState.systemPrompt;
    const enabledChecks = {
      pointerInSystemPrompt: enabledPrompt.includes(MANAGED_POINTER),
      skillMetadataListed: /value-gated-activation/.test(enabledPrompt),
      skillBodyNotPreloaded: !enabledPrompt.includes(skillText.trim()),
      existingAppendPreserved: enabledPrompt.includes(ORIGINAL_APPEND_SENTINEL),
      idempotentSecondEnableUnchanged: secondEnable.changed === false,
      enabledStatus: enabledStatus.enabled === true,
      firstEnableChanged: firstEnable.changed === true,
    };

    const rolledBack = ompProfileRollback({ home, profile: PROBE_PROFILE });
    const appendAfterRollback = readFileSync(join(profileAgent, "APPEND_SYSTEM.md"), "utf8");
    const disabledState = await readOmpState({ home, profile: PROBE_PROFILE, timeoutMs });
    const disabledPrompt = disabledState.systemPrompt;
    const disabledChecks = {
      rollbackChanged: rolledBack.changed === true,
      pointerAbsent: !disabledPrompt.includes(MANAGED_POINTER),
      skillMetadataAbsent: !/value-gated-activation/.test(disabledPrompt),
      originalAppendStillVisible: disabledPrompt.includes(ORIGINAL_APPEND_SENTINEL),
      originalAppendRestoredByteExact: appendAfterRollback === originalAppend,
      disabledStatus: rolledBack.status.enabled === false,
    };
    const ok =
      Object.values(enabledChecks).every(Boolean) &&
      Object.values(disabledChecks).every(Boolean);
    return {
      schema: PROBE_SCHEMA,
      ok,
      skipped: false,
      ompVersion: version,
      profile: {
        mode: "isolated-temp-home",
        name: PROBE_PROFILE,
        scope: "new-omp-sessions-using-this-profile-agent-dir",
      },
      checks: {
        enabled: enabledChecks,
        disabled: disabledChecks,
      },
      modelPromptSent: false,
    };
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

async function main() {
  const result = await probeOmpHost();
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return result.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      process.stderr.write(
        `${JSON.stringify({ schema: PROBE_SCHEMA, ok: false, error: error.message })}\n`,
      );
      process.exitCode = 1;
    },
  );
}
