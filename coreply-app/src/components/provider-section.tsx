import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { Trans, useLingui } from "@lingui/react/macro";
import { EllipsisVertical } from "lucide-react-native";
import { providerDefinitions } from "libcoreply";
import { ProviderSelector } from "@/components/groups";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import {
  cloudId,
  providerIds,
  providerStatus,
  type ProviderId,
} from "@/lib/provider-status";
import { useProviderSettings } from "./use-provider-settings";

function editProvider(id: string) {
  router.push({ pathname: "/provider", params: { id } });
}

export function ProviderSection({ children }: { children: ReactNode }) {
  const { t, i18n } = useLingui();
  const { data, setDefault, setConfig } = useProviderSettings();
  const [menu, setMenu] = useState<ProviderId>();
  const [deleting, setDeleting] = useState(false);
  if (!data) return null;

  const { configs, providerId } = data;
  const rows = providerIds
    .filter((id) => id !== cloudId)
    .map((id) => ({
      id,
      status: providerStatus(id, configs[id]),
    }));
  const available = rows
    .filter((row) => row.status === "unconfigured")
    .map((row) => row.id);

  function menuButton(id: ProviderId) {
    const name = providerDefinitions[id].name;
    return (
      <Button
        variant="ghost"
        size="icon"
        className="self-center"
        accessibilityLabel={t`Options for ${name}`}
        onPress={() => {
          setDeleting(false);
          setMenu(id);
        }}
      >
        <Icon as={EllipsisVertical} className="size-5 text-muted-foreground" />
      </Button>
    );
  }

  return (
    <View className="border-t border-border px-3 pt-3 gap-3">
      <View className="flex-row items-center gap-2">
        <Text className="flex-1 text-lg font-semibold">
          <Trans>Coreply Cloud</Trans>
        </Text>
        {providerId === cloudId ? (
          <Text className="text-sm font-medium text-muted-foreground">
            <Trans>Default</Trans>
          </Text>
        ) : (
          menuButton(cloudId)
        )}
      </View>
      {children}
      <Text className="text-lg font-semibold">
        <Trans>Third Party Providers</Trans>
      </Text>
      {rows.map(({ id, status }) => {
        if (status === "unconfigured") return null;
        const provider = providerDefinitions[id];
        return (
          <View
            key={id}
            className="min-h-16 flex-row items-stretch border border-border bg-form"
          >
            <Pressable
              accessibilityRole="button"
              className="flex-1 flex-row items-center gap-2 px-3 py-3 active:bg-muted hover:bg-muted"
              onPress={() => editProvider(id)}
            >
              <View className="flex-1 gap-1">
                <Text className="text-base text-foreground font-medium">
                  {provider.name}
                </Text>
                <Text className="text-sm text-muted-foreground font-sans">
                  {i18n._(provider.description)}
                </Text>
              </View>
              {status === "configured" && id === providerId && (
                <Text className="text-sm font-medium text-muted-foreground">
                  <Trans>Default</Trans>
                </Text>
              )}
              {status === "incomplete" && (
                <Text className="text-sm text-destructive">
                  {id === providerId ? t`Default · Incomplete` : t`Incomplete`}
                </Text>
              )}
            </Pressable>
            {status === "configured" && id !== providerId && menuButton(id)}
          </View>
        );
      })}
      {providerId !== cloudId && available.includes(providerId) && (
        <Text className="text-sm text-destructive">
          {t`The default provider ${providerDefinitions[providerId].name} needs setup. Add it again or choose another default.`}
        </Text>
      )}
      <ProviderSelector
        triggerLabel={t`Add provider`}
        selectedProviderKey={null}
        providerIds={available}
        onProviderChange={(option) => {
          if (option) editProvider(option.value);
        }}
      />
      {menu && (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open) setMenu(undefined);
          }}
        >
          <AlertDialogContent portalHost="coreplyPortal">
            <AlertDialogTitle>
              {providerDefinitions[menu].name}
            </AlertDialogTitle>
            {deleting ? (
              <DeleteConfiguration
                onDelete={async () => {
                  await setConfig(menu, null);
                  setMenu(undefined);
                }}
              />
            ) : (
              <>
                <Button
                  variant="outline"
                  onPress={async () => {
                    await setDefault(menu);
                    setMenu(undefined);
                  }}
                >
                  <Text>
                    <Trans>Set as default provider</Trans>
                  </Text>
                </Button>
                {menu !== cloudId && (
                  <Button variant="outline" onPress={() => setDeleting(true)}>
                    <Text className="text-destructive">
                      <Trans>Delete configuration</Trans>
                    </Text>
                  </Button>
                )}
              </>
            )}
            <Button variant="ghost" onPress={() => setMenu(undefined)}>
              <Text>
                <Trans>Cancel</Trans>
              </Text>
            </Button>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </View>
  );
}

export function DeleteConfiguration({ onDelete }: { onDelete: () => void }) {
  return (
    <>
      <AlertDialogDescription>
        <Trans>
          This removes the saved credentials. Profiles using this provider will
          follow the global default.
        </Trans>
      </AlertDialogDescription>
      <Button variant="destructive" onPress={onDelete}>
        <Text>
          <Trans>Delete configuration</Trans>
        </Text>
      </Button>
    </>
  );
}
