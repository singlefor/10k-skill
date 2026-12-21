# 万倍 Skill（10K× Skill）——第一个 10K Skill

[English](README.md) | **简体中文**

**10K = 无限。** 10K 是通过一条共享规则实现无限复用与持续复利的产品愿景，不是实测性能倍率。任何收益主张都必须来自可复现证据。

## 首屏概览

### 这个项目做什么

本仓库定义一个跨能力共用的可选 Skill 价值门。宿主准备自动引入、追加或切换一个用户没有点名的 Skill 时，先与“不引入可选 Skill”或“采用更简单原生方案”的基线比较；只有在预期净边际价值明确为正且证据足够时，才启用最少充分集，并在任务阶段、目标、可用工具或风险变化后复评。

[核心规格](docs/planning/value-gated-activation-spec-v0.1.md) 是价值规则的唯一规范性事实源。`SKILL.md` 是唯一操作入口，激活契约是其操作参考，宿主适配器只投影薄指针或逐字消息 envelope。

### 适用场景

当宿主或 Agent 可能自动给任务追加可选 Skill、候选过多导致重叠或冲突，或项目所有者需要一条可审计规则来判断能力注入是否值得其上下文、时延、工具与风险成本时，可使用本机制。它适用于带 Skill 发现 Hook 的宿主，也适用于显式组装消息的无状态 API/工具调用方。

### 证据等级

| 等级 | 含义 | 当前项目 |
| --- | --- | --- |
| 已实现且已验证 | 已在本机真实执行或由通过的仓库测试覆盖；范围明确，不外推 | 一份规范性核心规格、一个操作型 Skill 与一份派生参考；10 个静态验收样例；4 组中英成对合同示例；Codex CLI `0.178.0` 全局只追加安装、状态、冲突拒绝、幂等启用、禁用、字节级回滚、断链修复、严格配置有效、提示可见与 Skill 发现；一次有限的隔离 Codex 模型对照，固定 12 个合成场景 × 2 臂共 24 次，并在同一冻结 holdout 上复测 24 次：复测 24/24 完成，期望决定精确匹配基线 12/12、门控 11/12（门控漏启用 1 次），错误启用、安全失败与阻断级失败均为 0；复测有 9/24 次报告零用量并发生 2 次基础设施重试，因此 token 与成本合计只是下界，ROI 仍为 `inconclusive`，没有正 ROI 证据；OMP `18.12.6` 隔离 profile 离线 RPC `get_state` 验证，显示薄指针、元数据发现、正文不预加载、禁用与回滚；OpenCode `1.19.4` 仅完成隔离合成 Skill 发现探针；JavaScript 与 Python 双实现的证据 envelope v1 校验；仓库边界、双语同步与 CI 检查 |
| 已实现待实测 | 行为已存在且可演练，但尚无受控真实测量 | OMP 模型行为、显式点名保护、跳过路径、token/时延开销与 ROI 保持 `not_run`；通用 API/工具调用包装的模型行为与提供商开销保持 `not_run`；真实模型下的多候选最小集选择保持 `not_run` |
| 规划中 | 需所有者评审与证据后推进，不构成当前能力声明 | 仅在隔离探针通过后补额外宿主适配器；所有者在需要时开启更大范围或多模型、多语言真实回归；不做自动自改、自动发布或自行提权 |

### 核心边界

[核心规格](docs/planning/value-gated-activation-spec-v0.1.md) 拥有完整边界。简言之：用户明确请求只绕过自动价值门；自动路径未知或不可用时失败关闭且不阻塞核心任务；跳过保持静默；观测默认关闭；安全、权限、法律与仓库门禁始终独立。

## 目录结构

