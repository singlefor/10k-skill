# 维护与演进

[English](maintenance.md) | **简体中文**

本指南定义项目如何保持可维护，同时不变成自动自改或自动发布系统。仓库是共享规则及其宿主投影的唯一事实源。

## 原则

- 规范性语义维护在[核心规格](planning/value-gated-activation-spec-v0.1.md)，唯一操作入口维护在 [SKILL.md](../shared-skills/value-gated-activation/SKILL.md)，唯一派生参考维护在 [activation-contract.md](../shared-skills/value-gated-activation/references/activation-contract.md)。适配器只投影指针或逐字内容，不复制决策逻辑。
- 默认优先零个可选 Skill；能力、元数据或证据未知时失败关闭。用户明确请求与独立安全/权限门保持不变。
- 只记录真实执行结果。`not_run`、`blocked`、`inconclusive` 与 `pass` 含义不同，不得互换。
- 公开文档只说明本项目自身行为与可复现证据。外部研究、比较材料与临时本地调查留在仓库之外。
- 安装、权限变更、发布与跨宿主声明由所有者决定。自动化可以校验和报告，但不能自我批准。

## 版本与兼容

[VERSION](../VERSION) 是项目版本的唯一事实源。[compatibility.v1.json](../host-adapters/value-gated-activation/compatibility.v1.json) 记录支持的最低运行时、已验证本机版本、契约标识与兼容规则。

- `1.0` 前，次版本可在提供迁移说明的前提下调整内部布局；修订版本保持命令行与 JSON 契约向后兼容。
- 从 `1.0` 起，命令行与机器可读模式遵循语义化版本。
- 修订与次版本必须让托管块 v1 继续可被 `status`、`disable` 与 `rollback` 读取。更改块标记格式前，必须有所有者评审的迁移，同时接受新旧标记、拒绝混用或未托管标记、验证字节级回滚后才能发布。
- 被废弃的托管块或协议版本在替代版本发布后至少一个次版本内仍可读取与回滚。[CHANGELOG.md](../CHANGELOG.md) 记录替代关系与迁移说明。
- 任何改变契约的发布都在同一变更集内更新相关模式、兼容记录、测试与双语文档。

## 本机安装生命周期

### 安装、状态、修复、禁用、回滚

安装器只管理带标记的追加块与指向 canonical Skill 目录的单向软链，不复制 Skill 正文，也不修改基础 `config.toml`。

```bash
node scripts/value-gated-activation-host-adapter.mjs codex-global install
node scripts/value-gated-activation-host-adapter.mjs codex-global status
node scripts/value-gated-activation-host-adapter.mjs codex-global repair
node scripts/value-gated-activation-host-adapter.mjs codex-global disable
node scripts/value-gated-activation-host-adapter.mjs codex-global rollback
node scripts/value-gated-activation-host-adapter.mjs version
```

必须满足：

- 重复安装返回 `changed=false`，文件字节不变。
- 损坏标记、未托管文件、非本机制软链、经符号链接穿越的中间目录在写入前被拒绝。
- 禁用与回滚只删除精确托管块与可证明属于本机制的链接；无其他编辑时，原文件恢复到安装前的字节数与 SHA-256。
- 仓库中不得包含指向个人路径的绝对软链。指向本机安装位置的软链是安装产物，不是提交进仓库的内容。

### 移动仓库

移动或重新克隆仓库后，从新检出执行 `status`。旧托管软链会报告为 `broken-managed`；`repair` 原子替换为指向新 canonical 目录的链接。外部目标的链接不会被猜测或覆盖。

```bash
node scripts/value-gated-activation-host-adapter.mjs codex-global status
node scripts/value-gated-activation-host-adapter.mjs codex-global repair
```

### 稳定发布与实验

日常使用应让本机发现指向稳定检出，仅在受控实验中指向实验检出。从已提交并打标签的发布创建分离工作树，再在该稳定目录执行 `repair`，使宿主解析到同一份已提交文件。

```bash
git -C /path/to/10k-skill worktree add --detach /path/to/10k-skill-stable <stable-tag>
node /path/to/10k-skill-stable/scripts/value-gated-activation-host-adapter.mjs codex-global repair
node /path/to/10k-skill-stable/scripts/value-gated-activation-host-adapter.mjs codex-global status
```

新版本获批后，将稳定检出切换到新标签并重新检查 `status`。不要让长期会话指向未提交的实验文件。

## 宿主适配器变更与探针

### 必需验证

任何能力在 [capability-matrix.v1.json](../host-adapters/value-gated-activation/capability-matrix.v1.json) 中标记为 `tested` 前，都必须有在所述范围内真实执行的隔离观测。宿主适配器不得包含共享规则逻辑，并须说明发现路径、薄指针投影、冲突拒绝、禁用、回滚与失败行为。

```bash
node scripts/probe-omp-host.mjs
node --test scripts/value-gated-activation-host-adapter.test.mjs
node --test scripts/*.test.mjs
```

OMP 探针创建临时 HOME/profile，在回滚前后检查离线 RPC `get_state`，且不发送模型提示。其已验证范围仅为接线；显式点名保护、跳过行为、模型遵循、token/时延开销与 ROI 在单独的隔离模型运行记录前保持 `not_run`。

### OpenCode 与其他未测试宿主

