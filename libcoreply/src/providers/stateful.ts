import { generationOptions } from "./reasoning";
import {
  generateText,
  type LanguageModel,
  type ModelMessage,
  type UserModelMessage,
} from "ai";
import Mustache from "mustache";
import type { z } from "zod";
import type { CoreplyContext } from "../context";
import type { ProviderInstance, ProviderInstanceOptions } from "./instance";
import type { createStatefulSettingsSchema } from "./settings";
import {
  buildTypingTemplateView,
  StatefulSuggestionSession,
  type StatefulInput,
} from "./stateful-session";

export function renderStatefulInput(
  requestInput: StatefulInput,
  templates: { typingTemplate: string; contextAppendTemplate: string },
  renderContexts: () => string,
): UserModelMessage {
  const typingView = buildTypingTemplateView(undefined, requestInput.typing);
  const renderedContextPrompt =
    requestInput.contextUpdate.type === "none" ? "" : renderContexts();
  const appendPrompt =
    requestInput.completedSentencesChanged ||
    (requestInput.contextUpdate.type === "append" && renderedContextPrompt)
      ? Mustache.render(
          templates.contextAppendTemplate,
          {
            renderedContextPrompt:
                requestInput.contextUpdate.type === "append"
                ? renderedContextPrompt
                : "",
            completedSentencesChanged: requestInput.completedSentencesChanged,
            completedSentences: typingView.completedSentences,
          },
          undefined,
          { escape: (value) => value },
        )
      : "";
  const typingPrompt = Mustache.render(
    templates.typingTemplate,
    {
      currentSentence: typingView.currentSentence,
      lastTurnUserSent: requestInput.lastTurnUserSent,
      previousResponseInvalid: requestInput.previousResponseInvalid,
    },
    undefined,
    { escape: (value) => value },
  );
  return {
    role: "user",
    content: [
      {
        type: "text",
        text: [
          requestInput.contextUpdate.type === "initial" ? renderedContextPrompt : "",
          appendPrompt,
          typingPrompt,
        ]
          .filter((text) => text !== "")
          .join("\n"),
      },
    ],
  };
}

export class StatefulAIProviderInstance<
  Settings extends z.output<ReturnType<typeof createStatefulSettingsSchema>> & {
    sessionAffinityHeader?: string;
  },
> implements ProviderInstance {
  onModelResponse?: ProviderInstanceOptions["onModelResponse"];
  private readonly settingsSchema: z.ZodType<Settings>;
  private readonly createModel: (settings: Settings) => LanguageModel;
  private readonly sessionAffinityId = crypto.randomUUID();
  private readonly session = new StatefulSuggestionSession<{
    userMessage: UserModelMessage;
    responseMessages: ModelMessage[];
  }>();

  constructor(
    settingsSchema: z.ZodType<Settings>,
    createModel: (settings: Settings) => LanguageModel,
    onModelResponse?: ProviderInstanceOptions["onModelResponse"],
  ) {
    this.settingsSchema = settingsSchema;
    this.createModel = createModel;
    this.onModelResponse = onModelResponse;
  }

  // A single generation with caller-owned history. HTTP Cloud requests use this
  // without retaining any state in the Worker between requests.
  async generateMessages(
    messages: ModelMessage[],
    providerConfig: Record<string, unknown>,
    profileSystemPrompt: string | undefined,
    sessionAffinityId: string,
    options?: ProviderInstanceOptions,
  ) {
    const settings = this.settingsSchema.parse(providerConfig);
    const {
      instructions: instructionsTemplate,
      typingTemplate,
      contextAppendTemplate,
      ...generateTextSettings
    } = settings.generateText;
    const model = this.createModel(settings);
    const result = await generateText({
      model,
      instructions: Mustache.render(
        instructionsTemplate,
        { profileSystemPrompt },
        undefined,
        { escape: (value) => value },
      ),
      messages,
      ...generateTextSettings,
      ...generationOptions(settings, typeof model === "string" ? undefined : model.provider),
      headers: settings.sessionAffinityHeader
        ? { [settings.sessionAffinityHeader]: sessionAffinityId }
        : undefined,
    });
    await (options?.onModelResponse ?? this.onModelResponse)?.(result);
    return result;
  }

  async request(
    contexts: CoreplyContext[],
    currentTyping: string,
    providerConfig: Record<string, unknown>,
    options?: ProviderInstanceOptions,
  ): Promise<string> {
    const settings = this.settingsSchema.parse(providerConfig);
    const profileSystemPrompt = contexts.at(-1)?.profile.appSpecificInstruction;
    return this.session.request(
      contexts,
      currentTyping,
      async (history, requestInput, contextObjects) => {
        const userMessage = renderStatefulInput(
          requestInput,
          settings.generateText,
          () =>
            contextObjects.map((context) => context.renderPrompt()).join(""),
        );
        const result = await this.generateMessages(
          [
            ...history.flatMap(({ recordData }) => [
              recordData.userMessage,
              ...recordData.responseMessages,
            ]),
            userMessage,
          ],
          settings,
          profileSystemPrompt,
          this.sessionAffinityId,
          options,
        );
        return {
          text: result.text,
          recordData: { userMessage, responseMessages: result.responseMessages },
        };
      },
    );
  }
}
