DROP INDEX "documents_owner_id_updated_at_index";--> statement-breakpoint
CREATE INDEX "documents_owner_id_updated_at_index" ON "documents" USING btree ("owner_id","updated_at" DESC NULLS FIRST);