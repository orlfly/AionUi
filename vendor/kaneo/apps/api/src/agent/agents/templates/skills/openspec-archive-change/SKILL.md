---
for_roles: [devops]
description: 在发布门禁里归档已完成的 openspec change 并把增量合并进主规格。团队版：唯一归档点，单线程 inline，工作树不干净就不归档。
metadata:
  origin: openspec-team
---

# Skill: OpenSpec Archive Change（团队版）

> 归档已完成的 change：把 `specs` 增量合并进主规格，并把 change 目录移进 `archive/`。
> 团队里**只有 `devops` 在 `ready-for-release` 门禁上做这件事**；其他角色一律只读。

## 触发时机

- 认领到 `ready-for-release` 任务，任务描述里有 `openspec change: <id>`（或能按标题匹配到 change）
- 任务没关联 change：跳过本 skill，按任务描述做发布检查即可

## 前置条件

- 已通过 `claim-task` 认领当前任务，并已按 `repo-sync` 同步到最新代码
- `openspec` CLI 可用：`command -v openspec || ls "$HOME/.npm/bin/openspec" 2>/dev/null`
  - 不可用时：**不要手工搬文件、不要手工合并主规格**。在评论里写明「openspec CLI 不可用，change 未归档」，把任务转回 `in-progress` 并 @ 人类负责人
- 工作树干净（7 个 slot 共用同一工作树，见步骤 4）

## 工作流程

### 1. 解析 change id

1. 任务描述里的 `openspec change: <id>` 优先
2. 否则 `openspec list --json` 按标题匹配
3. 匹配不到：不做归档，按任务描述做发布检查

### 2. 确认 change 真的完成

```bash
openspec status --change "<id>" --json
```

- 还有 artifact 没 `done` / 没 `skipped`，或 `tasks.md` 还有未勾选项 → **不归档**：在评论贴剩余计数，`PUT /api/task/status/{id}` → `in-progress` 并写明缺什么
- 已全部完成 → 继续

### 3. 校验

```bash
openspec validate "<id>" --no-interactive
```

失败就不归档，转 `in-progress` 并贴校验输出。

### 4. 归档（inline，单线程）

```bash
git status --porcelain                 # 必须干净；看见别人的改动就停
git rev-parse --abbrev-ref HEAD        # 确认在集成分支上
git pull --rebase origin <该分支>      # 拉到最新
openspec archive "<id>" --yes --json
```

- **工作树不干净就 pause**（`POST /api/task/pause/{taskId}`，写明是哪些未提交文件），不要 `git stash`/`git checkout` 别人的改动，也不要带着别人的半成品归档
- 归档要**一次性在本轮里做完**：不要在后台跑、不要委派给别人，`archive` 中途移动 change 目录会让并发的 sync 读到半截状态
- `--skip-specs` 只在任务明确说明这是纯文档/基础设施 change、不需要改主规格时用；默认不加
- 归档后如果还有别的新 change 也完成了，**不要顺手一起归档**：一次只归档当前任务这一条（其他 change 留给各自的发布任务）

### 5. 验证归档结果

```bash
openspec validate --specs --no-interactive
openspec list --json                    # 该 change 应已不在活动列表
```

主规格校验失败：保留现场，把失败输出贴进评论，任务转 `in-progress`（不要手工改合并结果，除非失败就是明显的冲突残留且你能说明改了什么）。

### 6. 交付

1. 按 `submit-pr` 提交并推送分支：只提交本次归档涉及的文件（change 目录的移动 + 被合并的主规格）
2. 在 `ready-for-release` 门禁按 `submit-pr` skill 从该分支创建 MR/PR（关联任务编号），把 MR 链接或分支名写入任务评论；不合并
3. 任务评论贴：change id、归档前后 tasks 计数、`validate` 结果、主规格被改动的文件列表
4. `PUT /api/task/status/{taskId}` → `done`

## 无人在环（硬规则）

- **不要提问、不要等确认**（`openspec archive --yes` 就是为此准备的）
- 归档条件不满足就转 `in-progress` 并写清缺什么，不要「先归档再补」
- 真卡住（工作树被别人占用、CLI 坏、主规格冲突）→ `POST /api/task/pause/{taskId}` 带原因

## Guardrails

- 只有一个归档点：你（`devops`）在 `ready-for-release`；不要在别处替别人归档
- 不创建/修订 change 内容，不替 `coding` 勾 `tasks.md`
- 不手工移动 `openspec/changes/` 下的目录，不手工编辑 `.openspec.yaml`
- 看板是唯一调度者：只处理当前认领的这一个 change
