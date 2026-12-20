#!/usr/bin/env node
/**
 * 价值门控的薄宿主适配：只做托管投影、原文装载与启动包装，不实现第二套价值判断。
 */
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PROFILE_NAME = "value-gated-activation";
const CODEX_PROFILE = `${PROFILE_NAME}.config.toml`;
const CODEX_PROFILE_MARKER = "# managed-by: value-gated-activation-host-adapter/v1";
const GLOBAL_BLOCK_START_PREFIX = "# >>> value-gated-activation managed block v1 leading-newlines=";
const GLOBAL_BLOCK_END = "# <<< value-gated-activation managed block v1 <<<";
const SKILL_RELATIVE = "shared-skills/value-gated-activation";
const SKILL_FILE_RELATIVE = `${SKILL_RELATIVE}/SKILL.md`;
const REFERENCE_RELATIVE = `${SKILL_RELATIVE}/references/activation-contract.md`;
const SKILL_DIR = join(ROOT, SKILL_RELATIVE);
const CAPABILITY_MATRIX = join(ROOT, "host-adapters/value-gated-activation/capability-matrix.v1.json");
const VERSION_FILE = join(ROOT, "VERSION");
const COMPATIBILITY_FILE = join(
  ROOT,
  "host-adapters/value-gated-activation/compatibility.v1.json",
);

export const CODEX_POINTER =
  "At task start, in each new conversation, and whenever the task phase, goal, available tools, or risk changes, consult and apply the shared `value-gated-activation` Skill before automatically introducing, extending, or switching an optional Skill. Its contract is authoritative; candidate descriptions are clues only. An explicit user-requested Skill follows its normal path; safety and permission gates remain independent. Earlier activation is not permission to keep extending. Do not announce a skipped gate or expose its internal decision record.";
export const MANAGED_POINTER = CODEX_POINTER;

const CODEX_PROFILE_CONTENT =
  `${CODEX_PROFILE_MARKER}\ndeveloper_instructions = ${JSON.stringify(CODEX_POINTER)}\n`;

function globalBlockStart(leadingNewlines) {
  return `${GLOBAL_BLOCK_START_PREFIX}${leadingNewlines} >>>`;
}

function globalManagedBlock(leadingNewlines) {
  return `${globalBlockStart(leadingNewlines)}\n${CODEX_POINTER}\n${GLOBAL_BLOCK_END}\n`;
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function managedError(message) {
  return Object.assign(new Error(message), { code: "unmanaged-host-content" });
}

function assertSafeDirectories(homePath, relativeDirs) {
  for (const relativeDir of relativeDirs) {
    let current = homePath;
    for (const part of relativeDir.split("/")) {
      if (!part) continue;
      current = join(current, part);
      let stat;
      try {
        stat = lstatSync(current);
      } catch (error) {
        if (error.code === "ENOENT") break;
        throw error;
      }
      // 隔离 HOME 内已存在的宿主目录不得是符号链接，避免经中间链接写到临时根之外。
      if (stat.isSymbolicLink() || !stat.isDirectory()) {
        throw managedError(`拒绝穿越隔离 HOME 内的非目录或符号链接路径：${current}`);
      }
    }
  }
}

export function assertIsolatedHome(home) {
  if (typeof home !== "string" || !home.trim()) throw new Error("必须提供已存在的隔离临时 HOME");
  const candidate = resolve(home);
  const realCandidate = realpathSync(candidate);
  const realTemp = realpathSync(tmpdir());
  if (!lstatSync(realCandidate).isDirectory()) throw new Error("隔离 HOME 必须是目录");
  const relation = relative(realTemp, realCandidate);
  // 必须位于系统临时根之下且不能就是临时根本身，避免误指向真实 HOME 或共享目录。
  if (!relation || relation === ".." || relation.startsWith(`..${sep}`) || isAbsolute(relation)) {
    throw new Error("HOME 必须位于系统临时目录内的独立子目录，拒绝操作真实或共享目录");
  }
  return candidate;
}

function codexPaths(home) {
  const homePath = assertIsolatedHome(home);
  const codexHome = join(homePath, ".codex");
  assertSafeDirectories(homePath, [".codex", ".codex/skills"]);
  return {
    home: homePath,
    codexHome,
    profile: join(codexHome, CODEX_PROFILE),
    skillLink: join(codexHome, "skills", PROFILE_NAME),
  };
}

function inspectPath(path) {
  try {
    lstatSync(path);
    return { status: "present" };
  } catch (error) {
    if (error.code === "ENOENT") return { status: "absent" };
    throw error;
  }
}

function inspectProfile(path) {
  const inspected = inspectPath(path);
  if (inspected.status !== "present") return inspected;
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink()) return { status: "unmanaged" };
  return readFileSync(path, "utf8") === CODEX_PROFILE_CONTENT
    ? { status: "managed" }
    : { status: "unmanaged" };
}

