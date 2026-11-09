CREATE TABLE "document_version_reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "document_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"history_sequence" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"schema_version" text NOT NULL,
	"content_hash" text NOT NULL,
	"content_bytes" integer NOT NULL,
	"content" jsonb NOT NULL,
	"kind" text NOT NULL,
	"name" text,
	"checkpoint_creator_id" uuid,
	"source_generation" uuid NOT NULL,
	CONSTRAINT "document_versions_sequence_positive" CHECK ("document_versions"."history_sequence" > 0),
	CONSTRAINT "document_versions_bytes_valid" CHECK ("document_versions"."content_bytes" > 0 and "document_versions"."content_bytes" <= 1048576),
	CONSTRAINT "document_versions_kind_valid" CHECK ("document_versions"."kind" in ('baseline', 'automatic', 'named', 'before-restore')),
	CONSTRAINT "document_versions_name_valid" CHECK (("document_versions"."kind" = 'named' and "document_versions"."name" is not null and char_length("document_versions"."name") between 1 and 120) or ("document_versions"."kind" <> 'named' and "document_versions"."name" is null))
);
--> statement-breakpoint
ALTER TABLE "document_members" ADD COLUMN "history_floor" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "generation" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "last_history_sequence" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "document_version_reservations" ADD CONSTRAINT "document_version_reservations_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_version_reservations" ADD CONSTRAINT "document_version_reservations_version_id_document_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."document_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_checkpoint_creator_id_users_id_fk" FOREIGN KEY ("checkpoint_creator_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_version_reservations_version_index" ON "document_version_reservations" USING btree ("version_id");--> statement-breakpoint
CREATE UNIQUE INDEX "document_versions_sequence_unique" ON "document_versions" USING btree ("document_id","history_sequence");--> statement-breakpoint
CREATE INDEX "document_versions_document_kind_index" ON "document_versions" USING btree ("document_id","kind");