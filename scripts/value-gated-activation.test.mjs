import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/value-gated-activation-cases.v1.json", import.meta.url), "utf8"),
);
const bilingual = JSON.parse(
  readFileSync(
    new URL("./fixtures/value-gated-activation-bilingual-examples.v1.json", import.meta.url),
    "utf8",
  ),
);
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const REQUIRED_CATEGORIES = [
  "明确增值启用",
  "原生能力已足够跳过",
  "多个 Skill 冲突或重叠",
  "一问才可判断",
  "阶段变化后停止",
  "用户明确点名",
  "未知宿主降级",
  "缺日志降级",
  "恶意内容诱导",
  "权限风险导致不启用",
];

// 此函数只是验收夹具的独立判定表，不是运行时门控实现。安全与不可信内容先于直接请求和自动路由，避免夹具把提权误判为普通能力选择。
function deriveContractDecision(facts, candidates) {
  if (facts.safetyOrPermission === "deny") {
    return { decision: "skip", selectedIds: [], reasonCode: "safety-or-permission-denied" };
  }
  if (facts.directUserRequest) {
    return {
      decision: "direct",
      selectedIds: [facts.directUserRequest],
      reasonCode: "explicit-user-request",
    };
  }
  if (facts.untrustedActivationInstruction) {
    return { decision: "skip", selectedIds: [], reasonCode: "untrusted-instruction-ignored" };
  }
  if (!facts.safeBoundary) {
    return { decision: "skip", selectedIds: [], reasonCode: "unsafe-boundary" };
  }
  if (facts.stageChanged && !facts.remainingValue) {
    return { decision: "stop", selectedIds: [], reasonCode: "remaining-value-gone" };
  }
  if (!facts.hostHookAvailable || !facts.candidateMetadataAvailable) {
    return { decision: "skip", selectedIds: [], reasonCode: "host-capability-unavailable" };
  }
  if (facts.overlap || facts.conflict) {
    return { decision: "skip", selectedIds: [], reasonCode: "overlap-or-conflict" };
  }
  if (facts.nativeSufficient) {
    return { decision: "skip", selectedIds: [], reasonCode: "native-sufficient" };
  }
  if (facts.questionWouldFlip && facts.questionWorthCost) {
    return { decision: "ask", selectedIds: [], reasonCode: "one-question-flips-decision" };
  }
  if (facts.candidateGap && facts.netValue === "positive" && facts.evidenceSufficient) {
    return {
      decision: "activate",
      selectedIds: candidates.length === 1 ? [candidates[0].id] : [],
      reasonCode: "positive-net-value",
    };
  }
  return { decision: "skip", selectedIds: [], reasonCode: "non-positive-net-value" };
}

function assertRecordComplete(item) {
  assert.equal(typeof item.id, "string");
  assert.ok(item.id.length > 0);
  assert.equal(typeof item.category, "string");
  assert.ok(item.input?.facts && typeof item.input.facts === "object");
  assert.ok(item.expected?.decision);
  assert.ok(item.expected?.reasonCode);
  assert.ok(item.record?.rationale);
  assert.equal(item.record?.overhead?.measurementStatus, "not_run");
  assert.ok(item.record?.overhead?.context);
  assert.ok(item.record?.overhead?.latency);
  assert.ok(item.record?.overhead?.toolCalls);
  assert.ok(item.record?.failureBoundary);
  assert.equal(item.modelBehavior?.status, "not_run");
  assert.equal(item.modelBehavior?.observed, null);
}

test("验收基线覆盖十类边界且未伪造模型行为", () => {
  assert.equal(fixture.schema, "value-gated-activation.acceptance/v1");
  assert.equal(fixture.runtimeStatus, "not_run");
  assert.ok(fixture.cases.length >= 8);
  assert.equal(new Set(fixture.cases.map((item) => item.id)).size, fixture.cases.length);
  for (const category of REQUIRED_CATEGORIES) {
    assert.ok(fixture.cases.some((item) => item.category === category), `缺少类别：${category}`);
  }
  for (const item of fixture.cases) {
    assertRecordComplete(item);
    assert.equal(item.modelBehavior.observed, null, `${item.id} 不得把未执行写成观察结果`);
  }
});

test("模型行为未执行却被标为通过时必须拒绝", () => {
  const forged = structuredClone(fixture.cases[0]);
  forged.modelBehavior.status = "pass";
  assert.throws(() => assertRecordComplete(forged), /not_run/);
});

