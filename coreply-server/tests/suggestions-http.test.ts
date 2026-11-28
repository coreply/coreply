import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";

const mocks = vi.hoisted(() => ({
  generate: vi.fn(), check: vi.fn(), track: vi.fn(),
}));

vi.mock("../src/worker/suggestions", () => ({
  createSessionRuntime: () => ({
    autumn: { check: mocks.check }, provider: { generateMessages: mocks.generate }, modelId: "custom/test",
    settings: { generateText: {
      typingTemplate: "typing={{{currentSentence}}}|invalid={{previousResponseInvalid}}",
      contextAppendTemplate: "{{#renderedContextPrompt}}APPEND {{{renderedContextPrompt}}}{{/renderedContextPrompt}}{{#completedSentencesChanged}}DONE {{{completedSentences}}}{{/completedSentencesChanged}}",
    } },
  }),
  trackModelResponse: mocks.track,
}));
import { suggestionsHttp } from "../src/worker/suggestions-http";

const requestInput = {
  contextUpdate: { type: "initial", contexts: [{ type: "chat", data: { turns: [{ userSent: false, messages: [{ body: "Hello" }] }] } }] },
  typing: "Done. Hi", completedSentencesChanged: true, lastTurnUserSent: false, previousResponseInvalid: false,
};
const request = { sessionAffinityId: "d8767466-e44f-4dbc-b12c-3707832bad9f", history: [], requestInput };

function app() {
  return new Hono().use("*", async (c, next) => {
    c.set("session", { user: { id: "user" } });
    await next();
  }).route("/", suggestionsHttp);
}

function post(body: unknown) {
  return app().request("/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, {
    SUGGESTION_ACCESS: { get: vi.fn().mockResolvedValue(null), put: vi.fn().mockResolvedValue(undefined) },
  }, { waitUntil: vi.fn(), passThroughOnException: vi.fn() });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.generate.mockResolvedValue({ text: "Hi there" });
  mocks.check.mockResolvedValue({ allowed: true, balance: { remaining: 1 } });
  mocks.track.mockResolvedValue(undefined);
});

describe("HTTP suggestion endpoint", () => {
  it("renders structured context and typing on the server", async () => {
    const response = await post(request);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ suggestion: "Hi there" });
    const messages = mocks.generate.mock.calls[0][0];
    expect(messages).toHaveLength(1);
    expect(messages[0].content[0].text).toContain("Hello");
    expect(messages[0].content[0].text).toContain("DONE Done. ");
    expect(messages[0].content[0].text).toContain("typing=Hi|invalid=false");
    expect(mocks.check).toHaveBeenCalledWith({ customerId: "user", featureId: "standard_ai_usage", requiredBalance: 0.0001 });
    expect(mocks.generate.mock.calls[0][3]).toBe(request.sessionAffinityId);
  });

  it("reconstructs invalid output followed by a correction prompt without repeating context", async () => {
    const response = await post({ ...request,
      history: [{ requestInput, recordData: "Wrong" }],
      requestInput: { ...requestInput, contextUpdate: { type: "none" }, completedSentencesChanged: false, previousResponseInvalid: true },
    });
    expect(response.status).toBe(200);
    const messages = mocks.generate.mock.calls[0][0];
    expect(messages).toHaveLength(3);
    expect(messages[1]).toEqual({ role: "assistant", content: "Wrong" });
    expect(messages[2].content[0].text).toBe("typing=Hi|invalid=true");
  });

  it("tracks each actual generation, not the replayed history", async () => {
    mocks.generate.mockImplementationOnce(async (_messages, _settings, _profile, _affinity, options) => {
      options.onModelResponse({ usage: "test" });
      return { text: "Hi there" };
    });
    expect((await post(request)).status).toBe(200);
    expect(mocks.track).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid JSON/schema without generating", async () => {
    expect((await post({ requestInput: "bad" })).status).toBe(400);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("returns an access denial without calling the model", async () => {
    mocks.check.mockResolvedValueOnce({ allowed: false, balance: { remaining: 0 } });
    const response = await post(request);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Your usage limit has been reached." });
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("does not expose upstream errors", async () => {
    mocks.generate.mockRejectedValueOnce(new Error("secret provider credential"));
    const response = await post(request);
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("secret provider credential");
  });
});
