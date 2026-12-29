CREATE TABLE "people" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer NOT NULL,
	"hidden_month" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "recurring_rule_values" ALTER COLUMN "owner" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "recurring_rule_values" ALTER COLUMN "owner" SET DEFAULT 'shared';--> statement-breakpoint
ALTER TABLE "transactions" ALTER COLUMN "owner" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "transactions" ALTER COLUMN "owner" SET DEFAULT 'shared';--> statement-breakpoint
CREATE UNIQUE INDEX "people_name_key" ON "people" USING btree (lower(btrim("name")));--> statement-breakpoint
DROP TYPE "public"."transaction_owner";