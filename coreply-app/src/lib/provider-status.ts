import { providerDefinitions } from "libcoreply";

export type ProviderId = keyof typeof providerDefinitions;
export const cloudId = "coreplyCloudStateful";
export const providerIds = Object.keys(providerDefinitions) as ProviderId[];

export function providerStatus(
  id: ProviderId,
  config: Record<string, unknown> | null,
) {
  if (config == null) return "unconfigured";
  const { settingsSchema, settingsDefaults } = providerDefinitions[id];
  // Older versions saved the defaults just by opening the provider picker.
  if (JSON.stringify(config) === JSON.stringify(settingsDefaults))
    return "unconfigured";
  return settingsSchema.safeParse(config).success ? "configured" : "incomplete";
}
