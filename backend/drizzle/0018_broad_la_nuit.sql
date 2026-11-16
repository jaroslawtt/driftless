CREATE TABLE "document_comment_mentions" (
	"comment_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"range_start" integer NOT NULL,
	"range_end" integer NOT NULL,
	CONSTRAINT "document_comment_mentions_pkey" PRIMARY KEY("comment_id","range_start"),
	CONSTRAINT "document_comment_mentions_range" CHECK ("document_comment_mentions"."range_start" >= 0 and "document_comment_mentions"."range_end" > "document_comment_mentions"."range_start" and "document_comment_mentions"."range_end" <= 2000)
);
--> statement-breakpoint
ALTER TABLE "document_comment_mentions" ADD CONSTRAINT "document_comment_mentions_comment_id_document_comments_id_fk" FOREIGN KEY ("comment_id") REFERENCES "public"."document_comments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_comment_mentions" ADD CONSTRAINT "document_comment_mentions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_comment_mentions_user_index" ON "document_comment_mentions" USING btree ("user_id");