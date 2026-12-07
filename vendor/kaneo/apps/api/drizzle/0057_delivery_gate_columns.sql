INSERT INTO "column" ("id", "project_id", "name", "slug", "position", "is_final")
SELECT 'col-' || replace(gen_random_uuid()::text, '-', ''), p."id", 'In Testing', 'in-testing', 3, false
FROM "project" p
WHERE EXISTS (SELECT 1 FROM "column" c WHERE c."project_id" = p."id" AND c."slug" = 'done')
  AND NOT EXISTS (SELECT 1 FROM "column" c WHERE c."project_id" = p."id" AND c."slug" = 'in-testing');--> statement-breakpoint
INSERT INTO "column" ("id", "project_id", "name", "slug", "position", "is_final")
SELECT 'col-' || replace(gen_random_uuid()::text, '-', ''), p."id", 'In Acceptance', 'in-acceptance', 4, false
FROM "project" p
WHERE EXISTS (SELECT 1 FROM "column" c WHERE c."project_id" = p."id" AND c."slug" = 'done')
  AND NOT EXISTS (SELECT 1 FROM "column" c WHERE c."project_id" = p."id" AND c."slug" = 'in-acceptance');--> statement-breakpoint
INSERT INTO "column" ("id", "project_id", "name", "slug", "position", "is_final")
SELECT 'col-' || replace(gen_random_uuid()::text, '-', ''), p."id", 'Ready for Release', 'ready-for-release', 5, false
FROM "project" p
WHERE EXISTS (SELECT 1 FROM "column" c WHERE c."project_id" = p."id" AND c."slug" = 'done')
  AND NOT EXISTS (SELECT 1 FROM "column" c WHERE c."project_id" = p."id" AND c."slug" = 'ready-for-release');--> statement-breakpoint
UPDATE "column" SET "position" = 6 WHERE "slug" = 'done' AND "position" = 3;
