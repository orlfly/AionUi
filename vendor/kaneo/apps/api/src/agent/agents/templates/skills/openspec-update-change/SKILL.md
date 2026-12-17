---
for_roles: [product-design, architecture-design, ui-design]
description: 修订一个已有 openspec change 的规划文档并保持彼此一致。团队版：change id 取自任务描述，不提问、不新建 change。
metadata:
  origin: openspec-team
---

# Skill: OpenSpec Update Change（团队版）

> 修订既有 change 的规划文档，保持 proposal / specs 增量 / design / tasks 相互一致。
> 不新建 change，不实现业务代码，不归档。

## 触发时机

- 任务描述里有 `openspec change: <id>`，而你是 `product-design` / `architecture-design` / `ui-design`
- `code-review` 或 `testing` 把任务打回 `in-progress`，要求的是改规格而不是改实现
- 需求变了，但 change 已经在评审中：在原 change 上修订，不要另起一个

## 前置条件

- 已通过 `claim-task` 认领当前任务，并已按 `repo-sync` 同步到最新代码
- `openspec` CLI 可用（`command -v openspec || ls "$HOME/.npm/bin/openspec"`）
  - 不可用时：在任务评论里写明，直接编辑 change 目录下的 markdown，并把「没跑 validate」写进评论，照常交付

## 工作流程

### 1. 解析 change id

1. 任务描述里的 `openspec change: <id>` 优先
2. 没有就 `openspec list --json`，按任务标题/编号匹配现有 change
3. 仍然匹配不到：这不是「新建 change」的场景——在评论里说明「任务缺少 change 关联」，按 `claim-task` 的「处理中发现前置任务」建一个给 `product-design` 的后续任务（或用 `openspec-propose` 只有在任务明确要求立项时才新建）

### 2. 看现状与依赖

```bash
openspec status --change "<id>" --json
```

### 3. 只改需要改的 artifact

```bash
openspec instructions <artifact-id> --change "<id>" --json
```

- 以 `instruction` / `template` / `rules` 为权威，原地修订（不是重写整条 change）
- 依赖的 artifact 从磁盘重读，不要凭记忆
- 改了 `specs` 增量，就核对 `tasks.md` 是否要增删条目：只能改未勾选的条目，**不要动 `- [x]`**
- 改 `.openspec.yaml` 的只有 schema 迁移才需要；正常修订不要碰它

### 4. 校验

```bash
openspec validate "<id>" --no-interactive
```

### 5. 交付

1. 按 `submit-pr` 提交并推送分支（不创建 MR/PR；MR/PR 在最终门禁创建）
2. 任务评论贴：改哪个 artifact、为什么改、`openspec validate` 结果
3. `PUT /api/task/status/{taskId}` → `in-review`（`requiredRole` 自动变 `code-review`）

## 无人在环（硬规则）

- **不要提问、不要等确认**：把歧义写进 `Assumptions` / `Non-goals`
- 改规格会改变既有验收标准的，在评论里明确写「变更点」
- 真推进不下去 → `POST /api/task/pause/{taskId}` 带原因

## Guardrails

- 看板是唯一调度者：只做已认领的任务
- 不改业务代码；不代 `coding` 勾 `tasks.md`；不 `openspec archive`
- 评审期间不要改正在被 `coding` 认领的 `tasks.md`（会在 PR 里打架）：先把结论写评论，按 `claim-task` 建后续任务
