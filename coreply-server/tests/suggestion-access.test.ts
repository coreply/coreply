import { afterEach, describe, expect, it, vi } from "vitest";
import { Autumn } from "autumn-js";
vi.mock("../src/worker/suggestions", () => ({
  createSessionRuntime: vi.fn(),
  trackModelResponse: vi.fn(),
}));
import { checkSuggestionAccess } from "../src/worker/suggestions-http";

function setup() {
  const cache = {
    get: vi.fn<Env["SUGGESTION_ACCESS"]["get"]>().mockResolvedValue(null),
    put: vi.fn<Env["SUGGESTION_ACCESS"]["put"]>().mockResolvedValue(),
  };
  const autumn = new Autumn({ secretKey: "test", xApiVersion: "2.3.0" });
  const check = vi.spyOn(autumn, "check");
  const waitUntil = vi.fn();
  // Pick only the platform capabilities this function needs.
  return { cache, autumn, check, waitUntil };
}

function accessResult(allowed: boolean, remaining: number) {
  return {
    allowed,
    customerId: "user",
    flag: null,
    balance: {
      featureId: "standard_ai_usage", granted: 1, remaining, usage: 1 - remaining,
      unlimited: false, overageAllowed: false, maxPurchase: null, nextResetAt: null,
    },
  };
}

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe("suggestion access cache", () => {
  it.each([[0.0011, 120], [0.001, 60], [0.0005, 60], [0, 60]])("caches an approval with remaining=%s for %s seconds", async (remaining, ttl) => {
    const { cache, autumn, check, waitUntil } = setup();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-28T00:00:00Z"));
    check.mockResolvedValue(accessResult(true, remaining));
    await checkSuggestionAccess(cache, autumn, "user", { waitUntil });
    expect(check).toHaveBeenCalledWith({ customerId: "user", featureId: "standard_ai_usage", requiredBalance: 0.0001 });
    expect(cache.put).toHaveBeenCalledWith("user", JSON.stringify(Date.now() + ttl * 1000), { expirationTtl: ttl });
    await Promise.all(waitUntil.mock.calls.map(([promise]) => promise));
  });

  it("uses a fresh approval without extending its lifetime", async () => {
    const { cache, autumn, check, waitUntil } = setup();
    cache.get.mockResolvedValue(Date.now() + 10_000);
    await checkSuggestionAccess(cache, autumn, "user", { waitUntil });
    expect(check).not.toHaveBeenCalled();
    expect(cache.put).not.toHaveBeenCalled();
  });

  it("rechecks an expired approval even if KV still returns it", async () => {
    const { cache, autumn, check, waitUntil } = setup();
    cache.get.mockResolvedValue(Date.now() - 1);
    check.mockResolvedValue(accessResult(false, 100));
    await expect(checkSuggestionAccess(cache, autumn, "user", { waitUntil })).rejects.toThrow("usage limit");
    expect(cache.put).not.toHaveBeenCalled();
  });

  it("does not cache access denials or check errors", async () => {
    const { cache, autumn, check, waitUntil } = setup();
    check.mockResolvedValueOnce(accessResult(false, 0));
    await expect(checkSuggestionAccess(cache, autumn, "user", { waitUntil })).rejects.toThrow("usage limit");
    check.mockRejectedValueOnce(new Error("Unavailable"));
    await expect(checkSuggestionAccess(cache, autumn, "user", { waitUntil })).rejects.toThrow("Unavailable");
    expect(cache.put).not.toHaveBeenCalled();
  });

  it("does not treat an absent credit balance as zero", async () => {
    const { cache, autumn, check, waitUntil } = setup();
    check.mockResolvedValueOnce({ allowed: true, customerId: "user", balance: null, flag: null });
    await expect(checkSuggestionAccess(cache, autumn, "user", { waitUntil })).rejects.toThrow("credit balance");
    expect(cache.put).not.toHaveBeenCalled();
  });

  it("does not fail approved generation when the background cache write fails", async () => {
    const { cache, autumn, check, waitUntil } = setup();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    check.mockResolvedValueOnce(accessResult(true, 1));
    cache.put.mockRejectedValueOnce(new Error("KV write failed"));
    await expect(checkSuggestionAccess(cache, autumn, "user", { waitUntil })).resolves.toBeUndefined();
    await Promise.all(waitUntil.mock.calls.map(([promise]) => promise));
    expect(log).toHaveBeenCalledWith("Cloud access cache write failed");
  });
});
