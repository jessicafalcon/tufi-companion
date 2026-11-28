// What the routes hand to the workflow: the database, the real clock, the calendar adapter, the model layer,
// and how the slot is picked (SLOT_PICK) with the wearable adapter it then reads (D-053).
import { calendarAdapter } from "@/db/calendar";
import { db } from "@/db/client";
import { systemClock } from "@/db/clock";
import type { Database } from "@/db/event-store";
import { wearableAdapter } from "@/db/wearable";
import { slotPickFrom } from "@/db/workflow/slot";
import { sentences } from "@/model";

export const deps = () => {
  const database = db() as Database;
  return {
    database,
    clock: systemClock,
    calendar: calendarAdapter(systemClock, database),
    slotPick: slotPickFrom(),
    wearable: wearableAdapter(),
    // The model layer: provider from MODEL_PROVIDER, model from MODEL_NAME.
    sentences: sentences(database, systemClock),
  };
};
