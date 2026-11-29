CREATE TABLE "api_key_routes" (
	"key_id" uuid NOT NULL,
	"day" date NOT NULL,
	"route" text NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	"not_modified" integer DEFAULT 0 NOT NULL,
	"bytes" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "api_key_routes_key_id_day_route_pk" PRIMARY KEY("key_id","day","route")
);
--> statement-breakpoint
ALTER TABLE "api_key_routes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "api_key_routes" ADD CONSTRAINT "api_key_routes_key_id_api_keys_id_fk" FOREIGN KEY ("key_id") REFERENCES "public"."api_keys"("id") ON DELETE cascade ON UPDATE no action;