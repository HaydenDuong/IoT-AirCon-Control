-- CreateTable
CREATE TABLE "processed_events" (
    "event_id" VARCHAR(128) NOT NULL,
    "sensor_id" VARCHAR(128) NOT NULL,
    "zone_id" VARCHAR(128) NOT NULL,
    "observed_at" TIMESTAMPTZ(3) NOT NULL,
    "room_temperature_c" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "processed_events_pkey" PRIMARY KEY ("event_id")
);
