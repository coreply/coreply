import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchProviderModels, generationOptions, reasoningOptions } from "./reasoning";
import { providerDefinitions } from "./index";

describe("model reasoning", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("loads only the selected catalog and deduplicates toggle and effort options", async () => {
    const models = {
      toggle: { reasoning: true, reasoning_options: [{ type: "toggle" }] },
      both: { reasoning: true, reasoning_options: [
        { type: "toggle" }, { type: "effort", values: ["none", "low", "high"] },
      ] },
      plain: { reasoning: false },
    };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      openai: { models }, google: { models: { unrelated: {} } },
    })));
    const catalog = await fetchProviderModels("openai", new AbortController().signal);
    expect(catalog).toEqual(models);
    expect(reasoningOptions(catalog.toggle)).toEqual(["provider-default", "none", "minimal", "low", "medium", "high", "xhigh", "max"]);
    expect(reasoningOptions(catalog.both)).toEqual(["provider-default", "none", "low", "high"]);
    expect(reasoningOptions(catalog.plain)).toEqual(["provider-default"]);
    expect(reasoningOptions(catalog.custom)).toEqual(["provider-default", "none", "minimal", "low", "medium", "high", "xhigh", "max"]);
    expect(reasoningOptions({ reasoning: true, reasoning_options: [{ type: "effort", values: [] }] })).toEqual(reasoningOptions(catalog.custom));
  });

  it("round trips custom IDs and unrecognized saved reasoning", () => {
    const provider = providerDefinitions.openai;
    const settings = {
      ...provider.settingsDefaults,
      provider: { apiKey: "test" },
      model: "custom/model",
      reasoning: "legacy-level",
    };
    expect(provider.settingsSchema.parse(settings)).toEqual(settings);
    expect(generationOptions(settings).reasoning).toBeUndefined();
  });

  it("respects legacy options until reasoning is explicitly selected", () => {
    const options = { openai: { reasoningEffort: "low", store: false } };
    const providerOptions = JSON.stringify(options);
    expect(generationOptions({ providerOptions }).providerOptions).toEqual(options);
    expect(generationOptions({ providerOptions, reasoning: "high" })).toEqual({
      reasoning: "high", providerOptions: { openai: { store: false } },
    });
    expect(generationOptions({ reasoning: "none" }, "openrouter")).toEqual({
      providerOptions: { openrouter: { reasoning: { effort: "none" } } },
    });
  });
});
