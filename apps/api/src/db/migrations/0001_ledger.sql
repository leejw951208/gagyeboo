CREATE TYPE "public"."recurring_frequency" AS ENUM('monthly', 'yearly');--> statement-breakpoint
CREATE TABLE "allocations" (
	"from_month" text PRIMARY KEY NOT NULL,
	"groups" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recurring_rule_values" (
	"rule_id" uuid NOT NULL,
	"from" date NOT NULL,
	"type" "transaction_type" NOT NULL,
	"amount" integer NOT NULL,
	"category_id" uuid NOT NULL,
	"payment_method" text,
	"memo" text,
	CONSTRAINT "recurring_rule_values_rule_id_from_pk" PRIMARY KEY("rule_id","from")
);
--> statement-breakpoint
CREATE TABLE "recurring_rules" (
	"id" uuid PRIMARY KEY NOT NULL,
	"frequency" "recurring_frequency" NOT NULL,
	"anchor_date" date NOT NULL,
	"end_month" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"type" "transaction_type" NOT NULL,
	"amount" integer NOT NULL,
	"date" date NOT NULL,
	"category_id" uuid NOT NULL,
	"payment_method" text,
	"memo" text,
	"recurring_rule_id" uuid,
	"occurrence_date" date,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "transactions_occurrence_key" UNIQUE("recurring_rule_id","occurrence_date")
);
--> statement-breakpoint
ALTER TABLE "recurring_rule_values" ADD CONSTRAINT "recurring_rule_values_rule_id_recurring_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."recurring_rules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_rule_values" ADD CONSTRAINT "recurring_rule_values_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;