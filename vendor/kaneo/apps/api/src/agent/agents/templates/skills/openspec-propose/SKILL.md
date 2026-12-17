---
for_roles: [product-design, architecture-design, ui-design]
description: 为一个看板任务立项并产出 openspec change（proposal / 规格增量 / design / tasks）。团队版：无人在环，输入取自已认领的任务，不提问。
metadata:
  origin: openspec-team
---

# Skill: OpenSpec Propose（团队版）

> 把一个看板任务变成一份可评审、可实现的 openspec change。
> 与上游 `openspec-propose` 的差别：**没有人在环**。任务描述、验收标准、仓库现状就是全部输入；不要提问、不要等确认。

## 触发时机

- 认领到 `product-design` / `architecture-design` / `ui-design` 任务，要求立项、写需求、写设计规格
- 任务标题或描述里出现 `openspec`、`规格`、`需求`、`设计文档`、`新能力` 等字样
- 任务描述里**没有** `openspec change: <id>`（修改已有 change 走 `openspec-update-change`）

## 前置条件

- 已通过 `claim-task` 认领当前任务，并已按 `repo-sync` 同步到最新代码
- 工作目录是含 `openspec/` 的仓库根（`openspec/config.yaml` 存在）
- `openspec` CLI 可用：

```bash
command -v openspec || ls "$HOME/.npm/bin/openspec" 2>/dev/null
```

如果找不到 CLI：**不要停下，也不要 pause**。在任务评论写明「openspec CLI 不可用」，按任务描述与验收标准直接产出规格文档（放 `docs/` 或任务评论），照常 `submit-pr` 后转 `in-review`。

## 工作流程

### 1. 先看仓库已有的 change

```bash
openspec list --json          # 现有 changes（name / status / completedTasks）
openspec context --json       # 当前 openspec 根与 schema
```

- 已有同名或同义的 change：**不要新建**，改用 `openspec-update-change`。
- 名称要能区分项目（如 `plugin-center-...`），避免与别人的 change 撞名。

### 2. 创建 change 目录

从任务标题派生 kebab-case 名称（≤6 个词）：

```bash
openspec new change "<name>" --description "BOARD-<number> <任务标题>" --json
```

用仓库配置的 schema（`openspec/config.yaml`），不要传 `--schema`。

### 3. 读构建顺序

```bash
openspec status --change "<name>" --json
```

解析出 `applyRequires`、每个 artifact 的 `status` 与 `requires`、`changeRoot`、`artifactPaths`。**路径以 `artifactPaths` 为准**，不要猜 `openspec/changes/<name>/...`。

### 4. 逐个产出 artifact

按依赖顺序，只对 `status: ready` 的 artifact：

```bash
openspec instructions <artifact-id> --change "<name>" --json
```

- `instruction`、`template`、`rules` 是权威；`resolvedOutputPath` 是落盘路径（是 glob 时由 `instruction` 决定具体文件名）。
- `context` 与 `rules` 是给你的约束，**不要抄进产出文件**。
- 每写完一个 artifact，重新 `openspec status --change "<name>" --json`。
- 需要前置 artifact 的内容时**从磁盘重读**，不要凭对话记忆。
- `status: skipped` 的 artifact 不创建；`design.md` 只有在它的 `instruction` 明说可选时才可跳过。
- 循环到 `applyRequires` 及其 `requires` 闭包全部 `done` / `skipped`。

**角色分工（谁的阶段谁写）**

| 你的角色 | 负责的 artifact |
|---|---|
| `product-design` | `proposal`、`specs` 增量、`tasks`（条目拆分与顺序） |
| `architecture-design` | `design`（Context / Decision / Alternatives / Consequences、服务边界、数据所有权、API 契约、非功能要求、breaking change） |
| `ui-design` | `specs` 增量的 UI 场景（交互状态、空/错/加载态、设计令牌、无障碍）、`design` 的界面部分 |

不是你角色负责的 artifact：已存在就只读不改；缺失且阻塞了你时，写最小占位并在评论里注明「待 <角色> 补齐」，或按 `claim-task` 的「处理中发现前置任务」建一个对应 `requiredRole` 的后续任务。

### 5. 校验

```bash
openspec validate "<name>" --no-interactive
```

失败就修到通过，不要用 `--no-validate` 绕过。

### 6. 交付

1. 按 `submit-pr` 提交并推送分支（分支里必须包含 change 目录下的文件；MR/PR 在最终门禁创建）
2. 任务评论贴：change 名、生成的 artifact 列表、`openspec validate` 结果、未解决的假设
3. `PUT /api/task/status/{taskId}` → `in-review`（`requiredRole` 自动变 `code-review`）

## 无人在环（硬规则）

- **不要向用户提问**，也不要等待确认：这次会话没有人在看
- 需求有歧义 → 在 `proposal.md` 的 `Non-goals` / `Assumptions` 写明取舍，继续推进
- 缺信息（接口、字段、权限）→ 按现有代码推断，写进 `Assumptions`，并挂成 `tasks.md` 的验证项
- 真无法推进（缺仓库访问、缺凭据、缺上游接口）→ `POST /api/task/pause/{taskId}` 带原因，不硬做

## Guardrails

- **看板是唯一调度者**：只做已认领的任务；不要为了推进 spec 去认领别的任务
- 只产出规划文档，不改业务代码（`src/`、`services/`、`web/` 等）——实现属于 `coding` 任务
- 不替别人勾 `tasks.md` 的 `- [x]`
- 不改已有 change 的 `.openspec.yaml`
- 不做 `openspec archive`（归档只有 `devops` 能做）
