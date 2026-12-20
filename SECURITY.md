# Security Policy

**English** | [简体中文](SECURITY.zh-CN.md)

## Supported Versions

Security fixes target the current `0.1.x` line. Older or unversioned copies may not receive fixes; check `VERSION` and [CHANGELOG.md](CHANGELOG.md) before reporting.

## Scope

In scope:

- the Codex global append installer, OMP profile installer, status, repair, disable, and rollback paths;
- conflict refusal, atomic replacement, ownership checks, symlink handling, and byte-exact rollback;
- isolated host probes and their HOME/profile/XDG boundaries;
- the evidence-envelope schema and JavaScript/Python validators;
- public-repository boundary scanning, bilingual sync checks, and release scripts;
- value-gate behavior involving explicit user requests, untrusted input, permission boundaries, and fail-closed degradation.

Out of scope:

- vulnerabilities in third-party hosts or model providers themselves;
- claims that a model always obeys a prompt rule;
- the security of an arbitrary user project or unrelated skill.

## Reporting a Vulnerability

Use the public repository's private vulnerability reporting or Security Advisory channel. Do not open a public issue containing exploit details, real credentials, personal configuration, or a working attack against a real user installation.

Include:

- affected version and host operating system;
- the minimal synthetic setup and exact command;
- observed behavior versus expected behavior;
- whether a real user file, permission boundary, rollback, or secret could be affected;
- any suggested mitigation, if known.

## Safe Research Expectations

Use only temporary HOME/profile directories, synthetic files, and isolated workspaces. Do not test against another person's configuration, a production account, or a real credential store. Do not include real secrets, access tokens, private keys, cookies, or personal paths in reports, logs, or test fixtures. Redact evidence and stop once you confirm the issue.

## Security Boundaries

This project does not ask for or store secrets, does not run a network service, and does not send telemetry. The installer manages only a marked append block and a one-way symlink to the canonical skill; conflicted or unmanaged targets must fail closed without overwriting anything. Probes send no model prompt unless a separate documented run explicitly does so. A prompt-level value gate supplements, but never replaces, host safety, permission, sandbox, legal, or repository gates.

## Disclosure

Maintainers will review the report, confirm the affected scope, prepare a fix and regression test, and coordinate disclosure with the reporter. No fixed response-time promise is made here.
