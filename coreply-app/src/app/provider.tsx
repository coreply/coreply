import { useRef, useState } from "react";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { ScrollView, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { Trans } from "@lingui/react/macro";
import { providerDefinitions } from "libcoreply";
import { ProviderSettingsForm } from "@/components/groups";
import { DeleteConfiguration } from "@/components/provider-section";
import { useProviderSettings } from "@/components/use-provider-settings";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { cloudId, providerIds, type ProviderId } from "@/lib/provider-status";

export default function ProviderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, setConfig } = useProviderSettings();
  const key = providerIds.find((value) => value === id);
  if (!key || key === cloudId || !data) return null;

  return (
    <ProviderEditor
      key={key}
      id={key}
      saved={data.configs[key]}
      canDelete={data.providerId !== key}
      setConfig={setConfig}
    />
  );
}

function ProviderEditor({
  id,
  saved,
  canDelete,
  setConfig,
}: {
  id: ProviderId;
  canDelete: boolean;
  saved: Record<string, unknown> | null;
  setConfig: ReturnType<typeof useProviderSettings>["setConfig"];
}) {
  const provider = providerDefinitions[id];
  const [initial] = useState(() => saved ?? provider.settingsDefaults);
  const lastValue = useRef(JSON.stringify(initial));
  const deleting = useRef(false);
  const [confirm, setConfirm] = useState(false);

  return (
    <KeyboardAvoidingView behavior="padding" className="flex-1 bg-background">
      <Stack.Screen options={{ headerShown: true, title: provider.name }} />
      <ScrollView
        contentContainerStyle={{ padding: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        <View className="w-full max-w-3xl self-center gap-4">
          <ProviderSettingsForm
            providerId={id}
            settings={initial}
            onChange={(draft) => {
              // JSON Forms emits its initial value and flushes pending edits on unmount.
              const value = JSON.stringify(draft);
              if (deleting.current || lastValue.current === value) return;
              lastValue.current = value;
              void setConfig(id, draft);
            }}
          />
          {saved && canDelete && (
            <Button variant="outline" onPress={() => setConfirm(true)}>
              <Text className="text-destructive">
                <Trans>Delete configuration</Trans>
              </Text>
            </Button>
          )}
        </View>
      </ScrollView>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent portalHost="coreplyPortal">
          <AlertDialogTitle>{provider.name}</AlertDialogTitle>
          <DeleteConfiguration
            onDelete={async () => {
              deleting.current = true;
              await setConfig(id, null);
              setConfirm(false);
              router.back();
            }}
          />
          <Button variant="ghost" onPress={() => setConfirm(false)}>
            <Text>
              <Trans>Cancel</Trans>
            </Text>
          </Button>
        </AlertDialogContent>
      </AlertDialog>
    </KeyboardAvoidingView>
  );
}
