import { createAzure } from "@ai-sdk/azure";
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
  resourceName: z.string().optional().describe("Azure OpenAI resource name, used when base URL is not provided"),
  apiKey: z.string().optional().describe("Azure OpenAI API key").meta({ feature: "password" }),
  baseURL: z.url({ protocol: /^https?$/ }).optional().describe("Full Azure OpenAI base URL (optional)").meta({ isAdvancedSettings: true }),
  apiVersion: z.string().optional().describe("Azure OpenAI API version to use for requests").meta({ isAdvancedSettings: true }),
}), createProviderOptionsSchema()).extend({
  model: z.string().describe(/* i18n */ "Model ID to use for text generation"),
});

const config = {
  name: "Azure",
  description: /* i18n */ "Use Coreply with an Azure API key.",
  deprecatedDescription: /* i18n */ "Use Coreply with an Azure API key. Use the new Azure provider instead.",
  settingsSchema,
  settingsDefaults: {
    provider: {},
    generateText: { ...generateTextDefaults },
    providerOptions: '{"azure": {"reasoningEffort": "none"}}',
  },
  createModel(settings: z.output<typeof settingsSchema>) {
    return createAzure(settings.provider)(settings.model);
  },
};

export const azureProvider = defineStatelessAIProvider(config);
const statefulSettingsSchema = settingsSchema.extend({ generateText: createStatefulGenerateTextSchema() });

class AzureStatefulProviderInstance extends StatefulAIProviderInstance<z.output<typeof statefulSettingsSchema>> {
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
          azure: {
            ...(providerOptions?.azure ?? providerOptions?.openai),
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

export const azureStatefulProvider = {
  ...defineStatefulAIProvider({
    ...config,
    settingsSchema: statefulSettingsSchema,
    settingsDefaults: { ...config.settingsDefaults, generateText: statefulGenerateTextDefaults },
  }),
  createInstance(options?: ProviderInstanceOptions) {
    return new AzureStatefulProviderInstance(
      statefulSettingsSchema,
      config.createModel,
      options?.onModelResponse,
    );
  },
};
