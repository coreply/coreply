import { afterEach, expect, it, vi } from "vitest";
import { mistralStatefulProvider } from "./mistral";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("sends the Mistral session key in the chat request body and preserves other options", async () => {
  const bodies: unknown[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return Response.json({
      object: "chat.completion",
      choices: [{ index: 0, message: { role: "assistant", content: "Hello" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    });
  });

  const instance = mistralStatefulProvider.createInstance();
  const config = {
    ...mistralStatefulProvider.settingsDefaults,
    provider: { apiKey: "test-key" },
    model: "mistral-small-latest",
  };
  const messages = [{ role: "user" as const, content: "Hi" }];
  await instance.generateMessages(messages, config, undefined, "session-a");
  await instance.generateMessages(messages, {
    ...config,
    providerOptions: JSON.stringify({ mistral: { promptCacheKey: "static", safePrompt: true } }),
  }, undefined, "session-b");

  expect(bodies).toEqual([
    expect.objectContaining({ prompt_cache_key: "session-a" }),
    expect.objectContaining({ prompt_cache_key: "session-b", safe_prompt: true }),
  ]);
});