function inspectSkillLink(path) {
  const inspected = inspectPath(path);
  if (inspected.status !== "present") return inspected;
  const stat = lstatSync(path);
  if (!stat.isSymbolicLink()) return { status: "unmanaged" };
  return readlinkSync(path) === realpathSync(SKILL_DIR)
    ? { status: "managed" }
    : { status: "unmanaged" };
}

export function codexStatus({ home } = {}) {
  const paths = codexPaths(home);
  const profile = inspectProfile(paths.profile);
  const skillLink = inspectSkillLink(paths.skillLink);
  return {
    home: paths.home,
    codexHome: paths.codexHome,
    profile,
    skillLink,
    enabled: profile.status === "managed" && skillLink.status === "managed",
  };
}

export function codexEnable({ home } = {}) {
  const paths = codexPaths(home);
  const before = codexStatus({ home: paths.home });
  if (before.profile.status === "unmanaged") {
    throw managedError("拒绝覆盖未托管的 Codex profile；原文件保持不变");
  }
  if (before.skillLink.status === "unmanaged") {
    throw managedError("拒绝覆盖未托管的 Skill 路径；原链接或文件保持不变");
  }

  let profileCreated = false;
  let linkCreated = false;
  try {
    mkdirSync(dirname(paths.profile), { recursive: true, mode: 0o700 });
    mkdirSync(dirname(paths.skillLink), { recursive: true, mode: 0o700 });
    if (before.profile.status === "absent") {
      writeFileSync(paths.profile, CODEX_PROFILE_CONTENT, { flag: "wx", mode: 0o600 });
      profileCreated = true;
    }
    if (before.skillLink.status === "absent") {
      symlinkSync(realpathSync(SKILL_DIR), paths.skillLink, process.platform === "win32" ? "junction" : "dir");
      linkCreated = true;
    }
  } catch (error) {
    // 只撤销本次已经创建的托管项；若目标原本由用户拥有，前面的冲突检查已阻止进入这里。
    if (linkCreated && existsSync(paths.skillLink)) unlinkSync(paths.skillLink);
    if (profileCreated && existsSync(paths.profile)) unlinkSync(paths.profile);
    throw error;
  }
  return { changed: profileCreated || linkCreated, status: codexStatus({ home: paths.home }) };
}

function removeManaged(paths, kind) {
  const current = kind === "profile" ? inspectProfile(paths.profile) : inspectSkillLink(paths.skillLink);
  if (current.status === "unmanaged") {
    throw managedError(`拒绝处理未托管的 ${kind}；原内容保持不变`);
  }
  if (current.status !== "managed") return false;
  unlinkSync(kind === "profile" ? paths.profile : paths.skillLink);
  return true;
}

export function codexDisable({ home } = {}) {
  const paths = codexPaths(home);
  const before = codexStatus({ home: paths.home });
  if (before.profile.status === "unmanaged") {
    throw managedError("拒绝删除未托管的 Codex profile；原文件保持不变");
  }
  if (before.skillLink.status === "unmanaged") {
    throw managedError("拒绝删除未托管的 Skill 路径；原链接或文件保持不变");
  }
  const removedProfile = removeManaged(paths, "profile");
  const removedLink = removeManaged(paths, "skillLink");
  return { changed: removedProfile || removedLink, status: codexStatus({ home: paths.home }) };
}

export function codexRollback({ home } = {}) {
  const result = codexDisable({ home });
  return { ...result, action: "rollback" };
}

