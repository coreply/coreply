import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { z } from "zod";
import { defineStatefulAIProvider } from "../ai-definition";
import {
  createAISettingsSchema,
  createProviderOptionsSchema,
  createStatefulGenerateTextSchema,
  statefulGenerateTextDefaults,
} from "../settings";

const settingsSchema = createAISettingsSchema(z.object({
  apiKey: z.string().describe("TrustedRouter API key").meta({ feature: "password" }),
  baseURL: z.url({ protocol: /^https?$/ }).optional().describe("Custom TrustedRouter API base URL (optional)").meta({ isAdvancedSettings: true }),
}), createProviderOptionsSchema('Raw JSON object passed directly to AI SDK providerOptions. Include the provider namespace in the object key. For example, {"trustedrouter": {"reasoningEffort": "none"}} turns reasoning off on models that support it'))
  .extend({ generateText: createStatefulGenerateTextSchema() });

export const trustedrouterStatefulProvider = defineStatefulAIProvider({
  name: "TrustedRouter",
  description: /* i18n */ "Use Coreply with a TrustedRouter API key.",
  settingsSchema,
  settingsDefaults: {
    provider: {},
    generateText: statefulGenerateTextDefaults,
    providerOptions: undefined,
  },
  createModel(settings: z.output<typeof settingsSchema>) {
    return createOpenAICompatible({
      name: "trustedrouter",
      apiKey: settings.provider.apiKey,
      baseURL: settings.provider.baseURL ?? "https://api.trustedrouter.com/v1",
      headers: { "HTTP-Referer": "https://coreply.app", "X-Title": "Coreply" },
    })(settings.model);
  },
});
