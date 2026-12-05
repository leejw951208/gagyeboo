CREATE TYPE "public"."transaction_owner" AS ENUM('jinwoo', 'iseo', 'shared');--> statement-breakpoint
ALTER TABLE "recurring_rule_values" ADD COLUMN "owner" "transaction_owner" DEFAULT 'shared' NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "owner" "transaction_owner" DEFAULT 'shared' NOT NULL;