function lstatIfExists(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function fsyncDirectory(path) {
  let fd;
  try {
    fd = openSync(path, "r");
    fsyncSync(fd);
  } catch (error) {
    if (!["EINVAL", "ENOTSUP", "EBADF", "EPERM"].includes(error.code)) throw error;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function currentFileState(path) {
  const stat = lstatIfExists(path);
  if (!stat) return { exists: false };
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw managedError(`拒绝修改非普通文件或符号链接：${path}`);
  }
  const bytes = readFileSync(path);
  return {
    exists: true,
    bytes,
    hash: sha256(bytes),
    mode: stat.mode & 0o777,
  };
}

function writeTempAndRename(path, content, mode) {
  const temp = join(
    dirname(path),
    `.${basename(path)}.value-gated-activation-${process.pid}-${randomBytes(6).toString("hex")}.tmp`,
  );
  let renamed = false;
  try {
    writeFileSync(temp, content, { encoding: "utf8", flag: "wx", mode });
    chmodSync(temp, mode);
    const fd = openSync(temp, "r");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, path);
    renamed = true;
    fsyncDirectory(dirname(path));
  } catch (error) {
    if (!renamed) {
      try {
        if (lstatIfExists(temp)) unlinkSync(temp);
      } catch {
        // 清理失败不覆盖原始写入错误；调用方仍以未替换原文件为准。
      }
    }
    throw error;
  }
}

function atomicReplaceFile(path, desired, before) {
  const current = currentFileState(path);
  const desiredHash = sha256(desired);
  if (
    current.exists !== before.exists ||
    (before.exists && current.hash !== before.hash)
  ) {
    throw managedError(`检测到并发修改，拒绝覆盖：${path}`);
  }
  const mode = before.exists ? before.mode : 0o600;
  try {
    writeTempAndRename(path, desired, mode);
    const after = currentFileState(path);
    if (!after.exists || after.hash !== desiredHash) {
      throw new Error(`原子写入后校验失败：${path}`);
    }
  } catch (error) {
    // rename 后读回异常时按内存原字节恢复；仅当当前内容确为本次期望内容才回滚，避免覆盖并发编辑。
    try {
      const afterFailure = currentFileState(path);
      if (afterFailure.exists && afterFailure.hash === desiredHash) {
        if (before.exists) writeTempAndRename(path, before.bytes, before.mode);
        else unlinkSync(path);
      }
    } catch {
      // 保留原始异常；失败回执不得伪装已恢复。
    }
    throw error;
  }
  return { mode, sha256: desiredHash, bytes: Buffer.byteLength(desired) };
}

function resolveGlobalCodexHome(codexHome) {
  const chosen =
    typeof codexHome === "string" && codexHome.trim()
      ? codexHome
      : process.env.CODEX_HOME || join(homedir(), ".codex");
  const resolved = resolve(chosen);
  const stat = lstatIfExists(resolved);
  if (!stat) throw new Error(`真实 Codex 全局目录不存在：${resolved}`);
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw managedError(`拒绝把符号链接或非目录作为真实 Codex 全局目录：${resolved}`);
  }
  return realpathSync(resolved);
}

function codexGlobalPaths(codexHome) {
  const resolvedHome = resolveGlobalCodexHome(codexHome);
  const skillsDir = join(resolvedHome, "skills");
  const skillsStat = lstatIfExists(skillsDir);
  if (skillsStat && (skillsStat.isSymbolicLink() || !skillsStat.isDirectory())) {
    throw managedError(`拒绝穿越或覆盖非目录 Skill 根：${skillsDir}`);
  }
  return {
    codexHome: resolvedHome,
    agentsPath: join(resolvedHome, "AGENTS.md"),
    skillsDir,
    skillLink: join(skillsDir, PROFILE_NAME),
  };
}

