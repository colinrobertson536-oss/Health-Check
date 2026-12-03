CREATE TABLE "heart_rate_samples" (
	"user_id" text NOT NULL,
	"id" uuid NOT NULL,
	"recorded_at" timestamp (3) with time zone NOT NULL,
	"bpm" integer NOT NULL,
	CONSTRAINT "heart_rate_samples_user_id_id_pk" PRIMARY KEY("user_id","id"),
	CONSTRAINT "heart_rate_samples_bpm_check" CHECK ("heart_rate_samples"."bpm" BETWEEN 1 AND 65535)
);
--> statement-breakpoint
ALTER TABLE "heart_rate_samples" ADD CONSTRAINT "heart_rate_samples_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "heart_rate_samples_user_recorded_at_idx" ON "heart_rate_samples" USING btree ("user_id","recorded_at","id");