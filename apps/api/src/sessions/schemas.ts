import { z } from "zod";
import { isTimeZone, recurrences } from "./recurrence";

// Keep in step with apps/mobile/src/lib/events.ts (which adds labels and icons).
export const outdoorActivities = [
  "volleyball", "basketball", "football", "soccer", "cricket", "tennis", "pickleball",
  "running", "cycling", "hiking", "frisbee", "golf", "skateboarding", "outdoor_other",
] as const;
export const indoorActivities = [
  "chess", "board_games", "pottery", "karaoke", "bar_hopping", "painting", "dnd",
  "video_games", "bowling", "climbing", "trivia", "dancing", "indoor_other",
] as const;
// "other" predates the indoor/outdoor split; existing rows still carry it.
export const activityTypes = [...outdoorActivities, ...indoorActivities, "other"] as const;

export const locationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyM: z.number().min(0).max(500).default(0),
});

export const createSessionSchema = z
  .object({
    title: z.string().trim().min(3).max(100),
    activityType: z.enum(activityTypes),
    description: z.string().trim().max(500).optional(),
    scheduledAt: z.string().datetime({ offset: true }),
    durationMinutes: z.number().int().min(15).max(720).default(120),
    broadcastRadiusM: z.number().int().min(50).max(1000).default(150),
    checkinRadiusM: z.number().int().min(10).max(200).default(40),
    shutoffRadiusM: z.number().int().min(100).max(5000).default(300),
    groupId: z.string().uuid().optional(),
    recurrence: z.enum(recurrences).default("none"),
    // Local weekdays, 0 = Sunday; only used by weekly events (empty = the event's own weekday).
    repeatDays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    timezone: z.string().max(64).refine(isTimeZone, "Unknown time zone").default("UTC"),
    anchor: locationSchema,
  })
  .superRefine((session, ctx) => {
    if (session.checkinRadiusM > session.broadcastRadiusM) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Check-in radius cannot exceed broadcast radius",
        path: ["checkinRadiusM"],
      });
    }
    if (session.broadcastRadiusM > session.shutoffRadiusM) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Shutoff radius must be at least the broadcast radius",
        path: ["shutoffRadiusM"],
      });
    }
  });

export const nearbySessionsSchema = z.object({
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  radiusM: z.coerce.number().int().min(100).max(50000).default(5000),
});