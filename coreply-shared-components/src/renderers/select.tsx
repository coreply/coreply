import {
  rankWith,
  schemaMatches,
  uiTypeIs,
  and,
  type ControlProps,
} from "@jsonforms/core";
import { reasoningOptions } from "libcoreply";
import { useJsonForms, withJsonFormsControlProps } from "@jsonforms/react";
import { View } from "react-native";
import { Text, TextClassContext } from "../components/ui/text";
import { useLingui } from "@lingui/react";
import { AdvancedSelect } from "../components/groups/advanced-select";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "../components/ui/select";

function getStringOptions(schema: Record<string, any>) {
  if (Array.isArray(schema.enum)) {
    return schema.enum.filter(
      (option): option is string => typeof option === "string",
    );
  }

  if (!Array.isArray(schema.anyOf)) {
    return [];
  }

  return schema.anyOf.flatMap((entry: Record<string, any>) => {
    if (!Array.isArray(entry.enum)) {
      return [];
    }

    return entry.enum.filter(
      (option): option is string => typeof option === "string",
    );
  });
}

function hasTextContent(value: string | undefined): value is string {
  return typeof value === "string" && value.length > 0;
}

const SelectControl = ({
  handleChange,
  path,
  data,
  schema,
  label,
  required,
  errors,
  enabled,
  visible,
}: ControlProps & {
  schema: ControlProps["schema"] & { control?: string; optionSubtitles?: Record<string, string> };
}) => {
  const { i18n } = useLingui();
  const options = getStringOptions(schema as Record<string, any>);
  const optionSubtitles = schema.optionSubtitles as Record<string, string> | undefined;
  const display = (option: string) => schema.control === "reasoning" && option === "provider-default"
    ? i18n._("Provider default") : option;
  const selectedOption =
    typeof data === "string"
      ? options.find((option) => option === data)
      : undefined;
  const hasErrors = Boolean(errors);
  const isEnabled = enabled !== false;

  return (
    visible && (
      <View className="gap-1.5">
        <TextClassContext.Provider value="font-sans">
          {hasTextContent(label) ? (
            <View className="flex-row items-center justify-between">
              <Text className="text-sm font-bold">
                {label}
                {required && " *"}
              </Text>
            </View>
          ) : null}
          {schema.control === "advanced-select" ? (
            <AdvancedSelect
              title={label || "Select an option"}
              placeholder={label || "Select an option"}
              options={options.map((option) => ({
                value: option,
                title: option,
                subtitle: optionSubtitles?.[option] !== undefined
                  ? i18n._(optionSubtitles[option])
                  : undefined,
              }))}
              value={selectedOption}
              onValueChange={(value) => {
                if (isEnabled && value !== undefined) handleChange(path, value);
              }}
              disabled={!isEnabled}
              invalid={hasErrors}
            />
          ) : <Select
            disabled={!isEnabled}
            value={
              selectedOption
                ? { value: selectedOption, label: display(selectedOption) }
                : undefined
            }
            onValueChange={(value) => {
              if (!isEnabled) {
                return;
              }

              handleChange(path, value?.value);
            }}
          >
            <SelectTrigger
              aria-invalid={hasErrors}
              disabled={!isEnabled}
              className={hasErrors ? "border-destructive" : undefined}
            >
              <SelectValue placeholder={label || "Select an option"} />
            </SelectTrigger>
            <SelectContent side="top" portalHost="coreplyPortal">
              {options.map((option) => (
                <SelectItem key={option} label={display(option)} value={option} />
              ))}
            </SelectContent>
          </Select>}
          {hasTextContent(schema.description) ? (
            <Text className="text-xs text-muted-foreground">
              {i18n._(schema.description)}
            </Text>
          ) : null}
          {hasTextContent(errors) ? (
            <Text className="text-xs text-destructive">{errors}</Text>
          ) : null}
        </TextClassContext.Provider>
      </View>
    )
  );
};

export const selectTester = rankWith(
  20,
  and(
    uiTypeIs("Control"),
    schemaMatches(
      (schema) => getStringOptions(schema as Record<string, any>).length > 0,
    ),
  ),
);

export const SelectRenderer = withJsonFormsControlProps(SelectControl);

function ReasoningControl(props: ControlProps) {
  const model = useJsonForms().core?.data?.model;
  const options = reasoningOptions(props.config?.models?.[model]);
  const supported = options.length > 1;
  // The fallback is display-only. Never write catalog results into form data.
  const value = supported && props.data ? props.data : "provider-default";
  if (!options.includes(value)) options.push(value);
  return (
    <SelectControl
      {...props}
      data={value}
      enabled={props.enabled && supported}
      schema={{ ...props.schema, enum: options }}
    />
  );
}

export const renderers = [
  { tester: selectTester, renderer: SelectRenderer },
  {
    tester: rankWith(20, and(uiTypeIs("Control"), schemaMatches(schema => "control" in schema && schema.control === "reasoning"))),
    renderer: withJsonFormsControlProps(ReasoningControl),
  },
];
