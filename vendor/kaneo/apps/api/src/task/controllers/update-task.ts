import { and, eq, getTableColumns, sql } from "drizzle-orm";
import type { AgentRole } from "@kaneo/permissions";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { columnTable, taskTable } from "../../database/schema";
import { publishEvent } from "../../events";
import { deleteOrphanedAssets } from "../../storage/cleanup-assets";
import {
  assertAssignableAgent,
  getProjectTeamId,
} from "../../utils/assert-assignable-user";
import { boardDescription, descriptionDeferred } from "../description-pages";
import { assertValidTaskStatus } from "../validate-task-fields";
import { assertTaskPosition } from "./next-task-position";
import { actorFrom, writeTaskRecord, type TaskActor } from "./task-record";

// Once a task is actively being worked on or under review, the role contract
// with the current worker is fixed: changing requiredRole at that stage would
// silently invalidate the claim and confuse integrations that rely on the
// role (e.g. claim-next filters). Only to-do tasks remain editable.
const LOCKED_STATUSES = new Set(["in-progress", "in-review"]);

async function updateTask(
  id: string,
  title: string,
  status: string,
  startDate: Date | undefined,
  dueDate: Date | undefined,
  projectId: string,
  description: string | undefined,
  priority: string,
  position: number,
  userId?: string,
  currentUserId?: string,
  requiredRole?: string | null,
  agentRole?: AgentRole,
  actor?: TaskActor,
) {
  assertTaskPosition(position);

  const [existingTask] = await db
    .select({
      id: taskTable.id,
      description:
        description === undefined ? sql<null>`null` : taskTable.description,
      status: taskTable.status,
      projectId: taskTable.projectId,
      requiredRole: taskTable.requiredRole,
      title: taskTable.title,
      priority: taskTable.priority,
      userId: taskTable.userId,
      dueDate: taskTable.dueDate,
    })
    .from(taskTable)
    .where(eq(taskTable.id, id))
    .limit(1);

  if (!existingTask) {
    throw new HTTPException(404, {
      message: "Task not found",
    });
  }

  // Agents must use the dedicated status endpoint so gate ownership, review
  // locks, and requiredRole transitions stay consistent. The generic endpoint
  // remains available to the web UI and to human edits.
  const roleChanged =
    requiredRole !== undefined && requiredRole !== existingTask.requiredRole;
  if (agentRole !== undefined && (status !== existingTask.status || roleChanged)) {
    throw new HTTPException(403, {
      message:
        "Agents must change stage or required role through the task status endpoint",
    });
  }

  if (projectId !== existingTask.projectId) {
    throw new HTTPException(400, {
      message: "Use the task move endpoint to move tasks between projects",
    });
  }

  await assertValidTaskStatus(status, projectId);

  // Reject requiredRole changes once the task is locked to an active worker.
  // requiredRole is the only field on which the worker contract depends at
  // runtime, so we allow the status/assignee/priority to keep moving while
  // the role remains pinned.
  const nextRequiredRole = requiredRole ?? null;
  if (
    nextRequiredRole !== existingTask.requiredRole &&
    LOCKED_STATUSES.has(existingTask.status) &&
    agentRole !== undefined
  ) {
    throw new HTTPException(409, {
      message:
        "Cannot change requiredRole while the task is in-progress or in-review",
    });
  }

  const column = await db.query.columnTable.findFirst({
    where: and(
      eq(columnTable.projectId, projectId),
      eq(columnTable.slug, status),
    ),
  });

  // Upstream security hardening: the generic update endpoint must not
  // bypass the assignee membership check used by the dedicated endpoint.
  const normalizedUserId = userId?.trim() || undefined;
  if (normalizedUserId) {
    await assertAssignableAgent(
      normalizedUserId,
      await getProjectTeamId(projectId),
    );
  }

  const auditActor = actor ?? actorFrom({ userId: currentUserId, agentRole });

  const [updatedTask] = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(taskTable)
      .set({
        title,
        status,
        columnId: column?.id ?? null,
        startDate: startDate || null,
        dueDate: dueDate || null,
        projectId,
        description,
        priority,
        position,
        userId: normalizedUserId ?? null,
        requiredRole: requiredRole ?? null,
      })
      .where(eq(taskTable.id, id))
      .returning({
        ...getTableColumns(taskTable),
        description: boardDescription,
        descriptionDeferred,
      });

    if (!row) return [];

    if (existingTask.title !== title) {
      await writeTaskRecord(tx, {
        taskId: id,
        projectId,
        type: "title_changed",
        actor: auditActor,
        eventData: { oldTitle: existingTask.title, newTitle: title },
      });
    }
    if (existingTask.status !== status) {
      await writeTaskRecord(tx, {
        taskId: id,
        projectId,
        type: "status_changed",
        actor: auditActor,
        eventData: { oldStatus: existingTask.status, newStatus: status },
      });
    }
    if (existingTask.priority !== priority) {
      await writeTaskRecord(tx, {
        taskId: id,
        projectId,
        type: "priority_changed",
        actor: auditActor,
        eventData: {
          oldPriority: existingTask.priority,
          newPriority: priority,
        },
      });
    }
    const nextAssignee = normalizedUserId ?? null;
    if ((existingTask.userId ?? null) !== nextAssignee) {
      await writeTaskRecord(tx, {
        taskId: id,
        projectId,
        type: nextAssignee ? "assignee_changed" : "unassigned",
        actor: auditActor,
        eventData: {
          oldAssigneeId: existingTask.userId ?? null,
          newAssigneeId: nextAssignee,
        },
      });
    }
    if (existingTask.dueDate?.getTime() !== dueDate?.getTime()) {
      await writeTaskRecord(tx, {
        taskId: id,
        projectId,
        type: "due_date_changed",
        actor: auditActor,
        eventData: {
          oldDueDate: existingTask.dueDate
            ? existingTask.dueDate.toISOString()
            : null,
          newDueDate: dueDate ? dueDate.toISOString() : null,
        },
      });
    }
    if (
      description !== undefined &&
      existingTask.description !== description
    ) {
      await writeTaskRecord(tx, {
        taskId: id,
        projectId,
        type: "description_changed",
        actor: auditActor,
        eventData: {
          oldDescription: existingTask.description ?? "",
          newDescription: description,
        },
      });
    }

    return [row] as const;
  });

  if (!updatedTask) {
    throw new HTTPException(500, {
      message: "Failed to update task",
    });
  }

  if (existingTask.status !== status) {
    await publishEvent("task.status_changed", {
      taskId: updatedTask.id,
      projectId: updatedTask.projectId,
      userId: currentUserId,
      oldStatus: existingTask.status,
      newStatus: status,
      title: updatedTask.title,
      assigneeId: updatedTask.userId,
      type: "status_changed",
    });

    await publishEvent("task-relation.refresh", {
      projectId: updatedTask.projectId,
      userId: currentUserId,
    });
  }

  await publishEvent("task.updated", {
    taskId: updatedTask.id,
    projectId: updatedTask.projectId,
    title: updatedTask.title,
    status: updatedTask.status,
    userId: currentUserId,
  });

  if (description !== undefined && existingTask.description !== description) {
    deleteOrphanedAssets(existingTask.description, description, {
      taskId: id,
    }).catch(() => {});
  }

  return updatedTask;
}

export default updateTask;
