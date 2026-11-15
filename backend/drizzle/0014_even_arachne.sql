CREATE TABLE "document_comment_threads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"generation" uuid NOT NULL,
	"anchor_start" "bytea" NOT NULL,
	"anchor_end" "bytea" NOT NULL,
	"quote" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"author_id" uuid,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"version" bigint DEFAULT 1 NOT NULL,
	"request_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_comment_threads_anchor_start_size" CHECK (octet_length("document_comment_threads"."anchor_start") <= 256),
	CONSTRAINT "document_comment_threads_anchor_end_size" CHECK (octet_length("document_comment_threads"."anchor_end") <= 256),
	CONSTRAINT "document_comment_threads_quote_length" CHECK (char_length("document_comment_threads"."quote") <= 200),
	CONSTRAINT "document_comment_threads_status_valid" CHECK ("document_comment_threads"."status" in ('open', 'resolved'))
);
--> statement-breakpoint
CREATE TABLE "document_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"thread_id" uuid NOT NULL,
	"author_id" uuid,
	"body" text NOT NULL,
	"request_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"edited_at" timestamp with time zone,
	CONSTRAINT "document_comments_body_not_empty" CHECK (char_length("document_comments"."body") >= 1)
);
--> statement-breakpoint
ALTER TABLE "document_comment_threads" ADD CONSTRAINT "document_comment_threads_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_comment_threads" ADD CONSTRAINT "document_comment_threads_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_comment_threads" ADD CONSTRAINT "document_comment_threads_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_comments" ADD CONSTRAINT "document_comments_thread_id_document_comment_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."document_comment_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_comments" ADD CONSTRAINT "document_comments_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_comment_threads_document_status_index" ON "document_comment_threads" USING btree ("document_id","status","created_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "document_comment_threads_request_unique" ON "document_comment_threads" USING btree ("document_id","author_id","request_id");--> statement-breakpoint
CREATE INDEX "document_comments_thread_index" ON "document_comments" USING btree ("thread_id","created_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "document_comments_request_unique" ON "document_comments" USING btree ("thread_id","author_id","request_id");