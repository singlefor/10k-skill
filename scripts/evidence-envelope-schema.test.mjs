import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { validateEvidenceEnvelope } from "./evidence-envelope.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SCHEMA_FILE = join(ROOT, "schemas/evidence-envelope.v1.schema.json");
const JS_VALIDATOR = join(ROOT, "scripts/evidence-envelope.mjs");
const PY_VALIDATOR = join(ROOT, "scripts/evidence_envelope.py");
const VALID_FIXTURE = join(ROOT, "scripts/fixtures/evidence-envelope-valid.v1.json");
const NOT_RUN_FIXTURE = join(ROOT, "scripts/fixtures/evidence-envelope-not-run.v1.json");
const PYTHON_AVAILABLE =
  spawnSync("python3", ["--version"], { encoding: "utf8", timeout: 10_000 }).status === 0;

const schema = JSON.parse(readFileSync(SCHEMA_FILE, "utf8"));
const validFixture = JSON.parse(readFileSync(VALID_FIXTURE, "utf8"));
const notRunFixture = JSON.parse(readFileSync(NOT_RUN_FIXTURE, "utf8"));

const JSON_TYPES = new Set(["null", "boolean", "object", "array", "number", "integer", "string"]);
// 这些是 Schema 文档声明用的元数据，不参与实例约束；其他未知关键字必须让测试明确失败。
const ANNOTATION_KEYWORDS = new Set(["$schema", "$id", "title", "description", "$defs"]);
const SUPPORTED_KEYWORDS = new Set([
  ...ANNOTATION_KEYWORDS,
  "type",
  "required",
  "properties",
  "additionalProperties",
  "enum",
  "const",
  "items",
  "pattern",
  "minLength",
  "minItems",
  "minimum",
  "oneOf",
  "$ref",
]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function decodePointerToken(token) {
  return token.replaceAll("~1", "/").replaceAll("~0", "~");
}

function resolveLocalRef(reference, root) {
  if (typeof reference !== "string" || !reference.startsWith("#/$defs/")) {
    throw new Error(`JSON Schema 只支持本地 #/$defs/... 引用：${String(reference)}`);
  }
  let target = root;
  for (const token of reference.slice(2).split("/").map(decodePointerToken)) {
    if (!isPlainObject(target) || !Object.hasOwn(target, token)) {
      throw new Error(`无法解析本地 JSON Schema 引用：${reference}`);
    }
    target = target[token];
  }
  if (!isPlainObject(target)) {
    throw new Error(`本地 JSON Schema 引用不是对象：${reference}`);
  }
  return target;
}

function compileSubsetSchema(node, root, location = "#") {
  if (!isPlainObject(node)) {
    throw new Error(`JSON Schema 节点必须是对象：${location}`);
  }
  for (const keyword of Object.keys(node)) {
    if (!SUPPORTED_KEYWORDS.has(keyword)) {
      throw new Error(`不支持的 JSON Schema 关键字 "${keyword}"（位置 ${location}）`);
    }
  }

  if (Object.hasOwn(node, "$ref")) {
    resolveLocalRef(node.$ref, root);
  }
  if (Object.hasOwn(node, "type")) {
    const types = Array.isArray(node.type) ? node.type : [node.type];
    if (types.length === 0 || types.some((type) => !JSON_TYPES.has(type))) {
      throw new Error(`无效的 type 关键字（位置 ${location}）`);
    }
  }
  if (Object.hasOwn(node, "required")) {
    if (!Array.isArray(node.required) || node.required.some((key) => typeof key !== "string")) {
      throw new Error(`required 必须是字符串数组（位置 ${location}）`);
    }
  }
  if (Object.hasOwn(node, "properties")) {
    if (!isPlainObject(node.properties)) {
      throw new Error(`properties 必须是对象（位置 ${location}）`);
    }
    for (const [key, child] of Object.entries(node.properties)) {
      compileSubsetSchema(child, root, `${location}/properties/${key}`);
    }
  }
  if (Object.hasOwn(node, "additionalProperties")) {
    if (typeof node.additionalProperties !== "boolean") {
      compileSubsetSchema(node.additionalProperties, root, `${location}/additionalProperties`);
    }
  }
  if (Object.hasOwn(node, "enum") && !Array.isArray(node.enum)) {
    throw new Error(`enum 必须是数组（位置 ${location}）`);
  }
  if (Object.hasOwn(node, "items")) {
    compileSubsetSchema(node.items, root, `${location}/items`);
  }
  if (Object.hasOwn(node, "pattern")) {
    if (typeof node.pattern !== "string") {
      throw new Error(`pattern 必须是字符串（位置 ${location}）`);
    }
    try {
      new RegExp(node.pattern);
    } catch (error) {
      throw new Error(`pattern 不是有效正则（位置 ${location}）：${error.message}`);
    }
  }
  for (const keyword of ["minLength", "minItems"]) {
    if (
      Object.hasOwn(node, keyword) &&
      (!Number.isInteger(node[keyword]) || node[keyword] < 0)
    ) {
      throw new Error(`${keyword} 必须是非负整数（位置 ${location}）`);
    }
  }
  if (
    Object.hasOwn(node, "minimum") &&
    (typeof node.minimum !== "number" || !Number.isFinite(node.minimum))
  ) {
    throw new Error(`minimum 必须是有限数值（位置 ${location}）`);
  }
  if (Object.hasOwn(node, "oneOf")) {
    if (!Array.isArray(node.oneOf) || node.oneOf.length === 0) {
      throw new Error(`oneOf 必须是非空数组（位置 ${location}）`);
    }
    node.oneOf.forEach((child, index) =>
      compileSubsetSchema(child, root, `${location}/oneOf/${index}`),
    );
  }
  if (Object.hasOwn(node, "$defs")) {
    if (!isPlainObject(node.$defs)) {
      throw new Error(`$defs 必须是对象（位置 ${location}）`);
    }
    for (const [key, child] of Object.entries(node.$defs)) {
      compileSubsetSchema(child, root, `${location}/$defs/${key}`);
    }
  }
}

function matchesJsonType(value, type) {
  if (type === "null") return value === null;
  if (type === "boolean") return typeof value === "boolean";
  if (type === "object") return isPlainObject(value);
  if (type === "array") return Array.isArray(value);
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  if (type === "integer") return Number.isInteger(value);
  return typeof value === "string";
}

function validateSubsetNode(node, value, root, path, errors) {
  if (Object.hasOwn(node, "$ref")) {
    validateSubsetNode(resolveLocalRef(node.$ref, root), value, root, path, errors);
  }
  if (Object.hasOwn(node, "type")) {
    const types = Array.isArray(node.type) ? node.type : [node.type];
    if (!types.some((type) => matchesJsonType(value, type))) {
      errors.push(`${path}: type 需要 ${types.join("|")}`);
    }
  }
  if (Object.hasOwn(node, "const") && !isDeepStrictEqual(value, node.const)) {
    errors.push(`${path}: const 不等于法定值`);
  }
  if (Object.hasOwn(node, "enum") && !node.enum.some((item) => isDeepStrictEqual(value, item))) {
    errors.push(`${path}: enum 不包含当前值`);
  }
  if (Object.hasOwn(node, "oneOf")) {
    const matched = node.oneOf.filter((branch) => {
      const branchErrors = [];
      validateSubsetNode(branch, value, root, path, branchErrors);
      return branchErrors.length === 0;
    }).length;
    if (matched !== 1) errors.push(`${path}: oneOf 需要恰好命中一个分支，实际 ${matched}`);
  }
  if (typeof value === "string") {
    if (Object.hasOwn(node, "minLength") && [...value].length < node.minLength) {
      errors.push(`${path}: 长度小于 ${node.minLength}`);
    }
    if (Object.hasOwn(node, "pattern") && !new RegExp(node.pattern).test(value)) {
      errors.push(`${path}: 不匹配 pattern`);
    }
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    if (Object.hasOwn(node, "minimum") && value < node.minimum) {
      errors.push(`${path}: 小于 minimum ${node.minimum}`);
    }
  }
  if (Array.isArray(value)) {
    if (Object.hasOwn(node, "minItems") && value.length < node.minItems) {
      errors.push(`${path}: 元素数小于 ${node.minItems}`);
    }
    if (Object.hasOwn(node, "items")) {
      value.forEach((item, index) =>
        validateSubsetNode(node.items, item, root, `${path}[${index}]`, errors),
      );
    }
  }
  if (isPlainObject(value)) {
    for (const key of node.required ?? []) {
      if (!Object.hasOwn(value, key)) errors.push(`${path}.${key}: 缺少必填字段`);
    }
    const properties = node.properties ?? {};
    for (const [key, child] of Object.entries(properties)) {
      if (Object.hasOwn(value, key)) {
        validateSubsetNode(child, value[key], root, `${path}.${key}`, errors);
      }
    }
    for (const key of Object.keys(value)) {
      if (Object.hasOwn(properties, key)) continue;
      if (node.additionalProperties === false) {
        errors.push(`${path}.${key}: 不允许未知字段`);
      } else if (isPlainObject(node.additionalProperties)) {
        validateSubsetNode(
          node.additionalProperties,
          value[key],
          root,
          `${path}.${key}`,
          errors,
        );
      }
    }
  }
}

function createSubsetValidator(document) {
  compileSubsetSchema(document, document);
  return (value) => {
    const errors = [];
    validateSubsetNode(document, value, document, "$", errors);
    return errors;
  };
}

const validateWithSchema = createSubsetValidator(schema);

function effectiveSchema(node) {
  return Object.hasOwn(node, "$ref") ? resolveLocalRef(node.$ref, schema) : node;
}

function schemaPointer(base, ...tokens) {
  return `${base}/${tokens.join("/")}`;
}

function discoverObjectCases(instance) {
  const cases = new Map();
  const visit = (node, value, path, pointer) => {
    const current = effectiveSchema(node);
    const currentPointer = Object.hasOwn(node, "$ref") ? node.$ref : pointer;
    if (isPlainObject(value) && isPlainObject(current.properties)) {
      if (!cases.has(currentPointer)) {
        cases.set(currentPointer, { schemaNode: current, pointer: currentPointer, path });
      }
      for (const [key, child] of Object.entries(current.properties)) {
        if (Object.hasOwn(value, key)) {
          visit(child, value[key], [...path, key], schemaPointer(currentPointer, "properties", key));
        }
      }
      return;
    }
    if (Array.isArray(value) && current.items) {
      value.forEach((item, index) =>
        visit(current.items, item, [...path, index], schemaPointer(currentPointer, "items")),
      );
      return;
    }
    if (current.oneOf) {
      const matched = current.oneOf.find((branch) => {
        const errors = [];
        validateSubsetNode(branch, value, schema, "$", errors);
        return errors.length === 0;
      });
      if (matched) {
        visit(matched, value, path, schemaPointer(currentPointer, "oneOf", "matched"));
      }
    }
  };
  visit(schema, instance, [], "#");
  return [...cases.values()];
}

function discoverValueCases(instance) {
  const cases = new Map();
  const visit = (node, value, path, pointer) => {
    const current = effectiveSchema(node);
    const currentPointer = Object.hasOwn(node, "$ref") ? node.$ref : pointer;
    if (Object.hasOwn(current, "enum") || Object.hasOwn(current, "const")) {
      if (!cases.has(currentPointer)) {
        cases.set(currentPointer, { schemaNode: current, pointer: currentPointer, path });
      }
    }
    if (isPlainObject(value) && isPlainObject(current.properties)) {
      for (const [key, child] of Object.entries(current.properties)) {
        if (Object.hasOwn(value, key)) {
          visit(child, value[key], [...path, key], schemaPointer(currentPointer, "properties", key));
        }
      }
    } else if (Array.isArray(value) && current.items) {
      value.forEach((item, index) =>
        visit(current.items, item, [...path, index], schemaPointer(currentPointer, "items")),
      );
    } else if (current.oneOf) {
      const matched = current.oneOf.find((branch) => {
        const errors = [];
        validateSubsetNode(branch, value, schema, "$", errors);
        return errors.length === 0;
      });
      if (matched) visit(matched, value, path, schemaPointer(currentPointer, "oneOf", "matched"));
    }
  };
  visit(schema, instance, [], "#");
  return [...cases.values()];
}

function replaceAt(root, path, replacement) {
  if (path.length === 0) return structuredClone(replacement);
  const clone = structuredClone(root);
  let parent = clone;
  for (const token of path.slice(0, -1)) parent = parent[token];
  parent[path.at(-1)] = structuredClone(replacement);
  return clone;
}

function deleteAt(root, path, key) {
  const clone = structuredClone(root);
  let parent = clone;
  for (const token of path) parent = parent[token];
  delete parent[key];
  return clone;
}

function addAt(root, path, key, value) {
  const clone = structuredClone(root);
  let parent = clone;
  for (const token of path) parent = parent[token];
  parent[key] = structuredClone(value);
  return clone;
}

function assertSchemaAccepts(label, envelope) {
  const errors = validateWithSchema(envelope);
  assert.deepEqual(errors, [], `${label}: JSON Schema 拒绝：\n${errors.join("\n")}`);
}

function assertSchemaRejects(label, envelope) {
  const errors = validateWithSchema(envelope);
  assert.ok(errors.length > 0, `${label}: JSON Schema 本应拒绝`);
}

function runPython(envelope) {
  return spawnSync("python3", [PY_VALIDATOR, "validate", "-"], {
    cwd: ROOT,
    input: JSON.stringify(envelope),
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 8 * 1024 * 1024,
  });
}

function assertJsAccepts(label, envelope) {
  const result = validateEvidenceEnvelope(envelope);
  assert.equal(result.ok, true, `${label}: JS 校验器拒绝：\n${result.errors.join("\n")}`);
}

function assertJsRejects(label, envelope) {
  const result = validateEvidenceEnvelope(envelope);
  assert.equal(result.ok, false, `${label}: JS 校验器本应拒绝`);
}

function assertPythonRejects(label, envelope) {
  if (!PYTHON_AVAILABLE) return;
  const result = runPython(envelope);
  assert.notEqual(result.status, 0, `${label}: Python 校验器本应拒绝`);
  let payload;
  try {
    payload = JSON.parse(result.stdout);
  } catch {
    assert.fail(`${label}: Python 校验器未输出机器可读失败：${result.stdout}${result.stderr}`);
  }
  assert.equal(payload.ok, false, `${label}: Python 校验器报告 ok=true`);
}

function assertAllReject(label, envelope, { includePython = true } = {}) {
  assertSchemaRejects(label, envelope);
  assertJsRejects(label, envelope);
  if (includePython) assertPythonRejects(label, envelope);
}

const fullFixture = structuredClone(validFixture);
fullFixture.artifacts = [
  {
    path: "evidence/example.txt",
    sha256: "a".repeat(64),
    mediaType: "text/plain",
  },
];
const objectCases = discoverObjectCases(fullFixture);
const valueCases = discoverValueCases(fullFixture);

test("Schema 子集校验器覆盖正例并拒绝未知关键字", () => {
  for (const [label, fixture] of [
    ["有效夹具", validFixture],
    ["not_run 夹具", notRunFixture],
    ["覆盖全部可选字段的正例", fullFixture],
  ]) {
    assertSchemaAccepts(label, fixture);
    assertJsAccepts(label, fixture);
  }
  const unsupported = structuredClone(schema);
  unsupported.properties.envelopeId.unevaluatedProperties = false;
  assert.throws(
    () => createSubsetValidator(unsupported),
    /不支持的 JSON Schema 关键字 "unevaluatedProperties"/,
  );
});

test("顶层与嵌套必填字段逐项缺失时 Schema、JS 与 Python 共同拒绝", () => {
  assert.ok(objectCases.length >= 9);
  for (const objectCase of objectCases) {
    assert.ok(Array.isArray(objectCase.schemaNode.required));
    for (const field of objectCase.schemaNode.required) {
      const candidate = deleteAt(fullFixture, objectCase.path, field);
      assertAllReject(`${objectCase.pointer} 删除必填字段 ${field}`, candidate);
    }
  }
});

test("正例覆盖每个 properties 键，逐键加入未知字段时三者共同拒绝", () => {
  assert.ok(objectCases.length >= 9);
  for (const objectCase of objectCases) {
    const declared = Object.keys(objectCase.schemaNode.properties).sort();
    let instance = fullFixture;
    for (const token of objectCase.path) instance = instance[token];
    assert.deepEqual(
      Object.keys(instance).sort(),
      declared,
      `${objectCase.pointer}: 正例必须覆盖 Schema 声明的每个键`,
    );
    assertSchemaAccepts(`${objectCase.pointer} properties 正例`, fullFixture);
    assertJsAccepts(`${objectCase.pointer} properties 正例`, fullFixture);

    for (const field of declared) {
      const candidate = addAt(
        fullFixture,
        objectCase.path,
        `${field}__schema_test_unknown`,
        true,
      );
      assertAllReject(`${objectCase.pointer} 在 ${field} 旁加入未知字段`, candidate);
    }
  }
});

test("每个 enum 合法值与 const 值通过 Schema，非法哨兵被 Schema 与 JS 拒绝", () => {
  assert.ok(valueCases.length >= 6);
  for (const valueCase of valueCases) {
    const { schemaNode, path, pointer } = valueCase;
    const legalValues = Object.hasOwn(schemaNode, "enum")
      ? schemaNode.enum
      : [schemaNode.const];
    for (const legalValue of legalValues) {
      const candidate = replaceAt(fullFixture, path, legalValue);
      assertSchemaAccepts(`${pointer} 合法值 ${JSON.stringify(legalValue)}`, candidate);
    }
    const sentinel = `__invalid_enum_or_const__:${pointer}`;
    const candidate = replaceAt(fullFixture, path, sentinel);
    assertAllReject(`${pointer} 非法哨兵`, candidate, { includePython: false });
  }
});

test("显式断言结构 Schema 与 JS/Python 语义层的已知差异", () => {
  // 日历和跨字段约束属于实现层语义；结构 Schema 只验证形状，不能据此放宽 JS/Python 校验。
  for (const invalidDate of [
    "2026-02-30T12:00:00Z",
    "2026-02-20T24:00:00Z",
  ]) {
    const candidate = replaceAt(fullFixture, ["createdAt"], invalidDate);
    assertSchemaAccepts(`日历非法时间 ${invalidDate}`, candidate);
    assertJsRejects(`日历非法时间 ${invalidDate}`, candidate);
    assertPythonRejects(`日历非法时间 ${invalidDate}`, candidate);
  }

  const notRunWithExecutedCheck = structuredClone(notRunFixture);
  notRunWithExecutedCheck.checks = [structuredClone(fullFixture.checks[0])];
  assertSchemaAccepts("not_run 含已执行 pass 检查", notRunWithExecutedCheck);
  assertJsRejects("not_run 含已执行 pass 检查", notRunWithExecutedCheck);
  assertPythonRejects("not_run 含已执行 pass 检查", notRunWithExecutedCheck);

  const notRunWithFailCheck = structuredClone(notRunFixture);
  notRunWithFailCheck.checks[0].status = "fail";
  assertSchemaAccepts("not_run 含 fail 检查", notRunWithFailCheck);
  assertJsRejects("not_run 含 fail 检查", notRunWithFailCheck);
  assertPythonRejects("not_run 含 fail 检查", notRunWithFailCheck);

  const passWithoutSuccess = structuredClone(fullFixture);
  passWithoutSuccess.checks = [structuredClone(fullFixture.checks[1])];
  assertSchemaAccepts("pass 缺少成功检查", passWithoutSuccess);
  assertJsRejects("pass 缺少成功检查", passWithoutSuccess);
  assertPythonRejects("pass 缺少成功检查", passWithoutSuccess);

  const passWithoutRejection = structuredClone(fullFixture);
  passWithoutRejection.checks = [structuredClone(fullFixture.checks[0])];
  assertSchemaAccepts("pass 缺少拒绝检查", passWithoutRejection);
  assertJsRejects("pass 缺少拒绝检查", passWithoutRejection);
  assertPythonRejects("pass 缺少拒绝检查", passWithoutRejection);

  const passWithZeroExitRejection = structuredClone(fullFixture);
  passWithZeroExitRejection.checks[1].exitCode = 0;
  assertSchemaAccepts("pass 含零退出拒绝检查", passWithZeroExitRejection);
  assertJsRejects("pass 含零退出拒绝检查", passWithZeroExitRejection);
  assertPythonRejects("pass 含零退出拒绝检查", passWithZeroExitRejection);
});
