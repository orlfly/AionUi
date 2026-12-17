---
for_roles: [coding]
description: 按 openspec change 的 tasks 实现当前看板任务对应的那一条并把任务勾成已完成。团队版：只做一条、不提问、不改规格、不归档。
metadata:
  origin: openspec-team
---

# Skill: OpenSpec Apply Change（团队版）

> 实现一条 `tasks.md` 里的任务，并把它勾成 `- [x]`。
> 与上游 `openspec-apply-change` 的差别：**只做当前看板任务对应的那一条**；没有人在环；不允许改规格、不允许归档。

## 触发时机

- 认领到 `coding` 任务，任务描述里有 `openspec change: <id>`（或能按标题匹配到现有 change），且 `tasks.md` 还有未勾选项
- 评审/测试把任务打回 `in-progress` 并指出「与规格不一致」，规格没变（变规格是 `product-design` 的任务）

## 前置条件

- 已通过 `claim-task` 认领当前任务，并已按 `repo-sync` 同步到最新代码
- 工作目录是含 `openspec/` 的仓库根
- `openspec` CLI 可用：

```bash
command -v openspec || ls "$HOME/.npm/bin/openspec" 2>/dev/null
```

找不到 CLI：在任务评论写明「openspec CLI 不可用」，按任务描述与验收标准实现并交付（不改 `openspec/`），照常 `submit-pr` 后转 `in-review`。

## 工作流程

### 1. 解析 change id

1. 任务描述里的 `openspec change: <id>` 优先
2. 否则 `openspec list --json`，按任务标题/编号匹配
3. 匹配不到：这次任务没有关联的 change —— 不做 spec 相关动作，只按任务描述实现；在评论里注明「未关联 change」

### 2. 读状态与实现指令

```bash
openspec status --change "<id>" --json
openspec instructions apply --change "<id>" --json
```

- `instructions apply` 的 `contextFiles` 是要读的上下文（proposal / specs 增量 / design / tasks）：**逐个读盘**，别凭记忆
- `context` 是必须遵守的项目约束；`operationGuidance` 是可选的补充建议；两者都不能替代 CLI 返回的状态
- 状态处理：
  - `state: "blocked"`（artifacts 不全）：**不要实现**。查 `openspec status` 看下一个 ready artifact 属于哪个角色，按 `claim-task` 的「处理中发现前置任务」建一个对应 `requiredRole` 的后续任务，然后 `POST /api/task/pause/{taskId}` 写「等待 change <id> 的 <artifact> 由 <role> 产出」；不要自己写 spec
  - `state: "all_done"`：说明规格侧无剩余工作；只按看板任务描述处理（例如缺陷修复），不要顺手做别的任务
  - 其他：继续

### 3. 只选一条任务

按优先级挑**一条** `tasks.md` 未勾选项：

1. 任务描述点名了（`openspec: task <n>` 或引用了那条任务原文）
2. `tasks.md` 只剩一条未勾选
3. 第一条未勾选且与当前任务标题语义匹配的

**只实现这一条**。其余未勾选项留给后续看板任务；不要在同一轮里连做多条。

### 4. 实现与勾选

- 改动尽量小且聚焦，遵守 specs 增量里的 WHEN/THEN 场景
- 完成并自测后，只把**你做完的那一条**改成 `- [x]`
- 只有整条任务的行为都实现了才勾选；部分完成或留了 TODO 就不勾，并在评论里说明
- 改完跑一次 `openspec status --change "<id>" --json` 复核任务计数

### 5. 交付

1. 按 `submit-pr` 提交并推送分支（不创建 MR/PR）：只提交你改的文件，不要 `git checkout` / `git reset` / `git stash` 别人的改动（7 个 slot 共用同一工作树）
2. 任务评论贴：实现的 tasks 条数、剩余条数、测试结果
3. `PUT /api/task/status/{taskId}` → `in-review`（`requiredRole` 自动变 `code-review`）

## 无人在环（硬规则）

- **不要提问、不要等确认**：规格里的小歧义按 spec 与现有代码的约定处理，写进评论
- 发现规格缺漏（spec 与实现冲突、场景缺失）：不要自己改 `specs` / `design`；做能确定的部分，在评论写明缺口，并按 `claim-task` 建一个 `requiredRole: product-design`（或 `architecture-design`）的后续任务
- 真卡住（缺依赖、缺凭据、环境坏了）→ `POST /api/task/pause/{taskId}` 带原因

## Guardrails

- 看板是唯一调度者：不认领其他任务，不为了「把 change 做完」超额实现
- 不改 `proposal` / `specs` / `design` / `.openspec.yaml`；**不做 `openspec archive`、不做 sync-specs**（归档只有 `devops` 做）
- `tasks.md` 的 `- [x]` 只勾你实际完成的那一条
