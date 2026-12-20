import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const BOUNDARY_SCRIPT = join(ROOT, "scripts/check-repo-boundary.mjs");
const BILINGUAL_SCRIPT = join(ROOT, "scripts/check-bilingual-docs.mjs");

function run(script, root) {
  return spawnSync(process.execPath, [script, "--root", root], {
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 16 * 1024 * 1024,
  });
}

function makeTemp(t) {
  const root = mkdtempSync(join(tmpdir(), "repo-hygiene-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function writePair(root, enRelative, zhRelative, command = "node scripts/example.mjs") {
  const enPath = join(root, enRelative);
  const zhPath = join(root, zhRelative);
  mkdirSync(dirnameSafe(enPath), { recursive: true });
  mkdirSync(dirnameSafe(zhPath), { recursive: true });
  const enBase = enRelative.split("/").pop();
  const zhBase = zhRelative.split("/").pop();
  const enSwitch = enRelative === zhRelative ? "[English](#english) | [简体中文](#简体中文)" : `[简体中文](${zhBase})`;
  const zhSwitch = enRelative === zhRelative ? enSwitch : `[English](${enBase})`;
  const en = `# Title\n\n${enSwitch}\n\n## Usage\n\n\`\`\`bash\n${command}\n\`\`\`\n\n[Self](${enBase})\n`;
  const zh = `# 标题\n\n${zhSwitch}\n\n## 使用\n\n\`\`\`bash\n${command}\n\`\`\`\n\n[Self](${zhBase})\n`;
  writeFileSync(enPath, en);
  writeFileSync(zhPath, zh);
}

function dirnameSafe(path) {
  return path.slice(0, path.lastIndexOf("/"));
}

function buildValidBilingualRepo(root) {
  const pairs = [
    ["README.md", "README.zh-CN.md"],
    ["CHANGELOG.md", "CHANGELOG.md"],
    ["SECURITY.md", "SECURITY.zh-CN.md"],
    ["CONTRIBUTING.md", "CONTRIBUTING.zh-CN.md"],
    ["docs/maintenance.md", "docs/maintenance.zh-CN.md"],
    ["docs/evidence-envelope.md", "docs/evidence-envelope.zh-CN.md"],
    ["docs/model-evidence.md", "docs/model-evidence.zh-CN.md"],
  ];
  for (const [enRelative, zhRelative] of pairs) {
    writePair(root, enRelative, zhRelative);
  }
}

test("当前公开仓库通过边界与双语文档同步检查", () => {
  const boundary = run(BOUNDARY_SCRIPT, ROOT);
  assert.equal(boundary.status, 0, boundary.stdout || boundary.stderr);
  const boundaryJson = JSON.parse(boundary.stdout);
  assert.equal(boundaryJson.ok, true);
  assert.ok(boundaryJson.filesScanned > 10);

  const bilingual = run(BILINGUAL_SCRIPT, ROOT);
  assert.equal(bilingual.status, 0, bilingual.stdout || bilingual.stderr);
  const bilingualJson = JSON.parse(bilingual.stdout);
  assert.equal(bilingualJson.ok, true);
});

test("边界扫描拒绝个人路径、秘密值、外部链接、外部比较文案、内部路径和坏软链", (t) => {
  const root = makeTemp(t);
  const badLine = [
    `path ${["/Users/", "sample/private.txt"].join("")}`,
    `value ${["ghp_", "1234567890abcdef"].join("")}`,
    `link ${["https://", "github.com/", "other/tool"].join("")}`,
    `text ${["竞", "品"].join("")}`,
    `internal ${["skill-share/", "state/tasks/x.json"].join("")}`,
  ].join(" ");
  writeFileSync(join(root, "leak.md"), badLine);
  mkdirSync(join(root, "state", "tasks"), { recursive: true });
  writeFileSync(join(root, "state", "tasks", "entry.json"), "{}\n");
  const outside = makeTemp(t);
  writeFileSync(join(outside, "target.txt"), "outside\n");
  symlinkSync(join(outside, "target.txt"), join(root, "absolute-link"));
  symlinkSync("missing.txt", join(root, "broken-link"));

  const result = run(BOUNDARY_SCRIPT, root);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.ok, false);
  const rules = new Set(parsed.violations.map((item) => item.rule));
  for (const rule of [
    "personal-absolute-path",
    "secret-like-value",
    "external-reference-link",
    "external-research-or-comparison",
    "internal-state-path",
    "internal-state-or-secret-file",
    "absolute-symlink",
    "broken-symlink",
  ]) {
    assert.ok(rules.has(rule), `missing rule ${rule}`);
  }
});

test("双语同步检查拒绝缺失切换、结构不一致、命令漂移和断链", (t) => {
  const root = makeTemp(t);
  buildValidBilingualRepo(root);
  assert.equal(run(BILINGUAL_SCRIPT, root).status, 0);

  const readmePath = join(root, "README.md");
  const zhPath = join(root, "README.zh-CN.md");
  writeFileSync(
    readmePath,
    "# Title\n\n[简体中文](README.zh-CN.md)\n\n## Extra\n\n## Usage\n\n```bash\nnode different.mjs\n```\n\n[Missing](docs/missing.md)\n",
  );
  writeFileSync(
    zhPath,
    "# 标题\n\n[English](README.zh-CN.md)\n\n## 使用\n\n```bash\nnode scripts/example.mjs\n```\n\n[Self](README.zh-CN.md)\n",
  );
  const result = run(BILINGUAL_SCRIPT, root);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  const rules = new Set(parsed.violations.map((item) => item.rule));
  for (const rule of [
    "missing-language-switch",
    "heading-outline-mismatch",
    "code-block-mismatch",
    "broken-local-link",
  ]) {
    assert.ok(rules.has(rule), `missing rule ${rule}`);
  }
});
