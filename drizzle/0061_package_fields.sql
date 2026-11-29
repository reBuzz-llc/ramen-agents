ALTER TABLE "asset_packages" ADD COLUMN "solves" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_packages" ADD COLUMN "competitors" jsonb DEFAULT '[]'::jsonb NOT NULL;