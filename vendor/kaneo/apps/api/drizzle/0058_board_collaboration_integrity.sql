ALTER TABLE "activity" DROP CONSTRAINT "activity_task_id_task_id_fk";
--> statement-breakpoint
ALTER TABLE "activity" ALTER COLUMN "task_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "activity" ADD COLUMN "project_id" text;--> statement-breakpoint
ALTER TABLE "activity" ADD COLUMN "actor_role" text;--> statement-breakpoint
ALTER TABLE "activity" ADD COLUMN "actor_agent_id" text;--> statement-breakpoint
ALTER TABLE "activity" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "claim_expires_at" timestamp;--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "activity_project_created_idx" ON "activity" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "activity_task_created_idx" ON "activity" USING btree ("task_id","created_at");--> statement-breakpoint
CREATE INDEX "task_status_claim_expires_idx" ON "task" USING btree ("status","claim_expires_at");--> statement-breakpoint
-- Backfill the project scope of existing records from their task. Records whose
-- task no longer exists cannot be attributed to a project and keep a null
-- project_id; new records always carry it.
UPDATE "activity" a SET "project_id" = t."project_id"
FROM "task" t
WHERE a."task_id" = t."id" AND a."project_id" IS NULL;