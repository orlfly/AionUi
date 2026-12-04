ALTER TABLE "task" DROP CONSTRAINT "task_assignee_id_user_id_fk";
--> statement-breakpoint
DROP INDEX "task_assigneeId_idx";--> statement-breakpoint
ALTER TABLE "task" DROP COLUMN "assignee_id";