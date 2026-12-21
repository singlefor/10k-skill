# 证据 Envelope v1

[English](evidence-envelope.md) | **简体中文**

本页说明用于决策与验证结果的版本化、语言中立 envelope。[JSON Schema](../schemas/evidence-envelope.v1.schema.json) 固定结构形状；独立的 [JavaScript](../scripts/evidence-envelope.mjs) 与 [Python](../scripts/evidence_envelope.py) 校验器还执行跨字段与语义规则。

自动一致性测试验证 schema 的结构字段、必填字段与枚举同 JavaScript 校验器一致；语义校验仍以 JavaScript 与 Python 校验器为准。

## 目的

envelope 用一个小型、可审计的结构记录测试了什么、在何种命令与环境执行、观测结果是否支持所声明状态。它面向核心决策、安装器与宿主检查以及隔离模型证据，不替代原始日志、测试运行器或所有者评审，也不是工作流平台。

模式标识为 `10k-skill.evidence-envelope/v1`。协议语言中立：JavaScript 与 Python 校验器独立实现同一组跨字段规则。

## 协议字段

| 字段 | 含义 |
| --- | --- |
| `schema` | 固定 envelope 模式标识 |
| `envelopeId`、`createdAt` | 唯一记录标签与 ISO 时间戳 |
| `producer` | 产出工具名称与版本 |
| `subject` | `decision` 或 `verification` 类型、主题 ID、规则版本与规则 SHA-256 |
| `host` | 宿主名称与版本、隔离模式与网络模式 |
| `input` | 非空输入摘要与 SHA-256 |
| `command` | 非空 `argv`、工作目录与标量环境值 |
| `environment` | 额外标量环境事实 |
| `checks` | 已执行的成功或拒绝检查，含退出码、时间戳、耗时与 stdout/stderr SHA-256 |
| `result` | 总状态、摘要及未执行或阻断时的必需原因 |
| `artifacts` | 可选的相对路径、SHA-256 与媒体类型 |
| `rollback` | 可选的 rollback 命令与已验证标志 |
| `extensions` | 可选的非规范性元数据对象 |

检查期望为 `success` 或 `rejection`。结果状态为 `pass`、`fail`、`inconclusive`、`not_run` 与 `blocked`。

## 有效性规则

- `pass` 结果必须至少有真实执行的退出码为 `0` 的成功检查与非零退出的真实拒绝检查。`pass` envelope 中每一项检查都必须已执行且为 `pass`。
- 拒绝检查只有在命令真实以非零退出时才通过；退出码 `0` 会被拒绝。成功检查非零退出同样会被拒绝。
- 已执行检查必须记录整数退出码、有效起止时间戳、非负耗时，以及 stdout/stderr 各自的 64 位小写 SHA-256。
- `not_run` 结果必须有非空 `notRunReason`，且不得包含已执行、`pass` 或 `fail` 检查。标为 `not_run` 的检查项必须设置 `executed=false`，退出码、时间戳、耗时与哈希均为 `null`。
- `blocked` 同样需要非空原因。`inconclusive` 记录一个已执行但不足以支持方向性主张的观测。
- 顶层与嵌套对象都拒绝未知字段。artifact 路径必须为相对路径且不得包含父级段。
- 缺失必填字段、日历非法时间、非标准 JSON 常量以及 Schema 不允许的显式 `null` 均被拒绝；省略可选对象与 Schema 允许的可空值保持有效。
- 发布前拒绝个人绝对路径、疑似秘密值以及敏感环境键下的未脱敏值。省略值时可使用 `[redacted]` 等脱敏占位。

校验器严格拒绝伪造状态：调用方不能把 `not_run` 提升为 `pass`，不能伪造零退出拒绝，也不能省略已执行检查的哈希。

## 校验器用法

```bash
node scripts/evidence-envelope.mjs validate scripts/fixtures/evidence-envelope-valid.v1.json
node scripts/evidence-envelope.mjs validate scripts/fixtures/evidence-envelope-not-run.v1.json
python3 scripts/evidence_envelope.py validate scripts/fixtures/evidence-envelope-valid.v1.json
python3 scripts/evidence_envelope.py validate scripts/fixtures/evidence-envelope-not-run.v1.json
```

每个校验器输出包含 `ok`、`schema` 与 `errors` 的 JSON；有效 envelope 返回退出码 `0`，无效输入或解析错误返回非零。两种校验器都可读取文件路径，或用 `-` 读取标准输入。

## 夹具与示例

[evidence-envelope-valid.v1.json](../scripts/fixtures/evidence-envelope-valid.v1.json) 是静态结构示例，其命令输出来自确定性的适配器成功运行与空消息拒绝运行。[evidence-envelope-not-run.v1.json](../scripts/fixtures/evidence-envelope-not-run.v1.json) 展示必须保持 `not_run` 的未执行模型声明。

JavaScript 测试套件会真实执行适配器的成功路径与拒绝路径，用观测到的退出码与输出哈希构造 envelope，再用两种实现共同校验。测试还验证两种校验器拒绝伪造 pass、`not_run` 中混入已执行检查、零退出拒绝、缺失字段或哈希、不允许的 `null`、非法日期、非标准 JSON 常量、个人路径、疑似秘密值、敏感环境键与未知字段；正例保护省略可选字段、允许的可空值与闰日。

```bash
node --test scripts/evidence-envelope.test.mjs
```

## 存储与隐私

只含合成输入、相对路径、聚合指标与非敏感命令元数据的 envelope 可作为公开证据提交。公开仓库不得存储真实用户配置、秘密、访问令牌、个人绝对路径、完整原始会话日志或内部状态与台账记录。原始模型输出与宿主日志留在公开仓库之外，只发布有限摘要与可复现命令。

输入与规则哈希标识实际测试内容而无需复制敏感内容。输出哈希证明产出者记录的输出身份，但不能独立证明产出者的诚实性。

## 与真实运行的关系

envelope 记录一次运行的结果，不会凭空创造运行。静态夹具可以通过协议校验，但不构成模型遵守规则的证据。遵循 [maintenance.zh-CN.md](maintenance.zh-CN.md) 中的冻结对照协议，并在 [model-evidence.zh-CN.md](model-evidence.zh-CN.md) 中报告有限结果。

## 局限

- 校验器强制结构、跨字段不变量与基础隐私过滤；它不重新执行命令，也不验证 artifact 哈希是否匹配外部数据。
- v1 固定哈希算法与模式规则。未来版本需要明确迁移与兼容说明。
- Python 对项目使用是可选的；提供 Python 校验器是为了独立第二实现与 CI 交叉检查。
- envelope 不能凭小样本证明普遍模型行为、跨宿主泛化或正 ROI。
