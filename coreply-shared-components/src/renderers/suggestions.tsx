import { and, rankWith, schemaMatches, uiTypeIs, type ControlProps } from "@jsonforms/core";
import { withJsonFormsControlProps } from "@jsonforms/react";
import { useEffect, useRef, useState } from "react";
import { Portal } from "@rn-primitives/portal";
import { FlatList, Platform, Pressable, View, useWindowDimensions } from "react-native";
import { Input } from "../components/ui/input";
import { Text } from "../components/ui/text";
import { FieldShell } from "./input";

function SuggestionsControl({
  data, path, schema, visible, enabled, handleChange, label, errors, required, config,
}: ControlProps & {
  schema: ControlProps["schema"] & { source?: string; suggestions?: string[]; resetOnChange?: string };
}) {
  const [query, setQuery] = useState<string | null>(null);
  const anchor = useRef<React.ComponentRef<typeof View>>(null);
  const [position, setPosition] = useState<{ x: number; y: number; width: number; height: number }>();
  const { height: windowHeight } = useWindowDimensions();
  useEffect(() => {
    if (query === null) return;
    let frame = 0;
    const measure = () => {
      anchor.current?.measureInWindow((x, y, width, height) => {
        setPosition(previous => previous && previous.x === x && previous.y === y && previous.width === width && previous.height === height
          ? previous : { x, y, width, height });
      });
      frame = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(frame);
  }, [query === null]);
  if (!visible) return null;
  const options: string[] = config?.suggestions?.[schema.source ?? ""] ?? schema.suggestions ?? [];
  function change(value: string) {
    if (value === data) return;
    handleChange(path, value || undefined);
    // Only user edits reset dependent fields. Loading suggestions never does.
    if (schema.resetOnChange) handleChange(schema.resetOnChange, undefined);
  }

  const matches = query === null ? [] : options.filter(
    option => option.toLowerCase().includes(query.toLowerCase()),
  );

  const showAbove = position ? windowHeight - position.y - position.height < 208 && position.y > windowHeight - position.y - position.height : false;

  return (
    <FieldShell label={label} required={required} description={schema.description} errors={errors}>
      <View ref={anchor} collapsable={false}>
      <Input
        className="font-sans shadow-none"
        value={data ?? ""}
        editable={enabled}
        aria-invalid={Boolean(errors)}
        autoCapitalize="none"
        autoCorrect={false}
        onFocus={() => setQuery("")}
        onPressIn={() => setQuery(current => current ?? "")}
        onBlur={() => setQuery(null)}
        onChangeText={value => {
          setQuery(value);
          change(value);
        }}
      />
      </View>
      {enabled && matches.length > 0 && position && (
        <Portal hostName="coreplyPortal">
        <View pointerEvents="box-none" style={{ position: Platform.OS === "web" ? "fixed" as any : "absolute", left: position.x, ...(showAbove ? { bottom: windowHeight - position.y } : { top: position.y + position.height }), width: position.width, maxHeight: Math.max(0, Math.min(208, showAbove ? position.y : windowHeight - position.y - position.height)), zIndex: 50 }}>
        <FlatList
          className="max-h-52 rounded-md border border-border bg-popover shadow-md shadow-black/5"
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
          data={matches}
          keyExtractor={item => item}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              className="w-full flex-row items-center rounded-sm py-2 pl-2 pr-8 sm:py-1.5 active:bg-accent hover:bg-accent"
              onPressIn={event => event.preventDefault()}
              onPress={() => {
                change(item);
                setQuery(null);
              }}
            >
              <Text className="text-sm text-popover-foreground font-sans">{item}</Text>
            </Pressable>
          )}
        />
        </View>
        </Portal>
      )}
    </FieldShell>
  );
}

export const renderers = [{
  tester: rankWith(20, and(uiTypeIs("Control"), schemaMatches(schema => "control" in schema && schema.control === "suggestions"))),
  renderer: withJsonFormsControlProps(SuggestionsControl),
}];
