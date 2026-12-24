import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { Trans, useLingui } from "@lingui/react/macro";
import { EllipsisVertical, Plus } from "lucide-react-native";
import { providerDefinitions } from "libcoreply";
import { ProviderSelector } from "@/components/groups";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  useDropdownMenuContext,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import {
  cloudId,
  providerIds,
  providerStatus,
  type ProviderId,
} from "@/lib/provider-status";
import { cn } from "@/lib/utils";
import { useProviderSettings } from "./use-provider-settings";

function editProvider(id: string) {
  router.push({ pathname: "/provider", params: { id } });
}

function ProviderMenuTrigger({ name }: { name: string }) {
  const { t } = useLingui();
  const { open } = useDropdownMenuContext();
  return (
    <DropdownMenuTrigger asChild>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t`Options for ${name}`}
        className="size-10 items-center justify-center"
      >
        {({ pressed }) => (
          <Icon
            as={EllipsisVertical}
            className={pressed || open ? "text-foreground" : "text-muted-foreground"}
          />
        )}
      </Pressable>
    </DropdownMenuTrigger>
  );
}

export function ProviderSection({ children }: { children: ReactNode }) {
  const { t, i18n } = useLingui();
  const { data, setDefault, setConfig } = useProviderSettings();
  const [deleting, setDeleting] = useState<ProviderId>();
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
  const configured = rows.filter((row) => row.status !== "unconfigured");

  function menuButton(id: ProviderId) {
    return (
      <DropdownMenu className={id === cloudId ? "self-center" : "absolute right-0"}>
        <ProviderMenuTrigger name={providerDefinitions[id].name} />
        <DropdownMenuContent portalHost="coreplyPortal" align="end">
          <DropdownMenuItem
            onPress={async () => {
              await setDefault(id);
            }}
          >
            <Text>
              <Trans>Set as default provider</Trans>
            </Text>
          </DropdownMenuItem>
          {id !== cloudId && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onPress={() => setDeleting(id)}
              >
                <Text>
                  <Trans>Delete configuration</Trans>
                </Text>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <View className="border-t border-border px-3 pt-3 gap-3">
      <View className="min-h-10 flex-row items-center gap-2">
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
      {configured.length === 0 && (
        <View className="w-full items-center justify-center border border-border bg-form p-6">
          <Text className="text-center font-sans text-sm text-muted-foreground">
            <Trans>
              No third-party providers configured yet. Add one below to use your
              own API key.
            </Trans>
          </Text>
        </View>
      )}
      {configured.map(({ id, status }) => {
        const provider = providerDefinitions[id];
        const hasMenu = status === "configured" && id !== providerId;
        return (
          <View key={id} className="relative justify-center">
            <Pressable
              accessibilityRole="button"
              className={cn(
                "min-h-16 w-full flex-row items-center gap-2 border border-border bg-form px-3 py-3 active:bg-muted hover:bg-muted",
                hasMenu && "pr-10",
              )}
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
            {hasMenu && menuButton(id)}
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
        triggerIcon={<Icon as={Plus} className="size-4" aria-hidden />}
        selectedProviderKey={null}
        providerIds={available}
        onProviderChange={(option) => {
          if (option) editProvider(option.value);
        }}
      />
      <AlertDialog
        open={deleting !== undefined}
        onOpenChange={(open) => {
          if (!open) setDeleting(undefined);
        }}
      >
        <AlertDialogContent portalHost="coreplyPortal">
          {deleting && (
            <DeleteConfiguration
              providerName={providerDefinitions[deleting].name}
              onDelete={async () => {
                await setConfig(deleting, null);
                setDeleting(undefined);
              }}
              onCancel={() => setDeleting(undefined)}
            />
          )}
        </AlertDialogContent>
      </AlertDialog>
    </View>
  );
}

export function DeleteConfiguration({
  providerName,
  onDelete,
  onCancel,
}: {
  providerName: string;
  onDelete: () => void;
  onCancel: () => void;
}) {
  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle className="font-sans">{providerName}</AlertDialogTitle>
        <AlertDialogDescription className="max-w-md font-sans">
          <Trans>
            This removes the saved credentials. Profiles using this provider
            will follow the global default.
          </Trans>
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <Button variant="outline" onPress={onCancel}>
          <Text className="font-sans">
            <Trans>Cancel</Trans>
          </Text>
        </Button>
        <Button variant="destructive" onPress={onDelete}>
          <Text className="font-sans">
            <Trans>Delete configuration</Trans>
          </Text>
        </Button>
      </AlertDialogFooter>
    </>
  );
}