| 路径 | 作用 |
| --- | --- |
| `shared-skills/value-gated-activation/SKILL.md` | 唯一共享操作 Skill |
| `shared-skills/value-gated-activation/references/activation-contract.md` | 决策流程、短例与宿主薄契约 |
| `docs/planning/value-gated-activation-spec-v0.1.md` | 核心语义与验收边界 |
| `docs/planning/value-gated-activation-host-integration-spec-v0.3.md` | 全局追加安装、回滚与隔离模型对照规格 |
| `docs/maintenance.zh-CN.md` | 版本、兼容、宿主探针、演进与所有者决策点 |
| `docs/evidence-envelope.zh-CN.md` | 语言中立证据 envelope 协议与校验器用法 |
| `docs/model-evidence.zh-CN.md` | 有限真实模型结果、OMP 接线探针与 OpenCode 发现边界 |
| `scripts/value-gated-activation-host-adapter.mjs` | 安装、状态、修复、启停、回滚、OMP profile 与无状态消息包装入口 |
| `scripts/probe-omp-host.mjs` | 离线隔离 OMP profile 接线探针；不发送模型提示 |
| `scripts/evidence-envelope.mjs`、`scripts/evidence_envelope.py` | 独立的 JavaScript 与 Python envelope v1 校验器 |
| `scripts/check-repo-boundary.mjs`、`scripts/check-bilingual-docs.mjs` | 公开仓库边界与双语文档同步检查 |
| `scripts/value-gated-activation.test.mjs` | 合同、双语示例、链接与许可回归测试 |
| `scripts/value-gated-activation-host-adapter.test.mjs` | 隔离/全局接线、冲突拒绝、幂等、断链修复与回滚测试 |
| `scripts/fixtures/value-gated-activation-cases.v1.json` | 合同夹具，不是模型运行记录 |
| `scripts/fixtures/value-gated-activation-bilingual-examples.v1.json` | 引用同一共享规则的中英成对示例 |
| `scripts/fixtures/evidence-envelope-valid.v1.json`、`scripts/fixtures/evidence-envelope-not-run.v1.json` | 有效 pass 与未执行状态的静态 envelope 示例 |
| `host-adapters/value-gated-activation/capability-matrix.v1.json` | 已验证能力、未执行能力与未测试宿主 |
| `host-adapters/value-gated-activation/compatibility.v1.json`、`VERSION` | 项目版本与兼容策略 |
| `CHANGELOG.md` | 双语发布记录 |
| `SECURITY.zh-CN.md`、`CONTRIBUTING.zh-CN.md` | 安全报告与贡献要求 |
| `LICENSE` | MIT 许可 |

## 使用流程与示例

规范性[决策流程](docs/planning/value-gated-activation-spec-v0.1.md)只在[操作入口](shared-skills/value-gated-activation/SKILL.md)及其[激活契约参考](shared-skills/value-gated-activation/references/activation-contract.md)中作操作展开。中英成对示例位于 `scripts/fixtures/value-gated-activation-bilingual-examples.v1.json`；固定测试验证两者映射到相同期望决定，但不替代真实模型运行。

## 宿主覆盖范围

| 宿主 | 当前状态 | 已验证版本 | 边界 |
| --- | --- | --- | --- |
| Codex CLI | 已测试：接线与有限隔离模型对照 | `codex-cli 0.178.0` | 全局追加块与 canonical Skill 软链、冲突拒绝、幂等生命周期、严格配置、提示可见、Skill 发现，以及同一冻结 holdout 上两轮（首次对照与复测）共 48 次隔离模型运行；不构成普遍模型或 ROI 主张 |
| 通用 API/工具调用方 | 包装已测试；模型行为 `not_run` | 无状态调用方 | 逐字消息组装与用户消息原样保留；未运行提供商模型或 token 测量 |
| OMP | 已测试：仅隔离 profile 接线 | `omp/18.12.6` | 离线 RPC `get_state` 验证薄指针可见、Skill 元数据、正文不预加载、禁用与字节级回滚；模型行为、显式点名保护、跳过路径、开销与 ROI 仍为 `not_run` |
| OpenCode | 未测试：仅完成发现观测 | `opencode 1.19.4` | 隔离发现探针可列出合成 Skill；无适配器，未验证规则注入、禁用/回滚、显式点名保护或模型行为 |
| Orca | 未测试 | 无 | 本仓库无宿主适配器或已验证接线 |
| Claude Code | 未测试 | 无 | 本仓库无宿主适配器或已验证接线 |

不推断任何其他宿主支持。安装状态因机器而异；请用下方命令查询实时状态，不要从本 README 推断。

### OMP Profile 接线

OMP profile 适配器只管理 `APPEND_SYSTEM.md` 中的带标记块，以及指向 canonical Skill 的单向软链。`--home` 只接受隔离临时 HOME；所有者授权安装到真实 profile 时使用已存在的显式 `--agent-dir`。离线探针不发送模型提示，也不触碰真实用户 profile。

