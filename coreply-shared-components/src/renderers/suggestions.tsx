import { and, rankWith, schemaMatches, uiTypeIs, type ControlProps } from "@jsonforms/core";
import { withJsonFormsControlProps } from "@jsonforms/react";
import { useState } from "react";
import { FlatList, Pressable } from "react-native";
import { Input } from "../components/ui/input";
import { Text } from "../components/ui/text";
import { FieldShell } from "./input";

function SuggestionsControl({
  data, path, schema, visible, enabled, handleChange, label, errors, required, config,
}: ControlProps & {
  schema: ControlProps["schema"] & { source?: string; suggestions?: string[]; resetOnChange?: string };
}) {
  const [query, setQuery] = useState<string | null>(null);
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

  return (
    <FieldShell label={label} required={required} description={schema.description} errors={errors}>
      <Input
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
      {enabled && matches.length > 0 && (
        <FlatList
          className="max-h-52 rounded-md border border-input bg-background"
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
          data={matches}
          keyExtractor={item => item}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              className="px-3 py-2 active:bg-accent hover:bg-accent"
              onPressIn={event => event.preventDefault()}
              onPress={() => {
                change(item);
                setQuery(null);
              }}
            >
              <Text className="text-sm">{item}</Text>
            </Pressable>
          )}
        />
      )}
    </FieldShell>
  );
}

export const renderers = [{
  tester: rankWith(20, and(uiTypeIs("Control"), schemaMatches(schema => "control" in schema && schema.control === "suggestions"))),
  renderer: withJsonFormsControlProps(SuggestionsControl),
}];
