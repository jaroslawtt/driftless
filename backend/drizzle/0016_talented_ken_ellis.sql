CREATE TABLE "space_members" (
	"space_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "space_members_space_id_user_id_pk" PRIMARY KEY("space_id","user_id"),
	CONSTRAINT "space_members_role_valid" CHECK ("space_members"."role" in ('viewer', 'editor'))
);
--> statement-breakpoint
CREATE TABLE "space_share_links" (
	"space_id" uuid PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "space_share_links_role_valid" CHECK ("space_share_links"."role" in ('viewer', 'editor'))
);
--> statement-breakpoint
ALTER TABLE "document_members" ADD COLUMN "direct_role" text;--> statement-breakpoint
ALTER TABLE "document_members" ADD COLUMN "space_role" text;--> statement-breakpoint
-- Every existing row came from a link or the owner: its role is the direct one
-- (ADR-0020, decision 1). Before the checks, which need one source.
UPDATE "document_members" SET "direct_role" = "role";--> statement-breakpoint
ALTER TABLE "space_members" ADD CONSTRAINT "space_members_space_id_spaces_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "space_members" ADD CONSTRAINT "space_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "space_share_links" ADD CONSTRAINT "space_share_links_space_id_spaces_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "space_members_user_id_index" ON "space_members" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "space_share_links_token_index" ON "space_share_links" USING btree ("token");--> statement-breakpoint
ALTER TABLE "document_members" ADD CONSTRAINT "document_members_direct_role_valid" CHECK ("document_members"."direct_role" in ('viewer', 'editor'));--> statement-breakpoint
ALTER TABLE "document_members" ADD CONSTRAINT "document_members_space_role_valid" CHECK ("document_members"."space_role" in ('viewer', 'editor'));--> statement-breakpoint
ALTER TABLE "document_members" ADD CONSTRAINT "document_members_has_source" CHECK ("document_members"."direct_role" is not null or "document_members"."space_role" is not null);--> statement-breakpoint
ALTER TABLE "document_members" ADD CONSTRAINT "document_members_role_valid_sources" CHECK ("document_members"."role" = case when 'editor' in ("document_members"."direct_role", "document_members"."space_role") then 'editor' else 'viewer' end);