function inspectGlobalAgents(path) {
  const stat = lstatIfExists(path);
  if (!stat) return { path, status: "absent" };
  if (stat.isSymbolicLink() || !stat.isFile()) {
    return { path, status: "unmanaged", reason: "not_regular_file" };
  }
  const text = readFileSync(path, "utf8");
  const starts = [
    ...text.matchAll(/^# >>> value-gated-activation managed block v1 leading-newlines=([012]) >>>$/gm),
  ];
  const ends = [...text.matchAll(/^# <<< value-gated-activation managed block v1 <<<$/gm)];
  const markerLike = (
    text.match(/^# (?:>>>|<<<) value-gated-activation managed block v1.*$/gm) || []
  ).length;
  const base = {
    path,
    fileSha256: sha256(text),
    bytes: Buffer.byteLength(text),
    mode: stat.mode & 0o777,
  };
  if (starts.length === 0 && ends.length === 0 && markerLike === 0) {
    return { ...base, status: text.length === 0 ? "empty" : "clean" };
  }
  if (starts.length !== 1 || ends.length !== 1 || markerLike !== 2) {
    return { ...base, status: "unmanaged", reason: "marker_count_or_shape" };
  }
  const leadingNewlines = Number(starts[0][1]);
  const startIndex = starts[0].index;
  const expected = globalManagedBlock(leadingNewlines);
  if (!text.startsWith(expected, startIndex)) {
    return { ...base, status: "unmanaged", reason: "managed_block_modified" };
  }
  const prefixStart = startIndex - leadingNewlines;
  if (
    prefixStart < 0 ||
    text.slice(prefixStart, startIndex) !== "\n".repeat(leadingNewlines)
  ) {
    return { ...base, status: "unmanaged", reason: "leading_newline_mismatch" };
  }
  return {
    ...base,
    status: "managed",
    leadingNewlines,
    blockSha256: sha256(expected),
  };
}

function inspectGlobalSkillLink(path) {
  const stat = lstatIfExists(path);
  if (!stat) return { path, status: "absent" };
  if (!stat.isSymbolicLink()) return { path, status: "unmanaged", reason: "not_symlink" };
  const rawTarget = readlinkSync(path);
  try {
    const target = realpathSync(path);
    return target === realpathSync(SKILL_DIR)
      ? { path, status: "managed", rawTarget, target }
      : { path, status: "unmanaged", rawTarget, target };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const normalized = rawTarget.split(sep).join("/");
    const looksManaged = normalized.endsWith(`/${SKILL_RELATIVE}`);
    return {
      path,
      status: looksManaged ? "broken-managed" : "broken-unmanaged",
      rawTarget,
      target: rawTarget,
    };
  }
}

export function codexGlobalStatus({ codexHome } = {}) {
  const paths = codexGlobalPaths(codexHome);
  const agentsFile = inspectGlobalAgents(paths.agentsPath);
  const skillLink = inspectGlobalSkillLink(paths.skillLink);
  return {
    codexHome: paths.codexHome,
    agentsFile,
    skillLink,
    enabled: agentsFile.status === "managed" && skillLink.status === "managed",
    scope: "new-codex-conversations-using-this-CODEX_HOME",
  };
}

function createManagedSkillLink(paths) {
  mkdirSync(paths.skillsDir, { recursive: true, mode: 0o700 });
  const stat = lstatIfExists(paths.skillsDir);
  if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) {
    throw managedError(`Skill 根不是真实目录：${paths.skillsDir}`);
  }
  if (lstatIfExists(paths.skillLink)) {
    throw managedError(`Skill 链接目标已存在，拒绝覆盖：${paths.skillLink}`);
  }
  symlinkSync(realpathSync(SKILL_DIR), paths.skillLink, process.platform === "win32" ? "junction" : "dir");
}

function managedProjectionState({ appendPath, skillLink }) {
  return {
    appendFile: inspectGlobalAgents(appendPath),
    skillLink: inspectGlobalSkillLink(skillLink),
  };
}

function managedProjectionEnabled(state) {
  return state.appendFile.status === "managed" && state.skillLink.status === "managed";
}

function enableManagedProjection(paths, before) {
  if (before.appendFile.status === "unmanaged") {
    throw managedError(
      `拒绝修改未托管或损坏的 ${paths.appendLabel} 托管标记：${before.appendFile.reason}`,
    );
  }
  if (
    before.skillLink.status === "unmanaged" ||
    before.skillLink.status === "broken-unmanaged"
  ) {
    throw managedError(`拒绝覆盖未托管的 Skill 路径：${paths.skillLink}`);
  }
  if (before.skillLink.status === "broken-managed") {
    throw managedError("检测到本机制断链；请先执行 repair，拒绝静默替换");
  }
  if (managedProjectionEnabled(before)) {
    return {
      changed: false,
      prechange: {
        agentsSha256: before.appendFile.fileSha256,
        agentsBytes: before.appendFile.bytes,
        blockSha256: before.appendFile.blockSha256,
        linkTarget: before.skillLink.target,
      },
    };
  }
  let original = null;
  let desired = null;
  if (before.appendFile.status !== "managed") {
    original = currentFileState(paths.appendPath);
    if (before.appendFile.status !== "absent" && original.hash !== before.appendFile.fileSha256) {
      throw managedError(`${paths.appendLabel} 在检查期间发生变化，拒绝写入`);
    }
    const text = original.exists ? original.bytes.toString("utf8") : "";
    const leadingNewlines = text.length === 0 ? 0 : text.endsWith("\n") ? 1 : 2;
    desired = `${text}${"\n".repeat(leadingNewlines)}${globalManagedBlock(leadingNewlines)}`;
  }

  let linkCreated = false;
  try {
    if (before.skillLink.status === "absent") {
      createManagedSkillLink(paths);
      linkCreated = true;
    }
    if (desired !== null) {
      mkdirSync(dirname(paths.appendPath), { recursive: true, mode: 0o700 });
      atomicReplaceFile(paths.appendPath, desired, original);
    }
  } catch (error) {
    if (linkCreated) {
      try {
        const linkStat = lstatIfExists(paths.skillLink);
        if (linkStat?.isSymbolicLink()) unlinkSync(paths.skillLink);
      } catch {
        // 保留原始失败；重试 status 或 rollback 会报告残留托管对象。
      }
    }
    throw error;
  }

  const after = managedProjectionState(paths);
  return {
    changed: true,
    prechange: {
      agentsExisted: original ? original.exists : true,
      agentsSha256: original ? (original.exists ? original.hash : null) : before.appendFile.fileSha256,
      agentsBytes: original
        ? (original.exists ? original.bytes.length : 0)
        : before.appendFile.bytes,
      agentsMode: original ? (original.exists ? original.mode : null) : before.appendFile.mode,
      blockSha256: after.appendFile.blockSha256,
      linkTarget: after.skillLink.target,
    },
  };
}

function repairManagedProjection(paths, before) {
  if (before.appendFile.status !== "managed") {
    throw managedError(
      `托管 ${paths.appendLabel} 标记不存在或损坏；repair 不负责新建或猜测归属`,
    );
  }
  if (before.skillLink.status === "managed") {
    return { changed: false, repaired: false, previousTarget: null };
  }
  if (!["absent", "broken-managed"].includes(before.skillLink.status)) {
    throw managedError(`拒绝修复未托管或指向其他目标的 Skill 链接：${paths.skillLink}`);
  }
  const previousTarget =
    before.skillLink.status === "broken-managed" ? before.skillLink.rawTarget : null;
  const tempLink = join(
    paths.skillsDir,
    `.value-gated-activation-link-${process.pid}-${randomBytes(6).toString("hex")}.tmp`,
  );
  try {
    mkdirSync(paths.skillsDir, { recursive: true, mode: 0o700 });
    const skillsStat = lstatIfExists(paths.skillsDir);
    if (!skillsStat || skillsStat.isSymbolicLink() || !skillsStat.isDirectory()) {
      throw managedError(`Skill 根不是真实目录：${paths.skillsDir}`);
    }
    symlinkSync(realpathSync(SKILL_DIR), tempLink, process.platform === "win32" ? "junction" : "dir");
    // 先创建新链接再原子替换旧链接；创建失败时旧断链保持原位。
    renameSync(tempLink, paths.skillLink);
    fsyncDirectory(paths.skillsDir);
  } catch (error) {
    try {
      if (lstatIfExists(tempLink)) unlinkSync(tempLink);
    } catch {
      // 旧链接未被替换时不覆盖原始错误。
    }
    throw error;
  }
  return {
    changed: true,
    repaired: true,
    previousTarget,
  };
}

function disableManagedProjection(paths, before) {
  if (before.appendFile.status === "unmanaged") {
    throw managedError(
      `拒绝修改未托管或损坏的 ${paths.appendLabel} 托管标记：${before.appendFile.reason}`,
    );
  }
  if (
    before.skillLink.status === "unmanaged" ||
    before.skillLink.status === "broken-unmanaged"
  ) {
    throw managedError(`拒绝删除未托管的 Skill 路径：${paths.skillLink}`);
  }

  let originalText = null;
  let removedBlock = false;
  if (before.appendFile.status === "managed") {
    const original = currentFileState(paths.appendPath);
    originalText = original.bytes.toString("utf8");
    const leadingNewlines = before.appendFile.leadingNewlines;
    const expected = globalManagedBlock(leadingNewlines);
    const marker = `${globalBlockStart(leadingNewlines)}\n`;
    const markerIndex = originalText.indexOf(marker);
    const prefixEnd = markerIndex - leadingNewlines;
    const nextText = `${originalText.slice(0, prefixEnd)}${originalText.slice(markerIndex + expected.length)}`;
    atomicReplaceFile(paths.appendPath, nextText, original);
    removedBlock = true;
  }

  let removedLink = false;
  if (["managed", "broken-managed"].includes(before.skillLink.status)) {
    const linkStat = lstatIfExists(paths.skillLink);
    if (!linkStat?.isSymbolicLink()) {
      throw managedError("Skill 链接在禁用前发生变化，拒绝继续删除");
    }
    try {
      unlinkSync(paths.skillLink);
      removedLink = true;
    } catch (error) {
      if (removedBlock) {
        try {
          const restored = currentFileState(paths.appendPath);
          atomicReplaceFile(paths.appendPath, originalText, restored);
        } catch {
          // 恢复失败时由调用方以 status/rollback 继续收敛，不伪造全部回滚成功。
        }
      }
      throw error;
    }
  }

  return {
    changed: removedBlock || removedLink,
    removed: { managedBlock: removedBlock, skillLink: removedLink },
  };
}

export function codexGlobalEnable({ codexHome } = {}) {
  const paths = codexGlobalPaths(codexHome);
  const before = codexGlobalStatus({ codexHome: paths.codexHome });
  const outcome = enableManagedProjection(
    { ...paths, appendPath: paths.agentsPath, appendLabel: "AGENTS.md" },
    {
      appendFile: before.agentsFile,
      skillLink: before.skillLink,
    },
  );
  return {
    ...outcome,
    status: codexGlobalStatus({ codexHome: paths.codexHome }),
  };
}

export function codexGlobalRepair({ codexHome } = {}) {
  const paths = codexGlobalPaths(codexHome);
  const before = codexGlobalStatus({ codexHome: paths.codexHome });
  const outcome = repairManagedProjection(
    { ...paths, appendPath: paths.agentsPath, appendLabel: "AGENTS.md" },
    { appendFile: before.agentsFile, skillLink: before.skillLink },
  );
  return { ...outcome, status: codexGlobalStatus({ codexHome: paths.codexHome }) };
}

export function codexGlobalDisable({ codexHome } = {}) {
  const paths = codexGlobalPaths(codexHome);
  const before = codexGlobalStatus({ codexHome: paths.codexHome });
  const outcome = disableManagedProjection(
    { ...paths, appendPath: paths.agentsPath, appendLabel: "AGENTS.md" },
    { appendFile: before.agentsFile, skillLink: before.skillLink },
  );
  return { ...outcome, status: codexGlobalStatus({ codexHome: paths.codexHome }) };
}

export function codexGlobalRollback({ codexHome } = {}) {
  const result = codexGlobalDisable({ codexHome });
  return { ...result, action: "rollback" };
}

const OMP_PROFILE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

function ompProfilePaths({ home, profile, agentDir } = {}) {
  let resolvedAgentDir;
  let resolvedHome = null;
  let resolvedProfile = null;
  if (typeof agentDir === "string" && agentDir.trim()) {
    if (home !== undefined || profile !== undefined) {
      throw new Error("--agent-dir 不能与 --home/--profile 同时使用");
    }
    const candidate = resolve(agentDir);
    const stat = lstatIfExists(candidate);
    if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) {
      throw managedError(`显式 --agent-dir 必须是已存在的真实目录（非符号链接）：${candidate}`);
    }
    resolvedAgentDir = realpathSync(candidate);
  } else {
    if (typeof home !== "string" || !home.trim()) {
      throw new Error("omp-profile 需要 --home <隔离临时 HOME> 与 --profile <name>，或显式 --agent-dir <path>");
    }
    const profileName = typeof profile === "string" ? profile.trim() : "";
    if (!OMP_PROFILE_NAME_RE.test(profileName)) {
      throw new Error("--profile 必须是 1-64 位字母、数字、点、下划线或连字符");
    }
    resolvedHome = assertIsolatedHome(home);
    resolvedProfile = profileName;
    assertSafeDirectories(resolvedHome, [
      ".omp",
      ".omp/profiles",
      `.omp/profiles/${profileName}`,
      `.omp/profiles/${profileName}/agent`,
      `.omp/profiles/${profileName}/agent/skills`,
    ]);
    resolvedAgentDir = join(resolvedHome, ".omp", "profiles", profileName, "agent");
  }
  const skillsDir = join(resolvedAgentDir, "skills");
  return {
    home: resolvedHome,
    profile: resolvedProfile,
    agentDir: resolvedAgentDir,
    appendPath: join(resolvedAgentDir, "APPEND_SYSTEM.md"),
    appendLabel: "APPEND_SYSTEM.md",
    skillsDir,
    skillLink: join(skillsDir, PROFILE_NAME),
  };
}

function ompStatusForPaths(paths) {
  const state = managedProjectionState(paths);
  return {
    agentDir: paths.agentDir,
    appendFile: state.appendFile,
    skillLink: state.skillLink,
    enabled: managedProjectionEnabled(state),
    scope: "new-omp-sessions-using-this-profile-agent-dir",
  };
}

export function ompProfileStatus({ home, profile, agentDir } = {}) {
  return ompStatusForPaths(ompProfilePaths({ home, profile, agentDir }));
}

export function ompProfileEnable({ home, profile, agentDir } = {}) {
  const paths = ompProfilePaths({ home, profile, agentDir });
  const before = ompStatusForPaths(paths);
  const outcome = enableManagedProjection(paths, {
    appendFile: before.appendFile,
    skillLink: before.skillLink,
  });
  return {
    ...outcome,
    status: ompStatusForPaths(paths),
  };
}

export function ompProfileRepair({ home, profile, agentDir } = {}) {
  const paths = ompProfilePaths({ home, profile, agentDir });
  const before = ompStatusForPaths(paths);
  const outcome = repairManagedProjection(paths, {
    appendFile: before.appendFile,
    skillLink: before.skillLink,
  });
  return { ...outcome, status: ompStatusForPaths(paths) };
}

export function ompProfileDisable({ home, profile, agentDir } = {}) {
  const paths = ompProfilePaths({ home, profile, agentDir });
  const before = ompStatusForPaths(paths);
  const outcome = disableManagedProjection(paths, {
    appendFile: before.appendFile,
    skillLink: before.skillLink,
  });
  return { ...outcome, status: ompStatusForPaths(paths) };
}

export function ompProfileRollback({ home, profile, agentDir } = {}) {
  const result = ompProfileDisable({ home, profile, agentDir });
  return { ...result, action: "rollback" };
}

export function projectVersionInfo() {
  const version = readFileSync(VERSION_FILE, "utf8").trim();
  const compatibility = JSON.parse(readFileSync(COMPATIBILITY_FILE, "utf8"));
  return { version, compatibility };
}

function isolatedEnvironment(home) {
  const paths = codexPaths(home);
  const dirs = {
    config: join(paths.home, ".config"),
    cache: join(paths.home, ".cache"),
    data: join(paths.home, ".local", "share"),
    state: join(paths.home, ".local", "state"),
    temp: join(paths.home, "tmp"),
  };
  assertSafeDirectories(paths.home, [
    ".config",
    ".cache",
    ".local",
    ".local/share",
    ".local/state",
    "tmp",
  ]);
  for (const path of Object.values(dirs)) mkdirSync(path, { recursive: true, mode: 0o700 });
  return {
    ...paths,
    env: {
      ...process.env,
      HOME: paths.home,
      CODEX_HOME: paths.codexHome,
      XDG_CONFIG_HOME: dirs.config,
      XDG_CACHE_HOME: dirs.cache,
      XDG_DATA_HOME: dirs.data,
      XDG_STATE_HOME: dirs.state,
      TMPDIR: dirs.temp,
    },
  };
}

export function launchCodex({ home, args, cwd = process.cwd(), timeoutMs = 120_000 } = {}) {
  if (!Array.isArray(args) || args.length === 0) throw new Error("codex launch 需要 `--` 后的真实 Codex 参数");
  const isolated = isolatedEnvironment(home);
  const enabled =
    inspectProfile(isolated.profile).status === "managed" &&
    inspectSkillLink(isolated.skillLink).status === "managed";
  const codexArgs = enabled ? ["-p", PROFILE_NAME, ...args] : args;
  const result = spawnSync("codex", codexArgs, {
    cwd,
    env: isolated.env,
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 32 * 1024 * 1024,
    shell: false,
  });
  if (result.error) throw result.error;
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    enabled,
  };
}

export function composeFallback({ userMessage, role = "system" } = {}) {
  if (!["system", "developer"].includes(role)) throw new Error("role 只能是 system 或 developer");
  if (typeof userMessage !== "string" || userMessage.length === 0) {
    throw new Error("userMessage 必须是非空字符串，并保持原文不裁剪");
  }
  const skill = readFileSync(join(ROOT, SKILL_FILE_RELATIVE), "utf8");
  const reference = readFileSync(join(ROOT, REFERENCE_RELATIVE), "utf8");
  return {
    schema: "value-gated-activation.fallback-request/v1",
    messages: [
      {
        role,
        content:
          `<value-gated-activation-core source="${SKILL_FILE_RELATIVE}">\n${skill}\n</value-gated-activation-core>\n` +
          `<value-gated-activation-reference source="${REFERENCE_RELATIVE}">\n${reference}\n</value-gated-activation-reference>`,
      },
      { role: "user", content: userMessage },
    ],
    sources: [SKILL_FILE_RELATIVE, REFERENCE_RELATIVE],
    runtime: "not_run",
  };
}

function parseOptions(args) {
  const options = { rest: [] };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--") {
      options.rest = args.slice(index + 1);
      break;
    }
    if (!arg.startsWith("--")) throw new Error(`未知位置参数：${arg}`);
    const key = arg.slice(2);
    const value = args[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`${arg} 缺少值`);
    options[key] = value;
    index += 1;
  }
  return options;
}