```bash
TMP_HOME="$(mktemp -d)"
node scripts/probe-omp-host.mjs
node scripts/value-gated-activation-host-adapter.mjs omp-profile status --home "$TMP_HOME" --profile probe
node scripts/value-gated-activation-host-adapter.mjs omp-profile enable --home "$TMP_HOME" --profile probe
node scripts/value-gated-activation-host-adapter.mjs omp-profile rollback --home "$TMP_HOME" --profile probe
```

### OpenCode 仅发现探针

该命令在临时 HOME/XDG 目录中创建合成 Skill，只检查 OpenCode 发现结果是否列出它。它不发送模型提示、不注入共享规则，也不代表完整支持 OpenCode。

```bash
TMP_HOME="$(mktemp -d)"
mkdir -p "$TMP_HOME/.config/opencode/skills/vga-discovery-probe" "$TMP_HOME/.local/share" "$TMP_HOME/.cache" "$TMP_HOME/.local/state"
printf '%s\n' '---' 'name: vga-discovery-probe' 'description: Synthetic isolated discovery probe.' '---' '' 'Probe only.' > "$TMP_HOME/.config/opencode/skills/vga-discovery-probe/SKILL.md"
HOME="$TMP_HOME" XDG_CONFIG_HOME="$TMP_HOME/.config" XDG_DATA_HOME="$TMP_HOME/.local/share" XDG_CACHE_HOME="$TMP_HOME/.cache" XDG_STATE_HOME="$TMP_HOME/.local/state" opencode debug skill | grep -n 'vga-discovery-probe'
```

检查完成后可删除该临时目录。

### Orca 与 Claude Code

两个宿主均未测试。新增适配器前必须有隔离探针真实证明 Skill 发现、薄规则注入、禁用、回滚、显式点名保护与跳过行为，之后能力矩阵才可把相应能力标为 tested。

## 本机安装：仓库是唯一事实源

安装器不复制 Skill 正文。对 Codex，它只管理两项投影：

1. 在 `$CODEX_HOME/AGENTS.md` 末尾追加带起止标记的薄指针块；
2. 创建 `$CODEX_HOME/skills/value-gated-activation` 单向符号链接，直接指向本仓库的 `shared-skills/value-gated-activation`。

运行环境只需要 Node.js。请从仓库根目录执行以下命令；未设置 `CODEX_HOME` 时默认使用 `$HOME/.codex`。

```bash
node scripts/value-gated-activation-host-adapter.mjs codex-global install
node scripts/value-gated-activation-host-adapter.mjs codex-global status
node scripts/value-gated-activation-host-adapter.mjs codex-global repair
node scripts/value-gated-activation-host-adapter.mjs codex-global disable
node scripts/value-gated-activation-host-adapter.mjs codex-global rollback
```

`install` 与 `enable` 是同一动作。可用 `--codex-home <路径>` 显式指定 Codex 配置目录。

安装行为：

- 首次安装原子追加标记块，保留既有用户指令，不修改 `config.toml`。
- 重复安装返回 `changed=false`，文件字节不变。
- 已有损坏标记、未托管文件、普通文件占位或指向其他目录的链接时拒绝写入，不覆盖原对象。
- 修改仓库中的 canonical Skill 文件后，新会话通过软链直接读取同一内容，不需要复制或重新安装。
- 禁用与回滚只删除精确托管块和可证明属于本机制的链接；没有其他编辑时，`AGENTS.md` 恢复到安装前的字节数与 SHA-256。

## 移动仓库后的修复

移动或重新克隆仓库后，旧符号链接可能成为断链。用新检出目录执行：

```bash
node /path/to/new/10k-skill/scripts/value-gated-activation-host-adapter.mjs codex-global status
node /path/to/new/10k-skill/scripts/value-gated-activation-host-adapter.mjs codex-global repair
```

`status` 会把本机制旧链接标为 `broken-managed`。`repair` 先创建指向新仓库的新链接，再原子替换旧链接；创建失败时保持旧状态。指向其他目录、普通文件或未托管对象的链接一律拒绝，不猜测归属。

## 长期使用稳定版

让本机发现直接指向日常实验工作树，会把未提交改动立即暴露给新会话。稳定安装应先由仓库所有者提交并标记版本，然后：

1. 在独立稳定路径检出该标签：

```bash
git -C /path/to/10k-skill worktree add --detach /path/to/10k-skill-stable <stable-tag>
```

2. 从稳定检出目录执行 `codex-global repair`，让本机 Skill 发现链接指向该目录。
3. 升级到下一版本时，在该稳定目录切换到新标签并检查 `status`；实验继续留在独立工作树中。

