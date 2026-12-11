/*
  Warnings:

  - A unique constraint covering the columns `[event_id,zone_id]` on the table `processed_events` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateTable
CREATE TABLE "zone_state" (
    "zone_id" VARCHAR(128) NOT NULL,
    "current_mode" VARCHAR(4) NOT NULL,
    "last_accepted_observed_at" TIMESTAMPTZ(3),

    CONSTRAINT "zone_state_pkey" PRIMARY KEY ("zone_id")
);

-- CreateTable
CREATE TABLE "transition_history" (
    "source_event_id" VARCHAR(128) NOT NULL,
    "zone_id" VARCHAR(128) NOT NULL,
    "previous_mode" VARCHAR(4) NOT NULL,
    "next_mode" VARCHAR(4) NOT NULL,
    "source_observed_at" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT NOT NULL,

    CONSTRAINT "transition_history_pkey" PRIMARY KEY ("source_event_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "transition_history_source_event_id_zone_id_key" ON "transition_history"("source_event_id", "zone_id");

-- CreateIndex
CREATE UNIQUE INDEX "processed_events_event_id_zone_id_key" ON "processed_events"("event_id", "zone_id");

-- AddForeignKey
ALTER TABLE "processed_events" ADD CONSTRAINT "processed_events_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "zone_state"("zone_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transition_history" ADD CONSTRAINT "transition_history_source_event_id_zone_id_fkey" FOREIGN KEY ("source_event_id", "zone_id") REFERENCES "processed_events"("event_id", "zone_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Add Constraints
ALTER TABLE "zone_state" ADD CONSTRAINT "zone_state_current_mode_check" CHECK ("current_mode" IN ('OFF', 'HEAT', 'COOL'));

ALTER TABLE "transition_history" ADD CONSTRAINT "transition_history_previous_mode_check" CHECK ("previous_mode" IN ('OFF', 'HEAT', 'COOL'));

ALTER TABLE "transition_history" ADD CONSTRAINT "transition_history_next_mode_check" CHECK ("next_mode" IN ('OFF', 'HEAT', 'COOL'));

ALTER TABLE "transition_history" ADD CONSTRAINT "transition_history_mode_changed_check" CHECK ("previous_mode" <> "next_mode");

ALTER TABLE "transition_history" ADD CONSTRAINT "transition_history_no_direct_switch_check" CHECK (
    NOT (
        ("previous_mode" = 'HEAT' AND "next_mode" = 'COOL')
        OR
        ("previous_mode" = 'COOL' AND "next_mode" = 'HEAT')
    )
);