# Changelog

All notable changes are recorded here. Version numbers follow `VERSION` and the compatibility policy in [docs/maintenance.md](docs/maintenance.md).

版本号遵循 `VERSION` 与 [docs/maintenance.zh-CN.md](docs/maintenance.zh-CN.md) 中的兼容策略。

[English](#english) | [简体中文](#简体中文)

## [0.1.0] - 2026-12-20

### English

- Initial release of 万倍 Skill (10K× Skill): one shared `value-gated-activation` Skill, its activation contract, and core specifications.
- Codex CLI global append-only install with a one-way Skill symlink, plus idempotent `status`, `repair`, `disable`, and byte-exact `rollback`.
- Isolated OMP profile wiring with an offline RPC host probe; no real user profile is modified by the probe, and OpenCode remains discovery-only and untested for full support.
- English and Simplified Chinese entry docs, MIT license, capability matrix, contract fixtures, and bilingual example fixtures.
- Versioned evidence-envelope schema with independent JavaScript and Python validators that reject forged pass or not-run results.
- Minimal CI workflow, public-repository boundary check, bilingual document sync check, and maintenance, security, and contribution guides.

### 简体中文

- 万倍 Skill（10K× Skill）首个版本：一个共享的 `value-gated-activation` Skill、激活契约与核心规格。
- Codex CLI 全局只追加安装与单向 Skill 软链，以及幂等的 `status`、`repair`、`disable` 与字节级 `rollback`。
- 隔离 OMP profile 接线与离线 RPC 宿主探针；探针不修改任何真实用户 profile，OpenCode 仅完成发现观测，完整支持保持未测试。
- 中英文入口文档、MIT 许可、能力矩阵、合同夹具与双语示例夹具。
- 版本化证据 envelope 模式与独立的 JavaScript、Python 校验器，显式拒绝伪造 pass 或未执行结果。
- 最小 CI 工作流、公开仓库边界检查、双语文档同步检查，以及维护、安全与贡献指南。

[0.1.0]: https://github.com/singlefor/10k-skill/releases/tag/v0.1.0