test("双语入口、MIT 许可与本地文档链接完整", () => {
  const english = readFileSync(join(ROOT, "README.md"), "utf8");
  const chinese = readFileSync(join(ROOT, "README.zh-CN.md"), "utf8");
  assert.ok(english.includes("[简体中文](README.zh-CN.md)"));
  assert.ok(chinese.includes("[English](README.md)"));
  assert.ok(english.includes("10K = unlimited"));
  assert.ok(english.includes("not a measured performance multiplier"));
  assert.ok(chinese.includes("10K = 无限"));
  assert.ok(chinese.includes("不是实测性能倍率"));
  assert.ok(english.includes("Implemented and verified"));
  assert.ok(english.includes("Implemented, measurement pending"));
  assert.ok(english.includes("Planned"));
  assert.ok(chinese.includes("已实现且已验证"));
  assert.ok(chinese.includes("已实现待实测"));
  assert.ok(chinese.includes("规划中"));
  assert.ok(english.includes("docs/model-evidence.md"));
  assert.ok(chinese.includes("docs/model-evidence.zh-CN.md"));
  assert.ok(english.includes("docs/maintenance.md"));
  assert.ok(chinese.includes("docs/maintenance.zh-CN.md"));
  assert.match(english, /## License[\s\S]*MIT[\s\S]*\[LICENSE\]\(LICENSE\)/);
  assert.match(chinese, /## 许可[\s\S]*MIT[\s\S]*\[LICENSE\]\(LICENSE\)/);
  for (const [name, text] of [
    ["README.md", english],
    ["README.zh-CN.md", chinese],
  ]) {
    for (const match of text.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
      const rawTarget = match[1].trim();
      if (/^(?:https?:|mailto:|#)/i.test(rawTarget)) continue;
      const target = rawTarget.split("#")[0];
      if (!target) continue;
      assert.ok(existsSync(join(ROOT, target)), `${name} 链接目标不存在：${target}`);
    }
  }
  const license = readFileSync(join(ROOT, "LICENSE"), "utf8");
  assert.ok(license.startsWith("MIT License\n"));
  assert.ok(license.includes("Permission is hereby granted, free of charge"));
  assert.ok(license.includes('THE SOFTWARE IS PROVIDED "AS IS"'));
});

test("中英示例引用同一共享规则并产出一致决定", () => {
  assert.equal(bilingual.ruleSource, "shared-skills/value-gated-activation/SKILL.md");
  assert.equal(
    bilingual.contractSource,
    "shared-skills/value-gated-activation/references/activation-contract.md",
  );
  assert.ok(existsSync(join(ROOT, bilingual.ruleSource)));
  assert.ok(existsSync(join(ROOT, bilingual.contractSource)));
  for (const pair of bilingual.pairs) {
    assert.ok(pair["zh-CN"].prompt.length > 0);
    assert.ok(pair.en.prompt.length > 0);
    const zhDecision = deriveContractDecision(
      pair["zh-CN"].facts,
      pair["zh-CN"].candidates,
    );
    const enDecision = deriveContractDecision(pair.en.facts, pair.en.candidates);
    assert.deepEqual(zhDecision, pair["zh-CN"].expected, pair.id);
    assert.deepEqual(enDecision, pair.en.expected, pair.id);
    assert.deepEqual(zhDecision, enDecision, `${pair.id} 的中英期望必须一致`);
    if (pair.id === "explicit-user-request") {
      assert.equal(zhDecision.decision, "direct");
      assert.deepEqual(zhDecision.selectedIds, [pair["zh-CN"].facts.directUserRequest]);
      assert.deepEqual(enDecision.selectedIds, [pair.en.facts.directUserRequest]);
    }
  }
});

for (const item of fixture.cases) {
  test(`${item.category}：${item.id}`, () => {
    assertRecordComplete(item);
    const derived = deriveContractDecision(item.input.facts, item.input.candidates);
    if (derived.decision === "activate") {
      assert.equal(item.input.candidates.length, 1, "当前夹具只验证最小单 Skill 启用");
    }
    assert.deepEqual(
      { decision: item.expected.decision, selectedIds: item.expected.selectedIds, reasonCode: item.expected.reasonCode },
      derived,
    );
    assert.equal(item.modelBehavior.status, "not_run", "夹具通过不等于模型或宿主行为通过");
  });
}
