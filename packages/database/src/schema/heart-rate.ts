import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

export const heartRateSamples = pgTable("heart_rate_samples", {
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  id: uuid("id").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true, precision: 3 }).notNull(),
  bpm: integer("bpm").notNull(),
}, (table) => [
  primaryKey({ columns: [table.userId, table.id] }),
  index("heart_rate_samples_user_recorded_at_idx").on(table.userId, table.recordedAt, table.id),
  check("heart_rate_samples_bpm_check", sql`${table.bpm} BETWEEN 1 AND 65535`),
]);