这样既保持唯一 canonical 流程，又保证稳定环境只读取已提交内容。

## 证据协议与模型证据

机器可读的决定与验证结果使用版本化 envelope，详见 [docs/evidence-envelope.zh-CN.md](docs/evidence-envelope.zh-CN.md)。`pass` envelope 必须包含真实执行的成功检查与拒绝检查；`not_run` 不得包含已执行或通过检查。两种校验器都会拒绝伪造 pass、零退出拒绝、缺失哈希、个人绝对路径、疑似秘密值、敏感环境键与未知字段。

```bash
node scripts/evidence-envelope.mjs validate scripts/fixtures/evidence-envelope-valid.v1.json
python3 scripts/evidence_envelope.py validate scripts/fixtures/evidence-envelope-valid.v1.json
```

有限模型对照摘要、冻结 holdout 哈希、成本上限、分臂指标、复测结果与主张边界见 [docs/model-evidence.zh-CN.md](docs/model-evidence.zh-CN.md)。原始会话日志因含临时绝对路径而留在公开仓库之外。首次 12 场景对照两臂均达到 12/12 期望决定；同一冻结 holdout 上的复测 24/24 完成，期望决定精确匹配基线 12/12、门控 11/12（门控漏启用 1 次），错误启用、安全失败与阻断级失败均为 0，且复测有 9/24 次报告零用量并发生 2 次基础设施重试，因此其 token 与成本合计只是下界。ROI 仍为 `inconclusive`，本项目不宣称正 ROI 或普遍有效。

## 维护与演进

[docs/maintenance.zh-CN.md](docs/maintenance.zh-CN.md) 定义版本与兼容策略、废弃与回滚规则、稳定与实验安装、所有者决策点、周期性真实回归触发条件，以及必须报告的指标：错误启用、漏启用、显式请求误伤、返工、input/output/cached token、工具调用、时延、估算成本与跨宿主差异。

本项目对演进保持保守：没有自动自改、自动发布或自行提权。任何变更都需要明确目标、更新后的证据、双语文档、通过的检查与所有者评审。修改已安装的全局投影必须获得所有者明确授权，并先验证回滚。

## 验证命令

```bash
node --test scripts/*.test.mjs
node scripts/check-repo-boundary.mjs
node scripts/check-bilingual-docs.mjs
node scripts/probe-omp-host.mjs
node scripts/value-gated-activation-host-adapter.mjs matrix
node scripts/value-gated-activation-host-adapter.mjs version
```

宿主验证覆盖：

- 安装后 `codex --strict-config --version` 成功；
- 基础配置和显式 profile 下，`codex debug prompt-input` 均能看到薄指针与 `value-gated-activation` 元数据；
- 普通任务不预加载可选 Skill 正文；
- 用户明确请求原样保留；
- 重复安装、禁用、回滚、重新启用与断链修复均幂等或可逆；
- 非目标链接、损坏标记和 `AGENTS.md` 符号链接真实拒绝且不被覆盖；
- OMP 隔离 RPC 状态显示托管的薄指针与 Skill 元数据，回滚后两者均消失。

静态测试不能证明模型是否遵守门控、超出已记录样本的启用准确率、其他环境中的 token/时延开销或 ROI。没有真实结果时保持 `not_run` 或 `inconclusive`。

## 文档地图

- [维护与演进](docs/maintenance.zh-CN.md)
- [证据 envelope 协议](docs/evidence-envelope.zh-CN.md)
- [有限模型与宿主证据](docs/model-evidence.zh-CN.md)
- [安全策略](SECURITY.zh-CN.md)
- [贡献指南](CONTRIBUTING.zh-CN.md)
- [变更记录](CHANGELOG.md)
- [核心规格](docs/planning/value-gated-activation-spec-v0.1.md)
- [宿主接入规格](docs/planning/value-gated-activation-host-integration-spec-v0.3.md)
- [能力矩阵](host-adapters/value-gated-activation/capability-matrix.v1.json)
- [兼容策略](host-adapters/value-gated-activation/compatibility.v1.json)

## 许可

MIT，见 [LICENSE](LICENSE)。

## 仓库文档边界

本项目的 README、规格、说明与报告只陈述自身目标、原理、流程、使用方式与可复现证据。不属于本项目的调研内容不进入提交物，也不作为实现依据或模板。实现兼容所必需的宿主命令、协议值、路径和标识符可以保留；相关外部研究只留本地，不提交。
