CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"role" text NOT NULL,
	"first_name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "calendar_tokens" (
	"id" uuid PRIMARY KEY NOT NULL,
	"member_id" uuid NOT NULL,
	"encrypted_token" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "circle_links" (
	"id" uuid PRIMARY KEY NOT NULL,
	"member_id" uuid NOT NULL,
	"circle_account_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "circle_links_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "events" (
	"seq" bigserial PRIMARY KEY NOT NULL,
	"id" uuid NOT NULL,
	"stream" text NOT NULL,
	"stream_id" text NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"actor" text NOT NULL,
	"actor_id" uuid,
	"occurred_at" timestamp with time zone NOT NULL,
	"is_sample" boolean DEFAULT false NOT NULL,
	CONSTRAINT "events_id_unique" UNIQUE("id")
);
--> statement-breakpoint
CREATE TABLE "model_calls" (
	"id" uuid PRIMARY KEY NOT NULL,
	"task" text NOT NULL,
	"facts_hash" text NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"facts" jsonb NOT NULL,
	"output" text,
	"check_passed" boolean NOT NULL,
	"check_reason" text,
	"used_template" boolean NOT NULL,
	"latency_ms" integer,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reps" (
	"id" uuid PRIMARY KEY NOT NULL,
	"session_id" uuid NOT NULL,
	"exercise_id" text NOT NULL,
	"set_index" integer NOT NULL,
	"rep_index" integer NOT NULL,
	"duration_ms" integer NOT NULL,
	"measurements" jsonb NOT NULL,
	"browser_faults" jsonb NOT NULL,
	"exercise_version" text NOT NULL,
	"trace" jsonb,
	"received_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "validation_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"routine_id" uuid NOT NULL,
	"status" text NOT NULL,
	"requested_at" timestamp with time zone NOT NULL,
	"decided_at" timestamp with time zone,
	"reviewer_id" uuid,
	"note" text
);
--> statement-breakpoint
ALTER TABLE "calendar_tokens" ADD CONSTRAINT "calendar_tokens_member_id_accounts_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_links" ADD CONSTRAINT "circle_links_member_id_accounts_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_links" ADD CONSTRAINT "circle_links_circle_account_id_accounts_id_fk" FOREIGN KEY ("circle_account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "validation_requests" ADD CONSTRAINT "validation_requests_reviewer_id_accounts_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "events_stream_idx" ON "events" USING btree ("stream","stream_id","seq");--> statement-breakpoint
CREATE INDEX "model_calls_task_facts_idx" ON "model_calls" USING btree ("task","facts_hash");--> statement-breakpoint
CREATE INDEX "reps_session_idx" ON "reps" USING btree ("session_id");--> statement-breakpoint
CREATE VIEW "public"."circle_view" AS (
  select
    l.token_hash,
    l.expires_at,
    l.member_id,
    l.circle_account_id,
    m.first_name as member_first_name,
    coalesce(
      (select case e.type
                when 'circle_joined' then 'joined'
                when 'circle_declined' then 'declined'
                else 'expired'
              end
         from events e
        where e.stream = 'day' and e.stream_id = d.stream_id
          and e.type in ('circle_joined', 'circle_declined', 'circle_expired')
          and e.actor_id = l.circle_account_id
        order by e.seq desc
        limit 1),
      case when exists (select 1 from events e
                         where e.stream = 'day' and e.stream_id = d.stream_id
                           and e.type = 'circle_invited')
           then 'invited' else 'none' end
    ) as invitation,
    exists (select 1 from events e
             where e.stream = 'day' and e.stream_id = d.stream_id
               and e.type = 'session_started') as session_started,
    coalesce(
      (select e.type = 'session_scored'
         from events e
        where e.stream = 'day' and e.stream_id = d.stream_id
          and e.type in ('session_started', 'session_scored')
        order by e.seq desc
        limit 1),
      false
    ) as session_finished,
    exists (select 1 from events e
             where e.stream = 'day' and e.stream_id = d.stream_id
               and e.type = 'showed_up') as showed_up,
    (select max(e.occurred_at) from events e
      where e.stream = 'day' and e.stream_id = d.stream_id
        and e.type = 'cheer_sent'
        and e.actor_id = l.circle_account_id) as last_cheer_at
  from circle_links l
  join accounts m on m.id = l.member_id
  cross join lateral (
    select l.member_id::text || ':' || to_char(now() at time zone 'Europe/Paris', 'YYYY-MM-DD') as stream_id
  ) d
);--> statement-breakpoint
-- Written by hand (drizzle-kit does not generate triggers): the events table is append-only.
CREATE FUNCTION "events_refuse_change"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'events is append-only: % is refused', TG_OP USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "events_append_only" BEFORE UPDATE OR DELETE ON "events"
  FOR EACH ROW EXECUTE FUNCTION "events_refuse_change"();
