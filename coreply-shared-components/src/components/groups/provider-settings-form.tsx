import { useEffect, useMemo, useState } from "react";
import { SchemaForm } from "../ui/form";
import { fetchProviderModels, providerDefinitions, sortModelsByReleaseDate, type ModelCatalog } from "libcoreply";

interface ProviderSettingsFormProps {
  providerId: string;
  settings: Record<string, any>;
  onChange: (settings: Record<string, any>) => void;
  className?: string;
}

export function ProviderSettingsForm({
  providerId,
  settings,
  onChange,
  className,
}: ProviderSettingsFormProps) {
  const provider =
    providerDefinitions[providerId as keyof typeof providerDefinitions];

  const source = provider && "modelsDevId" in provider ? provider.modelsDevId : undefined;
  const [catalog, setCatalog] = useState<{ id: string; models: ModelCatalog }>();
  useEffect(() => {
    if (!source) return;
    const controller = new AbortController();
    fetchProviderModels(source, controller.signal)
      .then(models => {
        if (!controller.signal.aborted) setCatalog({ id: providerId, models });
      })
      .catch(() => {
        // Catalog availability must never block manual model entry.
        if (!controller.signal.aborted) setCatalog(undefined);
      });
    return () => controller.abort();
  }, [source, providerId]);

  const config = useMemo(() => {
    const models = catalog?.id === providerId ? catalog.models : {};
    const ids = sortModelsByReleaseDate(models);
    const suggestions = providerId === "fim"
      ? ids.filter(id => id.startsWith("codestral"))
      : ids;
    return { models, suggestions: { models: suggestions } };
  }, [catalog, providerId]);

  if (!provider) {
    return null;
  }

  return (
    <SchemaForm
      key={providerId}
      config={config}
      schema={provider.settingsSchema}
      data={settings}
      onChange={onChange}
      className={className}
    />
  );
}
