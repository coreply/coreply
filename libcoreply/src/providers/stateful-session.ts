import { deepEqual } from "fast-equals";
import type { z } from "zod";

import { deserializeContext, type CoreplyContext } from "../context";
import { ChatContextImpl, type ChatContextData, type ChatTurn } from "../context/chat";
import type { statefulInputSchema } from "./cloud-http-protocol";

// Hermes (React Native) lacks Intl.Segmenter; create it only when segmentation
// actually runs, so importing this module stays safe.
let sentenceSegmenter: Intl.Segmenter | undefined;

function getSentenceSegmenter(): Intl.Segmenter {
  return (sentenceSegmenter ??= new Intl.Segmenter(undefined, { granularity: "sentence" }));
}

function getStrictChatAppend(
  previousData: ChatContextData,
  nextData: ChatContextData,
): ChatContextData | null {
  if (previousData.id !== nextData.id || previousData.title !== nextData.title) {
    return null;
  }

  if (nextData.turns.length < previousData.turns.length) {
    return null;
  }

  if (previousData.turns.length === 0) {
    if (nextData.turns.some((turn) => turn.messages.length === 0)) {
      return null;
    }

    return {
      id: nextData.id,
      title: nextData.title,
      turns: nextData.turns,
    };
  }

  if (
    !deepEqual(
      previousData.turns.slice(0, -1),
      nextData.turns.slice(0, previousData.turns.length - 1),
    )
  ) {
    return null;
  }

  const previousLastTurn = previousData.turns.at(-1);
  const nextLastMatchingTurn = nextData.turns[previousData.turns.length - 1];

  if (!previousLastTurn || !nextLastMatchingTurn) {
    return null;
  }

  if (
    previousLastTurn.sender !== nextLastMatchingTurn.sender ||
    previousLastTurn.userSent !== nextLastMatchingTurn.userSent ||
    nextLastMatchingTurn.messages.length < previousLastTurn.messages.length ||
    !deepEqual(
      previousLastTurn.messages,
      nextLastMatchingTurn.messages.slice(0, previousLastTurn.messages.length),
    )
  ) {
    return null;
  }

  const appendedTurns: ChatTurn[] = [];
  const appendedMessagesInLastTurn = nextLastMatchingTurn.messages.slice(
    previousLastTurn.messages.length,
  );

  if (appendedMessagesInLastTurn.length > 0) {
    appendedTurns.push({
      sender: nextLastMatchingTurn.sender,
      userSent: nextLastMatchingTurn.userSent,
      messages: appendedMessagesInLastTurn,
    });
  }

  const additionalTurns = nextData.turns.slice(previousData.turns.length);
  if (additionalTurns.some((turn) => turn.messages.length === 0)) {
    return null;
  }

  appendedTurns.push(...additionalTurns);

  return {
    id: nextData.id,
    title: nextData.title,
    turns: appendedTurns,
  };
}

export function buildTypingTemplateView(
  activeContext: CoreplyContext | undefined,
  typing: string,
) {
  const segments = [...getSentenceSegmenter().segment(typing)].map((segment) => segment.segment);
  const lastTurn = activeContext?.type === "chat" ? activeContext.data.turns.at(-1) : undefined;

  return {
    typing,
    completedSentences: segments.slice(0, -1).join(""),
    currentSentence: segments.slice(-1).join(""),
    lastTurnUserSent: lastTurn?.userSent === true,
  };
}

function validateSuggestion(
  view: ReturnType<typeof buildTypingTemplateView>,
  output: string,
) {
  if (output.startsWith(view.typing) && output.length > view.typing.length) {
    return output;
  }

  if (!output.startsWith(view.currentSentence)) {
    return null;
  }

  const reconstructed = `${view.completedSentences}${output}`;
  if (reconstructed.length <= view.typing.length) {
    return null;
  }

  return reconstructed;
}

function buildAppendedContext(
  incomingContext: CoreplyContext,
  appendData: ChatContextData,
) {
  const appendedContext = new ChatContextImpl(
    incomingContext.profile,
    appendData,
    incomingContext.label,
    incomingContext,
  );

  return appendedContext;
}