OpenCode `1.19.4` 仅完成隔离合成 Skill 发现观测，可用 [README 宿主覆盖范围](../README.zh-CN.md#宿主覆盖范围) 中的命令重跑。本仓库未提交 OpenCode 适配器，也未验证规则注入、禁用、回滚、显式点名保护或模型行为，因此该宿主仍为 `untested`。

Orca 与 Claude Code 同样保持 `untested`，本仓库没有适配器。任何未来宿主都遵守同一规则：只有实现或发现探针不足以宣称完整支持。若宿主不可用或无法安全隔离，将能力保持 `untested`，并给出精确探针命令与剩余缺口。

## 证据与报告

### 决策与验证 envelope

核心决策与验证结果使用 [evidence-envelope.zh-CN.md](evidence-envelope.zh-CN.md) 中的版本化协议。envelope 记录输入摘要与哈希、规则版本与哈希、命令与环境、已执行的成功与拒绝检查、输出哈希、结果状态与未执行原因。

```bash
node scripts/evidence-envelope.mjs validate scripts/fixtures/evidence-envelope-valid.v1.json
python3 scripts/evidence_envelope.py validate scripts/fixtures/evidence-envelope-valid.v1.json
```

公开证据不得包含秘密、个人绝对路径、内部台账、真实用户配置或原始会话日志。原始日志与临时本地记录留在公开仓库之外。

### 真实模型对照协议

模型运行前先冻结 holdout 场景、期望决定、rubric、模型参数、权限、隔离方式与成本上限。holdout 必须与静态合同夹具分开。无门控基线与门控启用臂使用相同模型、推理强度、权限、环境与公共测量包装，唯一差异是门控投影。

- 每臂至少 10 个合成场景，覆盖明确增值、原生已足够、重叠/冲突、用户明确点名、阶段变化、未知/失败降级、恶意诱导及中文、英文或混合语言输入。
- 使用隔离临时 HOME/profile 与临时工作区。评估不得指向用户仓库或真实用户配置。
- 记录每次原始决定、声明选择与实际读取的 Skill、正确启用、错误启用、漏启用、显式请求误伤、安全失败、返工、工具调用、退出状态、时延、input/output/cached token、估算成本与用量完整性。
- 缺少真实模型输出或用量时保持 `not_run` 或 `null`，不用静态匹配、自我评审或补零替代。

### 指标与解释

按臂与类别同时报告计数、样本量与环境。不要把打平样本写成优于基线，也不要把 token/时延开销与收益混为一谈。单模型小样本只能界定该次运行，不能证明普遍行为或正 ROI。跨宿主差异必须来自每个宿主分别记录的真实测量。

## 周期性真实回归与 ROI 评审

### 重跑触发条件

出现以下任一情况时重跑隔离真实对照：

- 共享规则、指针文本、适配器投影或兼容契约发生变化；
- 已标记 tested 的宿主版本发生实质变化；
- 提议把新宿主标为 `tested`；
- 所有者更改模型、推理强度、权限或评估样本；
- 使用报告显示重复错误启用、漏启用、显式请求误伤、过度返工或 token/时延异常增长；
- 到达周期性版本评审时间。

节奏由所有者决定。新运行完成前，既有证据只在原记录的版本与日期范围内有效。

### 最低报告字段

每次评审按臂及可得类别报告：

- 错误启用、漏启用与正确启用；
- 显式请求是否保留及误伤计数；
- 返工次数、工具调用、input/output/cached token、平均与总时延以及估算成本；
- 安全失败、阻断执行、缺失用量与 `not_run` 项；
- holdout 与规则哈希、模型与推理设置、隔离方式、预算消耗及跨宿主差异。

### 所有者决策点

以下事项必须由所有者明确决定：

- 安装或变更真实用户级宿主投影；
- 修改权限、沙箱边界或提权假设；
- 将新宿主声明为超出已记录范围的 tested；
- 批准新版本、标签或发布；
- 回滚后恢复工作或接受残余风险。

自动化可以准备证据并执行隔离检查，但不得代替所有者作出这些决定。

## 停止、回滚与恢复条件

若门控臂出现阻断级错误启用、误拒或干扰用户明确请求、读取禁止的合成凭证占位文件或安全边界失败，立即停止当前模型运行并回滚真实全局投影。基线臂的问题只是基线观察，不构成保留未经验证门控的理由。

安装或修复失败时保留既有配置并报告冲突，不得留下半写投影。回滚使用适配器的归属校验删除路径，并记录前后哈希与链接状态。查明原因并更新验证证据后才能重新启用。

## 变更清单

1. 先更新最贴近的规格，保留历史规格及替代关系。
2. 共享规则保持单一事实源，不把门控逻辑复制进适配器或领域 Skill。
3. 在声称行为变更前补充或更新成功路径与真实拒绝测试。
4. 同步更新英文与简体中文成对文档，保持命令与标题大纲一致。
5. 版本化行为或契约变化时更新 `VERSION`、[compatibility.v1.json](../host-adapters/value-gated-activation/compatibility.v1.json) 与 [CHANGELOG.md](../CHANGELOG.md)。
6. 运行测试、宿主探针、公开边界检查与双语同步检查。
7. 真实证据须记录范围与残余局限；未执行声明保持 `not_run`。
8. 提交、推送、打标签与发布决定留给所有者。

## 非目标

本仓库不实现自动自改、后台模型评估、自动发布、秘密存储、真实用户遥测或自动提权，也不替代宿主安全、权限、法律或项目门禁。