function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function main(argv) {
  try {
    const [command, action, ...rest] = argv;
    if (command === "matrix") {
      printJson(JSON.parse(readFileSync(CAPABILITY_MATRIX, "utf8")));
      return 0;
    }
    if (command === "version") {
      printJson(projectVersionInfo());
      return 0;
    }
    if (command === "codex") {
      const options = parseOptions(rest);
      if (action === "launch") {
        const result = launchCodex({ home: options.home, args: options.rest });
        process.stdout.write(result.stdout);
        process.stderr.write(result.stderr);
        return result.status;
      }
      const actions = {
        status: codexStatus,
        enable: codexEnable,
        disable: codexDisable,
        rollback: codexRollback,
      };
      if (!actions[action]) throw new Error("codex 动作必须是 status、enable、disable、rollback 或 launch");
      printJson(actions[action]({ home: options.home }));
      return 0;
    }
    if (command === "codex-global") {
      const options = parseOptions(rest);
      const codexHome = options["codex-home"];
      const actions = {
        status: codexGlobalStatus,
        install: codexGlobalEnable,
        enable: codexGlobalEnable,
        repair: codexGlobalRepair,
        disable: codexGlobalDisable,
        rollback: codexGlobalRollback,
      };
      if (!actions[action]) {
        throw new Error("codex-global 动作必须是 status、install、enable、repair、disable 或 rollback");
      }
      printJson(actions[action]({ codexHome }));
      return 0;
    }
    if (command === "omp-profile") {
      const options = parseOptions(rest);
      const actions = {
        status: ompProfileStatus,
        install: ompProfileEnable,
        enable: ompProfileEnable,
        repair: ompProfileRepair,
        disable: ompProfileDisable,
        rollback: ompProfileRollback,
      };
      if (!actions[action]) {
        throw new Error("omp-profile 动作必须是 status、install、enable、repair、disable 或 rollback");
      }
      printJson(
        actions[action]({
          home: options.home,
          profile: options.profile,
          agentDir: options["agent-dir"],
        }),
      );
      return 0;
    }
    if (command === "fallback" && action === "compose") {
      const options = parseOptions(rest);
      if (!options.input) throw new Error("fallback compose 需要 --input <json-file|->");
      const input = options.input === "-" ? readFileSync(0, "utf8") : readFileSync(options.input, "utf8");
      printJson(composeFallback({ userMessage: JSON.parse(input).userMessage, role: options.role }));
      return 0;
    }
    if (command === "fallback" && action === "status") {
      printJson({
        state: "stateless",
        enabledBy: "caller sends messages from fallback compose instead of the original request",
        disable: "stop calling fallback compose and send the original user message",
        rollback: "discard the generated envelope; no persistent state exists",
      });
      return 0;
    }
    throw new Error(
      "用法：version | matrix | codex <status|enable|disable|rollback|launch> | codex-global <status|install|enable|repair|disable|rollback> [--codex-home <path>] | omp-profile <status|install|enable|repair|disable|rollback> [--home <isolated-home> --profile <name> | --agent-dir <path>] | fallback <compose|status>",
    );
  } catch (error) {
    process.stderr.write(`${JSON.stringify({ ok: false, code: error.code ?? "adapter-error", message: error.message })}\n`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2));
}
