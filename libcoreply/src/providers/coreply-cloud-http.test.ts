import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatContextImpl } from "../context/chat";
import { generateGenericProfile } from "../profile";
import { cloudHttpRequestSchema } from "./cloud-http-protocol";
import { CoreplyCloudHttpInstance } from "./coreply-cloud-http";
import { providerDefinitions } from "./index";

function context() {
  return new ChatContextImpl(generateGenericProfile("test", "Test"), {
    turns: [{ userSent: false, messages: [{ body: "Hello" }] }],
  });
}

function transport(...suggestions: string[]) {
  const requests: ReturnType<typeof cloudHttpRequestSchema.parse>[] = [];
  const fetchMock = vi.fn(async (_url: URL, options: RequestInit) => {
    requests.push(cloudHttpRequestSchema.parse(JSON.parse(String(options.body))));
    return Response.json({ suggestion: suggestions.shift() });
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("WebSocket", vi.fn(() => { throw new Error("Unexpected WebSocket"); }));
  return { requests, fetchMock };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Coreply Cloud HTTP transport", () => {
  it("is the registered cloud provider and sends structured data, not prompts", async () => {
    const { requests, fetchMock } = transport("Hi there");
    const provider = providerDefinitions.coreplyCloudStateful.createInstance({ cloudUrl: "https://cloud.example.com" });
    const chat = context();
    const render = vi.spyOn(chat, "renderPrompt");
    expect(provider).toBeInstanceOf(CoreplyCloudHttpInstance);
    await expect(provider.request([chat], "Hi")).resolves.toBe("Hi there");
    expect(render).not.toHaveBeenCalled();
    expect(requests[0].history).toEqual([]);
    expect(requests[0].requestInput.contextUpdate).toEqual({ type: "initial", contexts: [chat.toJSON()] });
    expect(requests[0].requestInput.typing).toBe("Hi");
    expect(fetchMock).toHaveBeenCalledWith(new URL("https://cloud.example.com/api/suggestions"), expect.objectContaining({
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
    }));
    expect(WebSocket).not.toHaveBeenCalled();
  });

  it("sends self-contained history and only strict context deltas", async () => {
    const { requests } = transport("Hi one", "Hi two", "Hi three", "Hi three more");
    const provider = new CoreplyCloudHttpInstance("https://cloud.example.com");
    const chat = context();
    await provider.request([chat], "Hi");
    chat.data.turns[0].messages.push({ body: "New message" });
    await provider.request([chat], "Hi");
    await provider.request([chat], "Hi t");
    await provider.request([chat], "Hi th");
    expect(requests[1].history).toHaveLength(1);
    expect(requests[1].requestInput.contextUpdate).toEqual({ type: "append", contexts: [{ type: "chat", data: {
      turns: [{ userSent: false, messages: [{ body: "New message" }] }],
    } }] });
    expect(requests[2].history).toHaveLength(2);
    expect(requests[2].requestInput.contextUpdate).toEqual({ type: "none" });
    expect(requests[3].history).toHaveLength(2);
    expect(requests[3].sessionAffinityId).toBe(requests[0].sessionAffinityId);
    expect(requests[0].requestInput.contextUpdate).toEqual({ type: "initial", contexts: [{ type: "chat", data: {
      turns: [{ userSent: false, messages: [{ body: "Hello" }] }],
    } }] });
  });

  it("includes invalid model output followed by a correction input", async () => {
    const { requests } = transport("wrong prefix", "World again", "World tomorrow");
    const provider = new CoreplyCloudHttpInstance("http://localhost:5173");
    await expect(provider.request([], "Done. World")).resolves.toBe("Done. World again");
    expect(requests[1].history[0].recordData).toBe("wrong prefix");
    expect(requests[1].requestInput.previousResponseInvalid).toBe(true);
    expect(requests[1].requestInput.completedSentencesChanged).toBe(false);
    expect(requests[1].requestInput.contextUpdate).toEqual({ type: "none" });
    await provider.request([], "Done. World t");
    expect(requests[2].history.map(({ recordData }) => recordData)).toEqual(["wrong prefix", "World again"]);
  });

  it("resets history for changed screen/chat content and completed sentences", async () => {
    const { requests } = transport("Hi one", "Hi two", "World again");
    const provider = new CoreplyCloudHttpInstance("https://cloud.example.com");
    const chat = context();
    await provider.request([chat], "Hi");
    chat.data.turns[0].messages[0].body = "Edited";
    await provider.request([chat], "Hi");
    await provider.request([chat], "Done. World");
    expect(requests[1].history).toEqual([]);
    expect(requests[1].requestInput.contextUpdate.type).toBe("initial");
    expect(requests[2].history).toHaveLength(1);
    expect(requests[2].requestInput.completedSentencesChanged).toBe(true);
  });

  it("works after an idle period without a reconnect or token request", async () => {
    const { fetchMock } = transport("Hi one", "Hi two");
    const provider = new CoreplyCloudHttpInstance("https://cloud.example.com");
    await provider.request([], "Hi");
    vi.useFakeTimers();
    await vi.advanceTimersByTimeAsync(120_000);
    await provider.request([], "Hi t");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(WebSocket).not.toHaveBeenCalled();
  });

  it.each([401, 403, 503])("does not retry HTTP errors or commit failed context updates, status=%s", async (status) => {
    const { requests, fetchMock } = transport("Hi one", "Hi two");
    const provider = new CoreplyCloudHttpInstance("https://cloud.example.com");
    const chat = context();
    await provider.request([chat], "Hi");
    chat.data.turns[0].messages.push({ body: "New" });
    fetchMock.mockResolvedValueOnce(Response.json({ error: "Denied" }, { status }));
    await expect(provider.request([chat], "Hi")).rejects.toThrow(status === 401 ? "authenticate" : "Denied");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await provider.request([chat], "Hi");
    expect(requests.at(-1)?.requestInput.contextUpdate.type).toBe("append");
  });

  it("does not commit stale responses over newer context branches", async () => {
    let resolveOld: ((response: Response) => void) | undefined;
    const { requests, fetchMock } = transport("New reply", "New result");
    fetchMock.mockImplementationOnce(async () => new Promise<Response>((resolve) => { resolveOld = resolve; }));
    const provider = new CoreplyCloudHttpInstance("https://cloud.example.com");
    const chat = context();
    const old = provider.request([chat], "Old");
    chat.data.turns[0].messages[0].body = "Changed";
    await provider.request([chat], "New");
    resolveOld?.(Response.json({ suggestion: "Old reply" }));
    await old;
    await provider.request([chat], "New r");
    expect(requests.at(-1)?.history.map(({ recordData }) => recordData)).toEqual(["New reply"]);
  });

  it("aborts pending requests on disposal", async () => {
    vi.stubGlobal("fetch", vi.fn((_url: URL, options: RequestInit) => new Promise<Response>((_resolve, reject) => {
      options.signal?.addEventListener("abort", () => reject(new Error("Aborted")));
    })));
    const provider = new CoreplyCloudHttpInstance("https://cloud.example.com");
    const request = provider.request([], "Hi");
    provider.dispose();
    await expect(request).rejects.toThrow("Aborted");
    await expect(provider.request([], "Hi")).rejects.toThrow("closed");
  });
});
