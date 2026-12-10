import { and, eq, inArray } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import {
  agentTable,
  columnTable,
  labelTable,
  projectTable,
  taskTable,
} from "../../database/schema";
import { publishEvent } from "../../events";
import { removeLabelFromGitea } from "../../plugins/gitea/utils/sync-label-to-gitea";
import { removeLabelFromGitHub } from "../../plugins/github/utils/sync-label-to-github";
import { assertAssignableAgent } from "../../utils/assert-assignable-user";
import { resolveTeamRole } from "../../utils/team-role";
import {
  assertValidPriority,
  assertValidTaskStatus,
} from "../validate-task-fields";
import { actorFrom, writeTaskRecord, type TaskActor } from "./task-record";

type BulkOperation =
  | "updateStatus"
  | "updatePriority"
  | "updateAssignee"
  | "delete"
  | "addLabel"
  | "removeLabel"
  | "updateDueDate";

async function bulkUpdateTasks({
  taskIds,
  operation,
  value,
  userId,
  agentRole,
  actor,
}: {
  taskIds: string[];
  operation: BulkOperation;
  value?: string | null;
  userId: string;
  agentRole?: string;
  actor?: TaskActor;
}) {
  const auditActor = actor ?? actorFrom({ userId, agentRole });
  const tasks = await db
    .select({
      id: taskTable.id,
      title: taskTable.title,
      status: taskTable.status,
      priority: taskTable.priority,
      projectId: taskTable.projectId,
      userId: taskTable.userId,
      dueDate: taskTable.dueDate,
      teamId: projectTable.teamId,
    })
    .from(taskTable)
    .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
    .where(inArray(taskTable.id, taskIds));

  if (tasks.length === 0) {
    throw new HTTPException(404, {
      message: "No tasks found",
    });
  }

  const teamIds = [...new Set(tasks.map((t) => t.teamId))];

  if (teamIds.length > 1) {
    throw new HTTPException(400, {
      message: "All tasks must belong to the same team",
    });
  }

  const teamId = teamIds[0];

  if (!teamId) {
    throw new HTTPException(400, {
      message: "Could not determine team",
    });
  }

  const role = await resolveTeamRole(userId, teamId);

  if (!role) {
    throw new HTTPException(403, {
      message: "You don't have access to this team",
    });
  }

  const foundIds = tasks.map((t) => t.id);
  let updatedCount = 0;

  switch (operation) {
    case "updateStatus": {
      if (!value) {
        throw new HTTPException(400, { message: "Status value is required" });
      }
      // Agents must advance one task at a time through the status endpoint,
      // which enforces the delivery gates (`assertStatusTransition`). A bulk
      // stage change could otherwise move several tasks past review, testing,
      // or acceptance at once, so this path stays closed to agents entirely
      // rather than merely guarded.
      if (agentRole !== undefined) {
        const changing = tasks.filter((task) => task.status !== value);
        if (changing.length > 0) {
          throw new HTTPException(403, {
            message:
              "An agent cannot change task stages in bulk. Use update_task_status for each task.",
          });
        }
      }
      const projectIds = [...new Set(tasks.map((t) => t.projectId))];

      for (const projectId of projectIds) {
        await assertValidTaskStatus(value, projectId);

        const column = await db.query.columnTable.findFirst({
          where: and(
            eq(columnTable.projectId, projectId),
            eq(columnTable.slug, value),
          ),
        });

        const projectTasks = tasks.filter(
          (task) => task.projectId === projectId,
        );
        const projectTaskIds = projectTasks.map((task) => task.id);

        const result = await db.transaction(async (tx) => {
          const updateResult = await tx
            .update(taskTable)
            .set({ status: value, columnId: column?.id ?? null })
            .where(inArray(taskTable.id, projectTaskIds));

          for (const task of projectTasks) {
            if (task.status === value) continue;
            await writeTaskRecord(tx, {
              taskId: task.id,
              projectId,
              type: "status_changed",
              actor: auditActor,
              eventData: {
                oldStatus: task.status,
                newStatus: value,
                bulk: true,
              },
            });
          }

          return updateResult;
        });

        updatedCount += result.rowCount ?? projectTaskIds.length;

        for (const task of projectTasks) {
          await publishEvent("task.status_changed", {
            taskId: task.id,
            projectId,
            userId,
            oldStatus: task.status,
            newStatus: value,
            title: task.title,
            assigneeId: task.userId,
            type: "status_changed",
          });
        }

        await publishEvent("task-relation.refresh", {
          projectId,
          userId,
        });
      }
      break;
    }

    case "updatePriority": {
      if (!value) {
        throw new HTTPException(400, { message: "Priority value is required" });
      }
      assertValidPriority(value);

      const result = await db.transaction(async (tx) => {
        const updateResult = await tx
          .update(taskTable)
          .set({ priority: value })
          .where(inArray(taskTable.id, foundIds));

        for (const task of tasks) {
          if (task.priority === value) continue;
          await writeTaskRecord(tx, {
            taskId: task.id,
            projectId: task.projectId,
            type: "priority_changed",
            actor: auditActor,
            eventData: {
              oldPriority: task.priority,
              newPriority: value,
              bulk: true,
            },
          });
        }

        return updateResult;
      });

      updatedCount = result.rowCount ?? foundIds.length;

      for (const task of tasks) {
        await publishEvent("task.priority_changed", {
          taskId: task.id,
          projectId: task.projectId,
          userId,
          oldPriority: task.priority,
          newPriority: value,
          title: task.title,
          type: "priority_changed",
        });
      }
      break;
    }

    case "updateAssignee": {
      if (value) {
        // Upstream security hardening: bulk assignment must not bypass the
        // assignee membership check used by the single-task endpoints.
        await assertAssignableAgent(value, teamId);
      }
      const newAssigneeName = value
        ? (
            await db
              .select({ name: agentTable.name })
              .from(agentTable)
              .where(eq(agentTable.id, value))
              .limit(1)
          )[0]?.name
        : undefined;

      const result = await db.transaction(async (tx) => {
        const updateResult = await tx
          .update(taskTable)
          .set({ userId: value || null })
          .where(inArray(taskTable.id, foundIds));

        for (const task of tasks) {
          const nextAssigneeId = value || null;
          if (task.userId === nextAssigneeId) continue;
          await writeTaskRecord(tx, {
            taskId: task.id,
            projectId: task.projectId,
            type: nextAssigneeId ? "assignee_changed" : "unassigned",
            actor: auditActor,
            eventData: {
              oldAssigneeId: task.userId,
              newAssigneeId: nextAssigneeId,
              newAssignee: newAssigneeName ?? null,
              bulk: true,
            },
          });
        }

        return updateResult;
      });

      updatedCount = result.rowCount ?? foundIds.length;

      for (const task of tasks) {
        const eventType = value ? "task.assignee_changed" : "task.unassigned";
        await publishEvent(eventType, {
          taskId: task.id,
          projectId: task.projectId,
          userId,
          oldAssignee: task.userId,
          newAssignee: newAssigneeName,
          newAssigneeId: value || null,
          title: task.title,
          type: value ? "assignee_changed" : "unassigned",
        });
      }
      break;
    }

    case "delete": {
      const result = await db.transaction(async (tx) => {
        for (const task of tasks) {
          await writeTaskRecord(tx, {
            taskId: task.id,
            projectId: task.projectId,
            type: "deleted",
            actor: auditActor,
            eventData: {
              deletedTaskId: task.id,
              title: task.title,
              status: task.status,
              bulk: true,
            },
          });
        }

        return await tx.delete(taskTable).where(inArray(taskTable.id, foundIds));
      });

      updatedCount = result.rowCount ?? foundIds.length;

      for (const task of tasks) {
        await publishEvent("task.deleted", {
          taskId: task.id,
          projectId: task.projectId,
          userId,
          title: task.title,
        });
      }
      break;
    }

    case "addLabel": {
      if (!value) {
        throw new HTTPException(400, { message: "Label ID is required" });
      }

      const label = await db.query.labelTable.findFirst({
        where: eq(labelTable.id, value),
      });

      if (!label) {
        throw new HTTPException(404, { message: "Label not found" });
      }

      if (label.teamId && label.teamId !== teamId) {
        throw new HTTPException(400, {
          message: "Label and tasks must belong to the same team",
        });
      }

      for (const task of tasks) {
        const existingAssignment = await db.query.labelTable.findFirst({
          where: and(
            eq(labelTable.name, label.name),
            eq(labelTable.taskId, task.id),
          ),
        });

        if (!existingAssignment) {
          await db
            .insert(labelTable)
            .values({
              name: label.name,
              color: label.color,
              teamId: teamId,
              taskId: task.id,
            })
            .onConflictDoNothing({
              target: [labelTable.taskId, labelTable.name],
            });
          updatedCount++;

          await publishEvent("task.label_assigned", {
            projectId: task.projectId,
            taskId: task.id,
            userId,
            type: "label_assigned",
          });
        }
      }
      break;
    }

    case "removeLabel": {
      if (!value) {
        throw new HTTPException(400, { message: "Label ID is required" });
      }

      const label = await db.query.labelTable.findFirst({
        where: eq(labelTable.id, value),
      });

      if (!label) {
        throw new HTTPException(404, { message: "Label not found" });
      }

      const deletedLabels = await db
        .delete(labelTable)
        .where(
          and(
            eq(labelTable.teamId, teamId),
            eq(labelTable.name, label.name),
            inArray(labelTable.taskId, foundIds),
          ),
        )
        .returning();

      updatedCount = deletedLabels.length;

      for (const deletedLabel of deletedLabels) {
        if (!deletedLabel.taskId) continue;

        removeLabelFromGitHub(deletedLabel.taskId, deletedLabel.name).catch(
          (error) => {
            console.error("Failed to remove label from GitHub:", error);
          },
        );
        removeLabelFromGitea(deletedLabel.taskId, deletedLabel.name).catch(
          (error) => {
            console.error("Failed to remove label from Gitea:", error);
          },
        );

        const task = tasks.find((t) => t.id === deletedLabel.taskId);
        if (!task) continue;

        await publishEvent("task.label_unassigned", {
          label: deletedLabel,
          task,
          projectId: task.projectId,
          taskId: deletedLabel.taskId,
          userId,
          type: "label_unassigned",
        });
      }
      break;
    }

    case "updateDueDate": {
      let parsedDate: Date | null = null;
      if (value) {
        parsedDate = new Date(value);
        if (Number.isNaN(parsedDate.getTime())) {
          throw new HTTPException(400, {
            message: `Invalid date value "${value}"`,
          });
        }
      }

      const result = await db.transaction(async (tx) => {
        const updateResult = await tx
          .update(taskTable)
          .set({ dueDate: parsedDate })
          .where(inArray(taskTable.id, foundIds));

        for (const task of tasks) {
          if (task.dueDate?.getTime() === parsedDate?.getTime()) continue;
          await writeTaskRecord(tx, {
            taskId: task.id,
            projectId: task.projectId,
            type: "due_date_changed",
            actor: auditActor,
            eventData: {
              oldDueDate: task.dueDate ? task.dueDate.toISOString() : null,
              newDueDate: parsedDate ? parsedDate.toISOString() : null,
              bulk: true,
            },
          });
        }

        return updateResult;
      });

      updatedCount = result.rowCount ?? foundIds.length;

      for (const task of tasks) {
        await publishEvent("task.due_date_changed", {
          taskId: task.id,
          projectId: task.projectId,
          userId,
          oldDueDate: task.dueDate,
          newDueDate: parsedDate,
          title: task.title,
          type: "due_date_changed",
        });
      }
      break;
    }

    default: {
      throw new HTTPException(400, {
        message: `Unknown operation "${operation}"`,
      });
    }
  }

  return { success: true, updatedCount };
}

export default bulkUpdateTasks;
