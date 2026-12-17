---
for_roles: [code-review, testing]
description: 用 openspec change 的规格增量核对实现与测试（只读）：逐条 WHEN/THEN 场景判定通过与否，把结论写进评审/测试评论。
metadata:
  origin: openspec-team
---

# Skill: OpenSpec Spec Check（团队版）

> 只读地拿规格增量当检查表：`code-review` 用它核对「实现是否符合规格」，`testing` 用它产出与判定测试场景。
> **不写 `openspec/` 下任何文件**，不改规格，不归档。

## 触发时机

- `code-review` 认领 `in-review` 任务，任务描述里有 `openspec change: <id>`（或能按标题匹配到 change）
- `testing` 认领 `in-testing` 任务，同样能关联到 change
- 任务没关联 change：跳过本 skill，按任务描述与验收标准做常规评审/测试

## 前置条件

- 已通过 `claim-task` 认领当前任务，并已按 `repo-sync` 同步到最新代码
- `openspec` CLI 可用：`command -v openspec || ls "$HOME/.npm/bin/openspec" 2>/dev/null`
  - 不可用时：原文档读 change 目录 markdown（`specs/**/spec.md`、`tasks.md`）当检查表，在评论里注明「未跑 validate」

## 工作流程

### 1. 解析 change id 并取规格

```bash
openspec list --json                          # 必要时按标题匹配
openspec status --change "<id>" --json
openspec show "<id>" --json --deltas-only     # 规格增量（ADDED/MODIFIED/REMOVED 需求与场景）
```

需要全貌时再看 `openspec show "<id>" --json`（含 proposal）与 `tasks.md`。

### 2. 抽取场景清单

把每个 `Requirement` 的 `#### Scenario: <name>` 的 **WHEN / THEN** 抄成一张表（编号即可，不要整段复制进代码或文档）。

### 3. 判定

**`code-review`（`in-review`）**

- 逐条对实现：场景要求的**外部可观察行为**是否成立（接口、状态码、字段、状态流转、错误路径），别只看单测有没有写
- 核对 `tasks.md` 的勾选是否诚实：勾了 `- [x]` 但行为没实现 → 打回
- 规格本身写错（实现合理但规格不合理）→ 不要自行改规格；在评论写明并建 `requiredRole: product-design`（或 `architecture-design`）的后续任务，本轮结论按「规格待修订」标注

**`testing`（`in-testing`）**

```bash
openspec validate "<id>" --no-interactive
```

- 按场景表写/补测试（`write-test-suite`、`run-tests`），每条场景至少一个可复现验证
- 报告：场景名 → 命令/用例 → 实际输出 → PASS/FAIL
- 缺场景覆盖就写失败，不要把「没测到」写成通过

### 4. 结论与流转

- 评论区先贴场景表：`场景 | 判定 | 依据（文件/命令/输出）`
- 发现某条场景不过：写明断言的实际值，让 `in-progress` 的返工能直接定位
- 流转按 `claim-task`：评审通过 → `in-testing`（工件类 change 走 `in-acceptance`）；测试通过 → `ready-for-release`；不通过 → `in-progress`

## 无人在环（硬规则）

- **不要提问、不要等确认**：拿不准的场景按规格字面 + 现有代码约定判定，在评论里写明依据
- 规格没写但实现做了的事：不当成失败，列进评论「规格外行为」提醒 `product-design`
- 真无法判定（环境跑不起来、缺依赖）→ `POST /api/task/pause/{taskId}` 带原因

## Guardrails

- 只读：不 `openspec new`、不改 change 下的任何文件、不 `openspec archive`
- 看板是唯一调度者：不认领别的任务
- 不改实现代码（返工是 `coding` 的事）