function compareContexts(
  previousContexts: CoreplyContext[] | null,
  incomingContexts: CoreplyContext[],
) {
  if (
    !previousContexts ||
    previousContexts.length !== incomingContexts.length
  ) {
    return { reset: true as const };
  }

  const appendedContexts: CoreplyContext[] = [];

  for (const [index, incomingContext] of incomingContexts.entries()) {
    const previousContext = previousContexts[index];
    if (
      previousContext.profile.id !== incomingContext.profile.id ||
      previousContext.profile.appSpecificInstruction !== incomingContext.profile.appSpecificInstruction ||
      previousContext.contextTemplate !== incomingContext.contextTemplate ||
      previousContext.contextTemplatePartial !== incomingContext.contextTemplatePartial ||
      previousContext.type !== incomingContext.type
    ) {
      return { reset: true as const };
    }

    if (deepEqual(previousContext.data, incomingContext.data)) {
      continue;
    }

    if (
      previousContext.type !== "chat" ||
      incomingContext.type !== "chat"
    ) {
      return { reset: true as const };
    }

    const appendData = getStrictChatAppend(
      previousContext.data,
      incomingContext.data,
    );
    if (!appendData) {
      return { reset: true as const };
    }

    if (appendData.turns.length > 0) {
      appendedContexts.push(buildAppendedContext(
        incomingContext,
        appendData,
      ));
    }
  }

  return { reset: false as const, appendedContexts };
}

export type StatefulInput = z.infer<typeof statefulInputSchema>;
export type StatefulExchange<ExchangeData> = { requestInput: StatefulInput; recordData: ExchangeData };

// History is committed as one branch only after generation succeeds. Overlapping
// requests use independent snapshots; an older response cannot replace a newer branch.
export class StatefulSuggestionSession<ExchangeData> {
  private previousContexts: CoreplyContext[] | null = null;
  private previousCompletedSentences: string | null = null;
  private history: StatefulExchange<ExchangeData>[] = [];
  private generation = 0;

  async request(
    contexts: CoreplyContext[],
    currentTyping: string,
    generate: (
      history: StatefulExchange<ExchangeData>[],
      requestInput: StatefulInput,
      contextObjects: CoreplyContext[],
    ) => Promise<{ text: string; recordData: ExchangeData }>,
  ): Promise<string> {
    const generation = ++this.generation;
    const incomingContexts = contexts.map((context) => {
      const clone = deserializeContext(
        structuredClone(context.toJSON()),
        structuredClone(context.profile),
        context,
      );
      clone.label = context.label;
      return clone;
    });
    const activeContext = incomingContexts.at(-1);
    const contextDecision = compareContexts(
      this.previousContexts,
      incomingContexts,
    );
    const history = contextDecision.reset ? [] : this.history;
    const decision = history.length === 0
      ? compareContexts(null, incomingContexts)
      : contextDecision;

    const typingView = buildTypingTemplateView(activeContext, currentTyping);
    const completedSentencesChanged = decision.reset ||
      typingView.completedSentences !== this.previousCompletedSentences;

    const contextObjects = decision.reset ? incomingContexts : decision.appendedContexts;
    const contextUpdate: StatefulInput["contextUpdate"] = decision.reset
      ? { type: "initial", contexts: contextObjects.map((context) => context.toJSON()) }
      : contextObjects.length > 0
        ? { type: "append", contexts: contextObjects.map((context) => context.toJSON()) }
        : { type: "none" };
    const retain = contextUpdate.type !== "none" || completedSentencesChanged;
    let suggestion: string | null = null;
    const exchanges = [...history];
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const requestInput: StatefulInput = {
        contextUpdate: attempt === 0 ? contextUpdate : { type: "none" },
        typing: currentTyping,
        completedSentencesChanged: attempt === 0 && completedSentencesChanged,
        lastTurnUserSent: typingView.lastTurnUserSent,
        previousResponseInvalid: attempt > 0,
      };
      const result = await generate(
        exchanges,
        requestInput,
        // Preserve local context rendering, including custom templates. The wire
        // history itself always contains the cloned, structured context data.
        attempt === 0 ? (decision.reset ? contexts : contextObjects) : [],
      );
      exchanges.push({ requestInput, recordData: result.recordData });
      suggestion = validateSuggestion(typingView, result.text);
      if (suggestion !== null) {
        break;
      }
    }

    if (retain && generation === this.generation) {
      this.history = exchanges;
      this.previousContexts = incomingContexts;
      this.previousCompletedSentences = typingView.completedSentences;
    }
    return suggestion ?? "";
  }
}
