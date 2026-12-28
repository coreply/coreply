import { useEffect, useMemo, useRef, useState } from "react";
import { type JsonSchema, type UISchemaElement } from "@jsonforms/core";
import { JsonForms } from "@jsonforms/react";
import { View } from "react-native";
import { Text } from "./text";
import { z, type ZodSchema } from "zod";
import { customRenderers } from "../../renderers";
import { SchemaFields } from "../groups/schema-fields";
import debounce from "debounce";

function safeParseWithCustomStringErrors<T extends Record<string, any>>(
  schema: ZodSchema<T>,
  data: unknown,
) {
  return schema.safeParse(data, {
    error: (issue) => {
      if (
        issue.code === "invalid_type" &&
        issue.expected === "string" &&
        issue.input === undefined
      ) {
        return { message: "This field is required" };
      }

      return undefined;
    },
  });
}

interface SchemaFormProps<T extends Record<string, any>> {
  schema: ZodSchema<T>;
  config?: Record<string, unknown>;
  uiSchema?: UISchemaElement;
  data: T;
  onChange: (data: T) => void;
  immediateChange?: (previous: T, next: T) => boolean;
  title?: string;
  className?: string;
}

export function SchemaForm<T extends Record<string, any>>({
  schema,
  config,
  uiSchema,
  data,
  onChange,
  immediateChange,
  title,
  className,
}: SchemaFormProps<T>) {
  const [draftData, setDraftData] = useState<T>(data);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  // Keep the extra quiet period that prevents stale controlled-data feedback.
  const emitChange = useMemo(() => debounce((newData: T) => {
    setDraftData(newData);
    onChangeRef.current(newData);
  }, 1000), []);
  useEffect(() => () => emitChange.flush(), [emitChange]);

  const additionalErrors = useMemo(() => {
    const parsed = safeParseWithCustomStringErrors(schema, draftData);
    if (parsed.success) {
      return [];
    }

    return parsed.error.issues.map((issue) => ({
      instancePath:
        issue.path.length > 0
          ? `/${issue.path
              .map((segment) =>
                String(segment).replaceAll("~", "~0").replaceAll("/", "~1"),
              )
              .join("/")}`
          : "",
      message: issue.message,
      schemaPath: "",
      keyword: issue.code,
      params: {},
    }));
  }, [draftData, schema]);

  // Convert Zod schema to JSON Schema
  const jsonSchema = useMemo(() => {
    return z.toJSONSchema(schema, {
      io: "input",
      target: "openapi-3.0",
    }) as JsonSchema;
  }, [schema]);

  useEffect(() => {
    setDraftData(data);
  }, [data]);

  return (
    <View className={className || ""}>
      {title && <Text className="mb-5 text-base font-medium">{title}</Text>}
      <SchemaFields schema={jsonSchema}>
        {(resolvedUiSchema) => (
          <JsonForms
            config={config}
            schema={jsonSchema}
            uischema={uiSchema ?? resolvedUiSchema}
            data={draftData}
            onChange={({ data: newData }) => {
              if (immediateChange?.(draftData, newData)) {
                emitChange.clear();
                setDraftData(newData);
                onChangeRef.current(newData);
              } else {
                emitChange(newData);
              }
            }}
            renderers={customRenderers}
            additionalErrors={additionalErrors}
            validationMode="NoValidation"
          />
        )}
      </SchemaFields>
    </View>
  );
}
