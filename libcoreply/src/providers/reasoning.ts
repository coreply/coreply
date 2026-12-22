import { z } from "zod";

const reasoningLevel = z.enum([
  "provider-default", "none", "minimal", "low", "medium", "high", "xhigh", "max",
]);

const catalogModel = z.object({
  release_date: z.string().optional(),
  reasoning: z.boolean().optional(),
  reasoning_options: z.array(z.object({
    type: z.string(),
    values: z.array(z.string()).optional(),
  })).optional(),
});

export type ModelCatalog = Record<string, z.infer<typeof catalogModel>>;

export async function fetchProviderModels(id: string, signal: AbortSignal): Promise<ModelCatalog> {
  // models.dev publishes all providers and their model capabilities in one file.
  const response = await fetch("https://models.dev/api.json", { signal });
  if (!response.ok) throw new Error(`models.dev returned ${response.status}`);
  const catalog = await response.json();
  return z.record(z.string(), catalogModel).parse(catalog[id]?.models);
}

export function sortModelsByReleaseDate(models: ModelCatalog): string[] {
  const date = (id: string) => {
    const value = models[id]?.release_date;
    return value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) ? value : "";
  };
  return Object.keys(models).sort((a, b) => date(b).localeCompare(date(a)) || a.localeCompare(b));
}

export function reasoningOptions(model?: ModelCatalog[string]) {
  if (model?.reasoning === false) return ["provider-default"];
  const effortOptions = model?.reasoning_options?.filter(option => option.type === "effort") ?? [];
  if (!effortOptions.some(option => option.values?.length)) {
    return [...reasoningLevel.options];
  }
  const options = new Set(["provider-default"]);
  {
    for (const option of model?.reasoning_options ?? []) {
      if (option.type === "toggle") options.add("none");
      if (option.type === "effort") {
        for (const value of option.values ?? []) options.add(value);
      }
    }
  }
  return [...options];
}

// Keep legacy raw settings intact unless the user explicitly selects reasoning.
// Provider-specific options otherwise take precedence over the SDK's reasoning setting.
export function generationOptions(
  settings: { reasoning?: string; providerOptions?: string },
  provider?: string,
) {
  const providerOptions = settings.providerOptions ? JSON.parse(settings.providerOptions) : undefined;
  const reasoning = reasoningLevel.safeParse(settings.reasoning);
  if (!reasoning.success) return { providerOptions };

  for (const options of Object.values<Record<string, unknown>>(providerOptions ?? {})) {
    if (!options || typeof options !== "object") continue;
    delete options.reasoningEffort;
    delete options.thinking;
    delete options.reasoning;
    if (options.thinkingConfig && typeof options.thinkingConfig === "object") {
      const config = options.thinkingConfig as Record<string, unknown>;
      delete config.thinkingLevel;
      delete config.thinkingBudget;
    }
  }
  // The OpenRouter adapter reads its own namespace instead of SDK reasoning.
  if (provider === "openrouter" && reasoning.data !== "provider-default") {
    return {
      providerOptions: {
        ...providerOptions,
        openrouter: {
          ...providerOptions?.openrouter,
          reasoning: { effort: reasoning.data },
        },
      },
    };
  }
  return { providerOptions, reasoning: reasoning.data };
}
