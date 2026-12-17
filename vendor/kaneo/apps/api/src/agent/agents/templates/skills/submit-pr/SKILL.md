---
for_roles: [coding, testing, devops, product-design, architecture-design, ui-design]
description: 提交并推送实现分支（in-review 前不建 MR），在最终门禁创建 MR/PR
---

# Skill: Submit Branch & MR

> 创建特性分支、提交并推送变更；**MR/PR 只在最终门禁创建**：代码/测试/运维任务由 `devops` 在 `ready-for-release` 创建，文档/设计任务由对应工件角色在 `in-acceptance` 创建。

## 触发时机

- 实现完成、准备转 `in-review`：只提交 + 推送分支，**不创建 MR/PR**
- 到了最终门禁（`ready-for-release` / `in-acceptance`）：从已推送的分支创建 MR/PR 并回写任务

## 前置条件

- repo-sync 完成（且推送前已把远端最新代码 `git pull --rebase` 同步到本地，避免与其它 agent 的提交冲突）
- run-tests 通过
- 工作树有未提交的变更（或最终门禁需要创建 MR/PR 时分支已推送）

## 工作流程

### 1. 创建特性分支

```bash
# 分支命名：{task-number}-{slugified-title}
# 例：KIA-3-add-auth-center-sso
git checkout -b ${taskNumber}-$(echo "${taskTitle}" | sed 's/[^a-zA-Z0-9]/-/g' | tr '[:upper:]' '[:lower:]' | sed 's/--*/-/g' | sed 's/^-//;s/-$//')
```

### 2. 暂存和提交

```bash
# 检查改动范围
git diff --stat

# 分组提交（按逻辑变更拆分 commit）
git add <files-for first change>
git commit -m "feat(auth): add SSO login with JWT RS256

- Add /api/auth/sso endpoint
- Support JWKS rotation
- Add integration tests for token validation

Closes KIA-3"
```

Conventional Commit 前缀：
- `feat:` 新功能
- `fix:` 修 bug
- `refactor:` 重构
- `test:` 测试
- `docs:` 文档
- `chore:` 杂项

### 3. 推送分支

```bash
git push -u origin ${branch-name}

# 如果 push 被拒（远端有新 commit）
git pull --rebase origin main
git push -u origin ${branch-name}
```

### 4. 提交到 in-review（不创建 MR/PR）

```bash
curl -X PUT "${KANEO_API_URL}/api/task/status/${taskId}" \
  -H "Authorization: Bearer ${KANEO_AGENT_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "status": "in-review"
  }'
```

用 `create_task_comment` 把分支名写入任务评论，供 `code-review` 拉取分支做 diff 评审；`in-review` / `in-testing` 阶段不创建 MR/PR。

> 服务端会自动把任务的 `requiredRole` 设为 `code-review`，无需手动传值。

### 5. 在最终门禁创建 MR/PR

只有最终门禁才创建合并请求：

- 代码/测试/运维类任务：`devops` 在 `ready-for-release` 门禁创建
- 文档/设计类任务：对应工件角色（`product-design` / `architecture-design` / `ui-design`）在 `in-acceptance` 门禁创建

确认分支已推送后，通过项目连接的 VCS（GitHub/GitLab/Gitea）创建 MR/PR。MR 描述模板：

```markdown
## 关联任务
Closes #{task-number}

## 变更内容
- {变更要点 1}
- {变更要点 2}

## 测试
- {测试结果摘要}

## 检查清单
- [x] 代码通过 lint
- [x] 测试通过
- [x] 无新增依赖（或已说明原因）
```

用 `create_task_comment` 把 MR 链接（或分支名）写入任务评论，再按门禁流程更新状态。

> 注：PR/MR 的外部链接由 VCS 集成（GitHub/GitLab/Gitea）自动创建，
> 无需手动调用 external-link API。external-link 目前只有 GET 端点用于查询，
> 没有手动创建端点。

## 关键约束

- 不要 force push 到 main/master
- 不要直接 push 到 main 分支，必须通过 MR/PR
- commit message 必须包含任务编号（Closes #KIA-3）
- **`in-review` / `in-testing` 阶段不创建 MR/PR**；MR/PR 只在最终门禁（`ready-for-release` / `in-acceptance`）创建
- PR 必须关联到 Kaneo 任务，通过任务评论回写链接或分支名
- 如果 VCS 集成不可用：仍完成 `git push` 并在任务评论注明分支名，到最终门禁说明 MR 未创建
- 不要删除本地分支（CI 可能需要）
- **只改动和提交当前任务关联的 Kaneo 项目集成代码库**，不要触碰其他代码库
- **不要自动执行 MR/PR 的合并操作**。合并由人工 review 完成
- **不要创建包含代码变更的文档 PR**：文档/设计任务的分支只包含文档与原型静态文件
