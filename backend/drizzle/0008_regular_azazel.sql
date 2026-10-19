ALTER TABLE "documents" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "trashed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "documents_trashed_at_index" ON "documents" USING btree ("trashed_at") WHERE "documents"."trashed_at" is not null;