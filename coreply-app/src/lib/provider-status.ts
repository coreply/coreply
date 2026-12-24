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
  const parsed = settingsSchema.safeParse(config);
  if (!parsed.success) return "incomplete";

  // The SDK leaves credentials optional when it can read environment variables.
  // The mobile app and extension need credentials in the saved configuration.
  if (id === "azure" || id === "azureStateful") {
    const { provider } = providerDefinitions.azure.settingsSchema.parse(config);
    if (
      !provider.apiKey?.trim() ||
      !(provider.resourceName?.trim() || provider.baseURL)
    )
      return "incomplete";
  }
  if (id === "googleVertex" || id === "googleVertexStateful") {
    const { provider } =
      providerDefinitions.googleVertex.settingsSchema.parse(config);
    const account = provider.googleCredentials;
    if (
      !provider.apiKey?.trim() &&
      !(
        account?.clientEmail.trim() &&
        account.privateKey.trim() &&
        provider.location?.trim() &&
        provider.project?.trim()
      )
    )
      return "incomplete";
  }
  const data = parsed.data;
  if (
    "provider" in data &&
    "apiKey" in data.provider &&
    !data.provider.apiKey?.trim() &&
    id !== "googleVertex" &&
    id !== "googleVertexStateful"
  )
    return "incomplete";
  if ("request" in data && !data.request.model.trim()) return "incomplete";
  if ("model" in data && !data.model.trim()) return "incomplete";
  if (typeof config.name === "string" && !config.name.trim())
    return "incomplete";
  return "configured";
}
