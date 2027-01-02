import { useQuery, useQueryClient } from "@tanstack/react-query";
import { storageManager } from "@/constants/storage-manager";
import { syncStoredSettings } from "@/utils/sync-stored-settings";
import type { ProviderId } from "@/lib/provider-status";

const queryKey = ["provider-settings"];
type Settings = Awaited<ReturnType<typeof storageManager.loadProviderSettings>>;

export function useProviderSettings() {
  const client = useQueryClient();
  const { data } = useQuery({
    queryKey,
    queryFn: () => storageManager.loadProviderSettings(),
    staleTime: Infinity,
  });

  async function setDefault(providerId: ProviderId) {
    await storageManager.saveProviderId(providerId);
    client.setQueryData<Settings>(
      queryKey,
      (old) => old && { ...old, providerId },
    );
    await syncStoredSettings();
  }

  async function setConfig(
    id: ProviderId,
    config: Record<string, unknown> | null,
  ) {
    if (config === null) await storageManager.deleteProviderConfig(id);
    else await storageManager.saveProviderConfig(id, config);
    client.setQueryData<Settings>(
      queryKey,
      (old) =>
        old && {
          ...old,
          configs: { ...old.configs, [id]: config },
        },
    );
    await syncStoredSettings();
  }

  return { data, setDefault, setConfig };
}
