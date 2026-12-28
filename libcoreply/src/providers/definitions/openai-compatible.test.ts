import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openaiCompatibleProvider, openaiCompatibleStatefulProvider } from "./openai-compatible";

const BROWSER_ACCESS_HEADER = "anthropic-dangerous-direct-browser-access";

const requests: { url: string; headers: Headers }[] = [];

beforeEach(() => {
  requests.length = 0;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    requests.push({ url: String(url), headers: new Headers(init.headers) });
    return Response.json({
      object: "chat.completion",
      choices: [{ index: 0, message: { role: "assistant", content: "Hi there" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.each([
  ["openaiCompatible", openaiCompatibleProvider],
  ["openaiCompatibleStateful", openaiCompatibleStatefulProvider],
] as const)("%s request headers", (_id, provider) => {
  const createConfig = (baseURL: string) => ({
    ...provider.settingsDefaults,
    model: "test-model",
    provider: { apiKey: "test-key", baseURL },
  });

  it.each(["https://api.anthropic.com/v1", "https://api.anthropic.com/v1/"])(
    "opts in to browser access on every request to %s",
    async (baseURL) => {
      const instance = provider.createInstance();
      await instance.request([], "Hi", createConfig(baseURL));
      await instance.request([], "Hi th", createConfig(baseURL));

      expect(requests).toHaveLength(2);
      for (const { url, headers } of requests) {
        expect(url).toBe("https://api.anthropic.com/v1/chat/completions");
        expect(headers.get(BROWSER_ACCESS_HEADER)).toBe("true");
        expect(headers.get("authorization")).toBe("Bearer test-key");
      }
    },
  );

  it.each([
    "https://api.openai.com/v1",
    "https://openrouter.ai/api/v1",
    "http://192.168.1.85:11434/v1",
    "https://api.anthropic.com.example.com/v1",
    "https://example.com/api.anthropic.com/v1",
  ])("does not send the Anthropic header to %s", async (baseURL) => {
    await provider.createInstance().request([], "Hi", createConfig(baseURL));

    expect(requests).toHaveLength(1);
    expect(requests[0]?.headers.has(BROWSER_ACCESS_HEADER)).toBe(false);
    expect(requests[0]?.headers.get("authorization")).toBe("Bearer test-key");
  });
});

it("keeps the session affinity header alongside the Anthropic header", async () => {
  await openaiCompatibleStatefulProvider.createInstance().request([], "Hi", {
    ...openaiCompatibleStatefulProvider.settingsDefaults,
    model: "test-model",
    provider: { apiKey: "test-key", baseURL: "https://api.anthropic.com/v1" },
    sessionAffinityHeader: "x-session-id",
  });

  expect(requests[0]?.headers.get(BROWSER_ACCESS_HEADER)).toBe("true");
  expect(requests[0]?.headers.get("x-session-id")).toEqual(expect.any(String));
});
