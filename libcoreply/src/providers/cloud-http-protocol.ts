import { z } from "zod";
import { cloudContextSchema } from "./cloud-protocol";

export const statefulInputSchema = z.object({
  contextUpdate: z.discriminatedUnion("type", [
    z.object({ type: z.literal("initial"), contexts: z.array(cloudContextSchema) }),
    z.object({ type: z.literal("append"), contexts: z.array(cloudContextSchema) }),
    z.object({ type: z.literal("none") }),
  ]),
  typing: z.string(),
  completedSentencesChanged: z.boolean(),
  lastTurnUserSent: z.boolean(),
  previousResponseInvalid: z.boolean(),
});

export const cloudHttpRequestSchema = z.object({
  sessionAffinityId: z.uuid(),
  history: z.array(z.object({ requestInput: statefulInputSchema, recordData: z.string() })),
  requestInput: statefulInputSchema,
});

export const cloudHttpResponseSchema = z.object({ suggestion: z.string() });
export const cloudHttpErrorSchema = z.object({ error: z.string() });
