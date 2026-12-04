CREATE TABLE "agent" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_user_id" text NOT NULL,
	"local_assistant_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "agent_owner_assistant_unique" UNIQUE("owner_user_id","local_assistant_id")
);
--> statement-breakpoint
CREATE TABLE "team_agent" (
	"id" text PRIMARY KEY NOT NULL,
	"team_id" text NOT NULL,
	"agent_id" text NOT NULL,
	"added_by_user_id" text NOT NULL,
	"joined_at" timestamp NOT NULL,
	CONSTRAINT "team_agent_team_agent_unique" UNIQUE("team_id","agent_id")
);
--> statement-breakpoint
CREATE TABLE "team_invitation" (
	"id" text PRIMARY KEY NOT NULL,
	"team_id" text NOT NULL,
	"inviter_user_id" text NOT NULL,
	"invitee_user_id" text NOT NULL,
	"invitee_email" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"accepted_agent_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp NOT NULL,
	"responded_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "assignee_agent_id" text;--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "owner_user_id" text;--> statement-breakpoint
UPDATE "team" AS t
SET "owner_user_id" = COALESCE(
	(
		SELECT tm."user_id"
		FROM "team_member" tm
		WHERE tm."team_id" = t."id"
		ORDER BY (tm."role" = 'owner') DESC, tm."joined_at" ASC
		LIMIT 1
	),
	(
		SELECT u."id"
		FROM "user" u
		WHERE u."role" = 'admin'
		ORDER BY u."created_at" ASC
		LIMIT 1
	)
);--> statement-breakpoint
ALTER TABLE "team" ALTER COLUMN "owner_user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "agent" ADD CONSTRAINT "agent_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "team_agent" ADD CONSTRAINT "team_agent_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "team_agent" ADD CONSTRAINT "team_agent_agent_id_agent_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agent"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "team_agent" ADD CONSTRAINT "team_agent_added_by_user_id_user_id_fk" FOREIGN KEY ("added_by_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "team_invitation" ADD CONSTRAINT "team_invitation_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "team_invitation" ADD CONSTRAINT "team_invitation_inviter_user_id_user_id_fk" FOREIGN KEY ("inviter_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "team_invitation" ADD CONSTRAINT "team_invitation_invitee_user_id_user_id_fk" FOREIGN KEY ("invitee_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "team_invitation" ADD CONSTRAINT "team_invitation_accepted_agent_id_agent_id_fk" FOREIGN KEY ("accepted_agent_id") REFERENCES "public"."agent"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "agent_ownerUserId_idx" ON "agent" USING btree ("owner_user_id");--> statement-breakpoint
CREATE INDEX "agent_localAssistantId_idx" ON "agent" USING btree ("local_assistant_id");--> statement-breakpoint
CREATE INDEX "team_agent_teamId_idx" ON "team_agent" USING btree ("team_id");--> statement-breakpoint
CREATE INDEX "team_agent_agentId_idx" ON "team_agent" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "team_invitation_teamId_idx" ON "team_invitation" USING btree ("team_id");--> statement-breakpoint
CREATE INDEX "team_invitation_inviteeUserId_idx" ON "team_invitation" USING btree ("invitee_user_id");--> statement-breakpoint
CREATE INDEX "team_invitation_status_idx" ON "team_invitation" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "team_invitation_pending_unique" ON "team_invitation" USING btree ("team_id","invitee_user_id") WHERE "team_invitation"."status" = 'pending';--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_assignee_agent_id_agent_id_fk" FOREIGN KEY ("assignee_agent_id") REFERENCES "public"."agent"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "team" ADD CONSTRAINT "team_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "task_assigneeAgentId_idx" ON "task" USING btree ("assignee_agent_id");--> statement-breakpoint
CREATE INDEX "team_ownerUserId_idx" ON "team" USING btree ("owner_user_id");
