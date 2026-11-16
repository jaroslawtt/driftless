CREATE TABLE "notification_preferences" (
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"in_app" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_preferences_user_id_type_pk" PRIMARY KEY("user_id","type"),
	CONSTRAINT "notification_preferences_type_valid" CHECK ("notification_preferences"."type" in ('mention', 'comment-reply', 'document-access', 'space-access', 'document-restored'))
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"document_id" uuid,
	"space_id" uuid,
	"actor_id" uuid,
	"thread_id" uuid,
	"comment_id" uuid,
	"role" text,
	"count" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"last_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"read_at" timestamp with time zone,
	CONSTRAINT "notifications_type_valid" CHECK ("notifications"."type" in ('mention', 'comment-reply', 'document-access', 'space-access', 'document-restored')),
	CONSTRAINT "notifications_role_valid" CHECK ("notifications"."role" in ('viewer', 'editor')),
	CONSTRAINT "notifications_count_positive" CHECK ("notifications"."count" >= 1),
	CONSTRAINT "notifications_shape_valid" CHECK ((
        ("notifications"."type" = 'mention' and "notifications"."document_id" is not null and "notifications"."space_id" is null and "notifications"."thread_id" is not null and "notifications"."comment_id" is not null and "notifications"."role" is null)
        or ("notifications"."type" = 'comment-reply' and "notifications"."document_id" is not null and "notifications"."space_id" is null and "notifications"."thread_id" is not null and "notifications"."comment_id" is null and "notifications"."role" is null)
        or ("notifications"."type" = 'document-access' and "notifications"."document_id" is not null and "notifications"."space_id" is null and "notifications"."thread_id" is null and "notifications"."comment_id" is null and "notifications"."role" is not null)
        or ("notifications"."type" = 'space-access' and "notifications"."document_id" is null and "notifications"."space_id" is not null and "notifications"."thread_id" is null and "notifications"."comment_id" is null and "notifications"."role" is not null)
        or ("notifications"."type" = 'document-restored' and "notifications"."document_id" is not null and "notifications"."space_id" is null and "notifications"."thread_id" is null and "notifications"."comment_id" is null and "notifications"."role" is null)
      ))
);
--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_space_id_spaces_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_thread_id_document_comment_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."document_comment_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_comment_id_document_comments_id_fk" FOREIGN KEY ("comment_id") REFERENCES "public"."document_comments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notifications_user_last_at_index" ON "notifications" USING btree ("user_id","last_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "notifications_user_unread_index" ON "notifications" USING btree ("user_id") WHERE "notifications"."read_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_reply_merge_unique" ON "notifications" USING btree ("user_id","thread_id") WHERE "notifications"."type" = 'comment-reply' and "notifications"."read_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_mention_unique" ON "notifications" USING btree ("user_id","comment_id") WHERE "notifications"."type" = 'mention';--> statement-breakpoint
CREATE INDEX "notifications_document_id_index" ON "notifications" USING btree ("document_id") WHERE "notifications"."document_id" is not null;--> statement-breakpoint
CREATE INDEX "notifications_space_id_index" ON "notifications" USING btree ("space_id") WHERE "notifications"."space_id" is not null;--> statement-breakpoint
CREATE INDEX "notifications_thread_id_index" ON "notifications" USING btree ("thread_id") WHERE "notifications"."thread_id" is not null;--> statement-breakpoint
CREATE INDEX "notifications_comment_id_index" ON "notifications" USING btree ("comment_id") WHERE "notifications"."comment_id" is not null;--> statement-breakpoint
CREATE INDEX "notifications_actor_id_index" ON "notifications" USING btree ("actor_id") WHERE "notifications"."actor_id" is not null;--> statement-breakpoint
CREATE INDEX "notifications_read_at_index" ON "notifications" USING btree ("read_at") WHERE "notifications"."read_at" is not null;--> statement-breakpoint
CREATE INDEX "notifications_unread_last_at_index" ON "notifications" USING btree ("last_at") WHERE "notifications"."read_at" is null;