import type { Autumn } from "autumn-js";
import { Hono, type ExecutionContext } from "hono";
import { HTTPException } from "hono/http-exception";
import {
  deserializeContext,
  generateGenericProfile,
  renderStatefulInput,
} from "libcoreply";
import { cloudHttpRequestSchema } from "libcoreply/src/providers/cloud-http-protocol";
import type { StatefulInput } from "libcoreply/src/providers/stateful-session";
import { auth } from "./auth";
import { featureId } from "./billing";
import { createSessionRuntime, trackModelResponse } from "./suggestions";

export async function checkSuggestionAccess(
  cache: Env["SUGGESTION_ACCESS"],
  autumn: Autumn,
  customerId: string,
  ctx: ExecutionContext,
) {
  const cached = await cache.get<number>(customerId, "json");
  if (cached !== null && cached > Date.now()) return;

  const access = await autumn.check({
    customerId,
    featureId,
    requiredBalance: 0.0001,
  });
  if (!access.allowed) {
    throw new HTTPException(403, {
      message: "Your usage limit has been reached.",
    });
  }
  // A missing balance isn't a zero balance. This feature is a metered credit
  // pool, so an approval without its balance is an unexpected response.
  if (!access.balance)
    throw new Error("The access check did not return a credit balance.");
  const ttl = access.balance.remaining > 0.001 ? 120 : 60;
  const expiresAt = Date.now() + ttl * 1000;
  ctx.waitUntil(
    cache
      .put(customerId, JSON.stringify(expiresAt), { expirationTtl: ttl })
      .catch(() => {
        console.error("Cloud access cache write failed");
      }),
  );
}

export const suggestionsHttp = new Hono<{
  Bindings: Env;
  Variables: { session: typeof auth.$Infer.Session };
}>();

suggestionsHttp.post("/", async (c) => {
  c.header("Cache-Control", "no-store");
  const parsed = cloudHttpRequestSchema.safeParse(
    await c.req.json().catch(() => null),
  );
  if (!parsed.success)
    return c.json({ error: "Invalid suggestion request." }, 400);
  const request = parsed.data;
  try {
    const user = c.get("session").user;
    const { autumn, provider, settings, modelId } = createSessionRuntime(c.env);
    await checkSuggestionAccess(c.env.SUGGESTION_ACCESS, autumn, user.id, c.executionCtx);
    const profile = generateGenericProfile("coreply-cloud", "Coreply Cloud");
    const render = (requestInput: StatefulInput) =>
      renderStatefulInput(requestInput, settings.generateText, () => {
        if (requestInput.contextUpdate.type === "none") return "";
        return requestInput.contextUpdate.contexts
          .map((context) => deserializeContext(context, profile).renderPrompt())
          .join("");
      });
    const messages = [
      ...request.history.flatMap(({ requestInput, recordData }) => [
        render(requestInput),
        { role: "assistant" as const, content: recordData },
      ]),
      render(request.requestInput),
    ];
    const result = await provider.generateMessages(
      messages,
      settings,
      undefined,
      request.sessionAffinityId,
      {
        onModelResponse(response) {
          c.executionCtx.waitUntil(
            trackModelResponse(
              autumn,
              user.id,
              modelId,
              response,
              {},
            ).catch(() => {
              console.error("Cloud token tracking failed");
            }),
          );
        },
      },
    );
    console.info("Cloud HTTP suggestion completed");
    return c.json({ suggestion: result.text });
  } catch (error) {
    if (error instanceof HTTPException)
      return c.json({ error: error.message }, error.status);
    console.error("Cloud HTTP suggestion failed", {
      error: error instanceof Error ? error.name : "UnknownError",
    });
    return c.json(
      { error: "Couldn't generate a suggestion. Please try again." },
      503,
    );
  }
});
