CREATE TABLE "document_version_restore_operations" (
	"document_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"initiator_id" uuid,
	"payload_hash" text NOT NULL,
	"outcome" text NOT NULL,
	"version_id" uuid NOT NULL,
	"before_restore_version_id" uuid,
	"generation" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_version_restore_operations_pk" PRIMARY KEY("document_id","operation_id"),
	CONSTRAINT "document_version_restore_operations_outcome_valid" CHECK ("document_version_restore_operations"."outcome" in ('restored', 'already-current'))
);
--> statement-breakpoint
ALTER TABLE "document_version_restore_operations" ADD CONSTRAINT "document_version_restore_operations_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_version_restore_operations" ADD CONSTRAINT "document_version_restore_operations_initiator_id_users_id_fk" FOREIGN KEY ("initiator_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;