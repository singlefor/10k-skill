#!/usr/bin/env node
/**
 * 双语文档同步检查：成对文件必须存在、互相切换、首屏结构一致，
 * 代码块中的实际命令一致，且所有本地 Markdown 链接可解析。
 */
import { existsSync, readFileSync, readdirSync, lstatSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DEFAULT_ROOT = fileURLToPath(new URL("..", import.meta.url));
const PAIRS = [
  ["README.md", "README.zh-CN.md"],
  ["CHANGELOG.md", "CHANGELOG.md"],
  ["SECURITY.md", "SECURITY.zh-CN.md"],
  ["CONTRIBUTING.md", "CONTRIBUTING.zh-CN.md"],
  ["docs/maintenance.md", "docs/maintenance.zh-CN.md"],
  ["docs/evidence-envelope.md", "docs/evidence-envelope.zh-CN.md"],
  ["docs/model-evidence.md", "docs/model-evidence.zh-CN.md"],
];
const LINK_RE = /\[[^\]]+\]\(([^)]+)\)/g;
const FENCE_RE = /```([^\n]*)\n([\s\S]*?)```/g;
const SKIP_DIRS = new Set([".git", "node_modules"]);

function toPosix(path) {
  return path.split(sep).join("/");
}

function stripFences(markdown) {
  return markdown.replace(FENCE_RE, "");
}

function extractCodeBlocks(markdown) {
  return [...markdown.matchAll(FENCE_RE)].map((match) =>
    match[2]
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter((line) => line.trim() !== "" && !line.trim().startsWith("#"))
      .join("\n"),
  );
}

function extractHeadingOutline(markdown) {
  const body = stripFences(markdown);
  return [...body.matchAll(/^(#{1,6})\s+/gm)].map((match) => match[1].length);
}

function extractLinks(markdown, filePath, root) {
  const body = stripFences(markdown);
  const links = [];
  for (const match of body.matchAll(LINK_RE)) {
    const raw = match[1].trim();
    if (/^(?:https?:|mailto:|#)/i.test(raw)) continue;
    const targetNoAnchor = raw.split("#")[0];
    if (!targetNoAnchor) continue;
    const absolute = resolve(dirname(filePath), targetNoAnchor);
    links.push({
      raw,
      absolute,
      exists: existsSync(absolute),
      canonical: toPosix(relative(root, absolute)).replace(/\.zh-CN\.md$/, ".md"),
    });
  }
  return links;
}

function walkMarkdown(root, current = root, files = []) {
  for (const name of readdirSync(current).sort()) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(current, name);
    const stat = lstatSync(path);
    if (stat.isDirectory()) walkMarkdown(root, path, files);
    else if (stat.isFile() && name.endsWith(".md")) files.push(path);
  }
  return files;
}

function sameSet(left, right) {
  return left.size === right.size && [...left].every((item) => right.has(item));
}

export function checkBilingualDocs(rootInput = DEFAULT_ROOT) {
  const root = resolve(rootInput);
  const violations = [];
  let pairsChecked = 0;
  let markdownFilesChecked = 0;

  for (const [enRelative, zhRelative] of PAIRS) {
    const enPath = join(root, enRelative);
    const zhPath = join(root, zhRelative);
    if (!existsSync(enPath) || !existsSync(zhPath)) {
      violations.push({
        rule: "missing-bilingual-pair",
        path: enRelative === zhRelative ? enRelative : `${enRelative} <-> ${zhRelative}`,
        detail: "Both language entry files must exist",
      });
      continue;
    }
    pairsChecked += 1;
    const en = readFileSync(enPath, "utf8");
    const zh = readFileSync(zhPath, "utf8");
    if (enRelative === zhRelative) {
      if (!en.includes("[English](#english)") || !en.includes("[简体中文](#简体中文)")) {
        violations.push({
          rule: "missing-language-switch",
          path: enRelative,
          detail: "Single-file bilingual document must expose English and Simplified Chinese anchors",
        });
      }
      continue;
    }
    const enLinks = extractLinks(en, enPath, root);
    const zhLinks = extractLinks(zh, zhPath, root);
    if (!enLinks.some((link) => link.absolute === zhPath)) {
      violations.push({
        rule: "missing-language-switch",
        path: enRelative,
        detail: "English document must link to its Simplified Chinese counterpart",
      });
    }
    if (!zhLinks.some((link) => link.absolute === enPath)) {
      violations.push({
        rule: "missing-language-switch",
        path: zhRelative,
        detail: "Simplified Chinese document must link to its English counterpart",
      });
    }
    const enOutline = extractHeadingOutline(en);
    const zhOutline = extractHeadingOutline(zh);
    if (
      enOutline.length !== zhOutline.length ||
      enOutline.some((level, index) => level !== zhOutline[index])
    ) {
      violations.push({
        rule: "heading-outline-mismatch",
        path: `${enRelative} <-> ${zhRelative}`,
        detail: "Paired documents must keep the same heading depth outline",
      });
    }
    const enCode = extractCodeBlocks(en);
    const zhCode = extractCodeBlocks(zh);
    if (
      enCode.length !== zhCode.length ||
      enCode.some((block, index) => block !== zhCode[index])
    ) {
      violations.push({
        rule: "code-block-mismatch",
        path: `${enRelative} <-> ${zhRelative}`,
        detail: "Executable code blocks must stay identical across both languages",
      });
    }
    const enTargets = new Set(enLinks.filter((link) => link.exists).map((link) => link.canonical));
    const zhTargets = new Set(zhLinks.filter((link) => link.exists).map((link) => link.canonical));
    if (!sameSet(enTargets, zhTargets)) {
      violations.push({
        rule: "local-link-target-mismatch",
        path: `${enRelative} <-> ${zhRelative}`,
        detail: "Paired documents must reference the same canonical local targets",
      });
    }
  }

  for (const markdownPath of walkMarkdown(root)) {
    markdownFilesChecked += 1;
    const relativePath = toPosix(relative(root, markdownPath));
    const markdown = readFileSync(markdownPath, "utf8");
    for (const link of extractLinks(markdown, markdownPath, root)) {
      if (!link.exists) {
        violations.push({
          rule: "broken-local-link",
          path: relativePath,
          detail: `Local link target does not exist: ${link.raw}`,
        });
      }
    }
  }

  return {
    ok: violations.length === 0,
    root,
    pairsChecked,
    markdownFilesChecked,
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
      throw new Error("usage: node scripts/check-bilingual-docs.mjs [--root <repo>]");
    }
  }
  return root;
}

function main(argv) {
  try {
    const result = checkBilingualDocs(parseRoot(argv));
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
