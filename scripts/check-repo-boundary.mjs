#!/usr/bin/env node
/**
 * 公开仓库边界扫描：拒绝个人绝对路径、秘密值、内部状态/台账路径、
 * 外部项目链接与外部研究/比较文案，并检查仓库内符号链接归属。
 */
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DEFAULT_ROOT = fileURLToPath(new URL("..", import.meta.url));
const SKIP_DIRS = new Set([".git", "node_modules"]);
const ALLOWED_URL_PREFIXES = [
  "https://github.com/singlefor/10k-skill",
  "https://json-schema.org/",
];
const INTERNAL_PATH_FILE_RE =
  /(?:^|\/)(?:state|ledger|backups|tasks)(?:\/|$)|(?:^|\/)(?:task-registry\.json|TASK_INDEX\.md|\.env(?:\.[^/]+)?|credentials[^/]*\.json|id_rsa|[^/]+\.(?:pem|key|p12))$/i;
const INTERNAL_PATH_TEXT_RE =
  /(?:\.codex\/skill-share|skill-share\/(?:state|docs\/planning\/evidence|domains\/_draft))(?:\/|\b)/;
const PERSONAL_PATH_RE =
  /(?:^|[^A-Za-z0-9._-])\/(?:Users|home)\/[^/\s"'`<>)]+\/|[A-Za-z]:\\Users\\[^\\\s]+\\/;
const SECRET_RES = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\bBearer\s+[A-Za-z0-9._~+/-]{12,}\b/i,
  /\bsk-[A-Za-z0-9_-]{12,}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{12,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{12,}\b/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/,
  /\bAKIA[0-9A-Z]{12,}\b/,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
];
// 使用 Unicode 转义避免扫描器命中自身源码；规则针对公开文档中的外部比较叙事。
const EXTERNAL_PHRASE_RE = new RegExp(
  [
    /(?:\u7ade\u54c1|\u5bf9\u6807|\u501f\u9274)/.source,
    /(?:\u53d7.{0,12}\u542f\u53d1)/.source,
    /(?:\u53c2\u8003(?:了)?(?:其他|别的|外部)(?:工具|项目|产品|Skill))/.source,
    /(?:\u5916\u90e8(?:工具|项目|产品)(?:调研|研究|分析))/.source,
    /(?:comp(?:etitor|eting product))/.source,
    /(?:benchmark(?:ed)? against)/.source,
    /(?:inspir(?:ed)? by)/.source,
    /(?:learn(?:ed)? from)/.source,
    /(?:referenc(?:e) implementation)/.source,
  ].join("|"),
  "i",
);
const URL_RE = /https?:\/\/[^\s)>"'`]+/g;

function toPosix(path) {
  return path.split(sep).join("/");
}

function walk(root, current = root, files = [], symlinks = []) {
  for (const name of readdirSync(current).sort()) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(current, name);
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) {
      symlinks.push(path);
    } else if (stat.isDirectory()) {
      walk(root, path, files, symlinks);
    } else if (stat.isFile()) {
      files.push(path);
    }
  }
  return { files, symlinks };
}

function isBinary(buffer) {
  return buffer.includes(0);
}

function isAllowedUrl(url) {
  return ALLOWED_URL_PREFIXES.some((prefix) => url.startsWith(prefix));
}

export function scanRepository(rootInput = DEFAULT_ROOT) {
  const root = resolve(rootInput);
  realpathSync(root);
  const { files, symlinks } = walk(root);
  const violations = [];
  let filesScanned = 0;
  let symlinksChecked = 0;

  for (const link of symlinks) {
    symlinksChecked += 1;
    const relativePath = toPosix(relative(root, link));
    const target = readlinkSync(link);
    if (isAbsolute(target)) {
      violations.push({
        rule: "absolute-symlink",
        path: relativePath,
        detail: "Repository symlinks must not use absolute personal paths",
      });
      continue;
    }
    const resolvedTarget = resolve(dirname(link), target);
    if (!existsSync(resolvedTarget)) {
      violations.push({
        rule: "broken-symlink",
        path: relativePath,
        detail: "Relative symlink target does not exist",
      });
    } else if (
      relative(root, resolvedTarget) === ".." ||
      relative(root, resolvedTarget).startsWith(`..${sep}`) ||
      isAbsolute(relative(root, resolvedTarget))
    ) {
      violations.push({
        rule: "symlink-outside-repository",
        path: relativePath,
        detail: "Relative symlink resolves outside the repository",
      });
    }
  }

  for (const file of files) {
    const relativePath = toPosix(relative(root, file));
    if (INTERNAL_PATH_FILE_RE.test(relativePath)) {
      violations.push({
        rule: "internal-state-or-secret-file",
        path: relativePath,
        detail: "Internal state, ledger, credential, or key-like files are not public repository content",
      });
    }
    const buffer = readFileSync(file);
    if (buffer.length > 2 * 1024 * 1024 || isBinary(buffer)) continue;
    filesScanned += 1;
    const lines = buffer.toString("utf8").split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const lineNumber = index + 1;
      if (PERSONAL_PATH_RE.test(line)) {
        violations.push({
          rule: "personal-absolute-path",
          path: relativePath,
          line: lineNumber,
          detail: "Line contains a personal absolute path; use a placeholder or relative path",
        });
      }
      if (SECRET_RES.some((pattern) => pattern.test(line))) {
        violations.push({
          rule: "secret-like-value",
          path: relativePath,
          line: lineNumber,
          detail: "Line contains a secret-like value; redact it before committing",
        });
      }
      if (INTERNAL_PATH_TEXT_RE.test(line)) {
        violations.push({
          rule: "internal-state-path",
          path: relativePath,
          line: lineNumber,
          detail: "Line references internal state, ledger, or private evidence paths",
        });
      }
      if (EXTERNAL_PHRASE_RE.test(line)) {
        violations.push({
          rule: "external-research-or-comparison",
          path: relativePath,
          line: lineNumber,
          detail: "Line contains outside-product comparison or research framing",
        });
      }
      for (const match of line.matchAll(URL_RE)) {
        const url = match[0].replace(/[.,;:]+$/, "");
        if (!isAllowedUrl(url)) {
          violations.push({
            rule: "external-reference-link",
            path: relativePath,
            line: lineNumber,
            detail: "Line links to an external project or research URL",
          });
        }
      }
    }
  }

  return {
    ok: violations.length === 0,
    root,
    filesScanned,
    symlinksChecked,
    violations,
  };
}

function parseRoot(argv) {
  let root = DEFAULT_ROOT;
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--root" && argv[index + 1]) {
      root = argv[index + 1];
      index += 1;
    } else {
      throw new Error("usage: node scripts/check-repo-boundary.mjs [--root <repo>]");
    }
  }
  return root;
}

function main(argv) {
  try {
    const result = scanRepository(parseRoot(argv));
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return result.ok ? 0 : 1;
  } catch (error) {
    process.stdout.write(
      `${JSON.stringify({ ok: false, errors: [error.message] }, null, 2)}\n`,
    );
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2));
}
