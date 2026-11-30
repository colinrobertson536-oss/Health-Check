import { z } from "zod";
import { and, asc, eq, gte, inArray } from "drizzle-orm";
import { dataSources, observations } from "@openvitals/database";
import { createRouter, protectedProcedure } from "../init";

/** Metrics shown on the Heart page, in display order. */
export const HEART_METRICS = [
  "resting_heart_rate",
  "hrv_rmssd",
  "recovery_score",
  "heart_rate_avg_daily",
  "heart_rate_max_daily",
  "spo2",
  "respiratory_rate",
] as const;

export const heartRouter = createRouter({
  overview: protectedProcedure
    .input(
      z.object({
        /** Days of history to return; null = everything. */
        days: z.number().int().min(7).max(36500).nullable().default(90),
      }),
    )
    .query(async ({ ctx, input }) => {
      const conditions = [
        eq(observations.userId, ctx.userId),
        inArray(observations.metricCode, [...HEART_METRICS]),
      ];
      if (input.days != null) {
        conditions.push(
          gte(
            observations.observedAt,
            new Date(Date.now() - input.days * 24 * 60 * 60 * 1000),
          ),
        );
      }

      const rows = await ctx.db
        .select({
          metricCode: observations.metricCode,
          value: observations.valueNumeric,
          unit: observations.unit,
          observedAt: observations.observedAt,
          provider: dataSources.provider,
        })
        .from(observations)
        .leftJoin(dataSources, and(
          eq(observations.dataSourceId, dataSources.id),
          eq(observations.userId, dataSources.userId),
          eq(dataSources.type, "integration"),
        ))
        .where(and(...conditions))
        .orderBy(asc(observations.observedAt))
        .limit(40_000);

      const series: Record<
        string,
        { date: string; value: number; unit: string | null; provider: string | null }[]
      > = Object.fromEntries(HEART_METRICS.map((m) => [m, []]));

      for (const r of rows) {
        if (r.value == null) continue;
        series[r.metricCode]?.push({
          date: r.observedAt.toISOString(),
          value: r.value,
          unit: r.unit,
          provider: r.provider,
        });
      }

      return { series };
    }),
});
