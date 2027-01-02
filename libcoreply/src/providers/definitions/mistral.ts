import { createMistral } from "@ai-sdk/mistral";
import type { ModelMessage } from "ai";
import { z } from "zod";
import { defineStatelessAIProvider, defineStatefulAIProvider } from "../ai-definition";
import type { ProviderInstanceOptions } from "../instance";
import { StatefulAIProviderInstance } from "../stateful";
import {
  createAISettingsSchema,
  createProviderOptionsSchema,
  createStatefulGenerateTextSchema,
  generateTextDefaults,
  statefulGenerateTextDefaults,
} from "../settings";

const settingsSchema = createAISettingsSchema(z.object({
  apiKey: z.string().describe("Mistral API key").meta({ feature: "password" }),
  baseURL: z.url({ protocol: /^https?$/ }).optional().describe("Custom Mistral API base URL (optional)").meta({ isAdvancedSettings: true }),
}), createProviderOptionsSchema('Raw JSON object passed directly to AI SDK providerOptions. Include the provider namespace in the object key, for example {"mistral": {...}}'));

const config = {
  name: "Mistral",
  description: /* i18n */ "Use Coreply with a Mistral API key.",
  deprecatedDescription: /* i18n */ "Use Coreply with a Mistral API key. Use the new Mistral provider instead.",
  settingsSchema,
  settingsDefaults: {
    provider: {},
    generateText: { ...generateTextDefaults },
    providerOptions: '{"mistral": {"reasoningEffort": "low"}}',
  },
  createModel(settings: z.output<typeof settingsSchema>) {
    return createMistral(settings.provider)(settings.model);
  },
};

export const mistralProvider = defineStatelessAIProvider(config);
const statefulSettingsSchema = settingsSchema.extend({ generateText: createStatefulGenerateTextSchema() });

class MistralStatefulProviderInstance extends StatefulAIProviderInstance<z.output<typeof statefulSettingsSchema>> {
  override async generateMessages(
    messages: ModelMessage[],
    providerConfig: Record<string, unknown>,
    profileSystemPrompt: string | undefined,
    sessionAffinityId: string,
    options?: ProviderInstanceOptions,
  ) {
    const settings = statefulSettingsSchema.parse(providerConfig);
    const providerOptions = settings.providerOptions
      ? JSON.parse(settings.providerOptions)
      : undefined;
    return super.generateMessages(
      messages,
      {
        ...settings,
        providerOptions: JSON.stringify({
          ...providerOptions,
          mistral: {
            ...providerOptions?.mistral,
            promptCacheKey: sessionAffinityId,
          },
        }),
      },
      profileSystemPrompt,
      sessionAffinityId,
      options,
    );
  }
}

export const mistralStatefulProvider = {
  ...defineStatefulAIProvider({
    ...config,
    settingsSchema: statefulSettingsSchema,
    settingsDefaults: { ...config.settingsDefaults, generateText: statefulGenerateTextDefaults },
  }),
  createInstance(options?: ProviderInstanceOptions) {
    return new MistralStatefulProviderInstance(
      statefulSettingsSchema,
      config.createModel,
      options?.onModelResponse,
    );
  },
};
