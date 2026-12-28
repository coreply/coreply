import { afterEach, expect, it, vi } from "vitest";
import { ChatContextImpl } from "../context/chat";
import { providerDefinitions } from "./index";

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  [undefined, "https://api.trustedrouter.com/v1/chat/completions"],
  ["https://example.com/v1", "https://example.com/v1/chat/completions"],
])("requests TrustedRouter suggestions with base URL %s", async (baseURL, expectedURL) => {
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => Response.json({
    id: "test",
    created: 0,
    model: "anthropic/claude-haiku-5.5",
    choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "Hi there" } }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  }));
  vi.stubGlobal("fetch", fetchMock);
  const provider = providerDefinitions.trustedrouterStateful;
  const context = new ChatContextImpl(
    { id: "chat", platform: "web", dropRule: { differentProfile: 0, sameProfile: 1 }, matchingRule: ".*", contextExtractors: [] },
    { turns: [{ userSent: false, messages: [{ body: "Hello" }] }] },
  );

  const suggestion = await provider.createInstance().request([context], "Hi", {
    ...provider.settingsDefaults,
    model: "anthropic/claude-haiku-5.5",
    provider: { apiKey: "test-key", baseURL },
    providerOptions: '{"trustedrouter": {"reasoningEffort": "none"}}',
  });

  expect(suggestion).toBe("Hi there");
  const [url, init] = fetchMock.mock.calls[0]!;
  expect(url).toBe(expectedURL);
  const headers = new Headers(init.headers);
  expect(headers.get("Authorization")).toBe("Bearer test-key");
  expect(headers.get("X-Title")).toBe("Coreply");
  expect(headers.get("HTTP-Referer")).toBe("https://coreply.app");
  expect(JSON.parse(init.body as string)).toMatchObject({
    model: "anthropic/claude-haiku-5.5",
    reasoning_effort: "none",
  });
});
