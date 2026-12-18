import { describe, expect, it } from "vitest";

import { ChatContextImpl } from "./chat";
import type { Profile } from "../profile";

const message = (body: string) => ({ body });

const turn = (userSent: boolean, sender: string, ...bodies: string[]) => ({
  sender,
  userSent,
  messages: bodies.map(message),
});

const makeProfile = (id: string): Profile => ({
  id,
  platform: "web",
  dropRule: { differentProfile: 0, sameProfile: 1 },
  matchingRule: ".*",
  contextExtractors: [],
});

const makeContext = (profileId: string, ...turns: ReturnType<typeof turn>[]) =>
  new ChatContextImpl(
    makeProfile(profileId),
    {
      turns: turns.map((t) => ({
        sender: t.sender,
        userSent: t.userSent,
        messages: t.messages,
      })),
    },
  );

const flattenedBodies = (context: ChatContextImpl) =>
  context.data.turns.flatMap((turn) =>
    turn.messages.map((message) => message.body),
  );

describe("ChatContextImpl.tryUpdate", () => {
  it("keeps a reply preview across partial snapshots and renders it with the body", () => {
    const context = makeContext("profile", turn(true, "Me", "Blue"));
    const quoted = (quote: string) => new ChatContextImpl(makeProfile("profile"), {
      turns: [{ userSent: true, messages: [{ body: "Blue", quote }] }],
    });
    expect(context.tryUpdate(quoted("Favorite color?"))).toBe(true);
    expect(context.tryUpdate(makeContext("profile", turn(true, "Me", "Blue")))).toBe(true);
    expect(context.renderPrompt()).toBe("Message I sent:\nQuoting: Favorite color?\nBlue\n");
    expect(context.tryUpdate(quoted("Which shirt?"))).toBe(false);
  });

  it("renders the default chat prompt exactly", () => {
    const context = new ChatContextImpl(makeProfile("profile"), {
      turns: [
        turn(false, "Alice", "Hey there"),
        {
          userSent: true,
          messages: [message("Hi Alice"), message("How are you?")],
        },
        {
          userSent: false,
          messages: [message("Doing well")],
        },
      ],
    });

    expect(context.renderPrompt()).toBe(
      "Message I received from Alice:\nHey there\n" +
        "Message I sent:\nHi Alice\n" +
        "Message I sent:\nHow are you?\n" +
        "Message I received:\nDoing well\n",
    );
  });

  it("renders an empty prompt when the chat has no turns", () => {
    const context = new ChatContextImpl(makeProfile("profile"), {
      turns: [],
    });

    expect(context.renderPrompt()).toBe("");
  });

  it("renders a custom chat prompt template from serialized context only", () => {
    const context = new ChatContextImpl(
      makeProfile("profile"),
      {
        title: "Chat & Stuff",
        turns: [turn(false, "Alice", "Hello <b>there</b>")],
      },
      undefined,
      { contextTemplate: "{{type}}|{{data.title}}|{{#data.turns}}{{#messages}}{{{body}}}|{{/messages}}{{/data.turns}}" },
    );

    expect(context.renderPrompt()).toBe("chat|Chat & Stuff|Hello <b>there</b>|");
  });

  it("keeps an explicit empty chat prompt override empty", () => {
    const context = new ChatContextImpl(
      makeProfile("profile"),
      {
        turns: [turn(false, "Alice", "hello")],
      },
      undefined,
      { contextTemplate: "" },
    );

    expect(context.renderPrompt()).toBe("");
  });

  it("exposes the default partial as item and retains enclosing turn fields", () => {
    const context = new ChatContextImpl(
      makeProfile("profile"),
      { turns: [turn(false, "Alice & Bob", "Hello <world>")] },
      undefined,
      { contextTemplate: "{{#data.turns}}{{#messages}}{{>item}}{{/messages}}{{/data.turns}}" },
    );

    expect(context.renderPrompt()).toBe("Message I received from Alice & Bob:\nHello <world>\n");
  });

  it("uses an extractor partial override", () => {
    const context = new ChatContextImpl(
      makeProfile("profile"),
      { turns: [turn(false, "Alice", "Hello")] },
      undefined,
      { contextTemplatePartial: "{{sender}}: {{body}}\n" },
    );

    expect(context.renderPrompt()).toBe("Alice: Hello\n");
  });

  it("keeps an explicit empty partial override empty", () => {
    const context = new ChatContextImpl(
      makeProfile("profile"),
      { turns: [turn(false, "Alice", "Hello")] },
      undefined,
      { contextTemplatePartial: "" },
    );

    expect(context.renderPrompt()).toBe("");
  });

  it("appends new messages to the end", () => {
    const existing = makeContext(
      "profile",
      turn(true, "me", "I can help", "What do you need"),
      turn(false, "them", "Need a quick answer"),
    );

    const incoming = makeContext(
      "profile",
      turn(true, "me", "I can help", "What do you need"),
      turn(false, "them", "Need a quick answer"),
      turn(true, "me", "I have it"),
    );

    expect(existing.tryUpdate(incoming)).toBe(true);
    expect(flattenedBodies(existing)).toEqual([
      "I can help",
      "What do you need",
      "Need a quick answer",
      "I have it",
    ]);
  });

  it("prepends older messages to the front", () => {
    const existing = makeContext(
      "profile",
      turn(true, "me", "Need help", "Tell me more"),
    );

    const incoming = makeContext(
      "profile",
      turn(true, "me", "Earlier update", "Need help", "Tell me more"),
    );

    expect(existing.tryUpdate(incoming)).toBe(true);
    expect(flattenedBodies(existing)).toEqual([
      "Earlier update",
      "Need help",
      "Tell me more",
    ]);
  });

  it("keeps the existing context when incoming is already contained", () => {
    const existing = makeContext(
      "profile",
      turn(true, "me", "Need help", "What happened"),
      turn(false, "them", "I can explain"),
      turn(true, "me", "Thanks"),
    );

    const incoming = makeContext(
      "profile",
      turn(false, "them", "I can explain"),
      turn(true, "me", "Thanks"),
    );

    expect(existing.tryUpdate(incoming)).toBe(true);
    expect(flattenedBodies(existing)).toEqual([
      "Need help",
      "What happened",
      "I can explain",
      "Thanks",
    ]);
  });

  it("returns false when there is no overlap", () => {
    const existing = makeContext(
      "profile",
      turn(true, "me", "Alpha beta", "Gamma delta"),
    );

    const incoming = makeContext(
      "profile",
      turn(true, "me", "Delta zebra", "Echo tango"),
    );

    expect(existing.tryUpdate(incoming)).toBe(false);
  });

  it("ignores short common phrases as valid anchors", () => {
    const existing = makeContext(
      "profile",
      turn(true, "me", "ok", "sure", "later follow-up"),
    );

    const incoming = makeContext(
      "profile",
      turn(true, "me", "ok", "sure", "next step"),
    );

    expect(existing.tryUpdate(incoming)).toBe(false);
  });

  it("merges when the anchor has 3 messages", () => {
    const existing = makeContext(
      "profile",
      turn(true, "me", "hello there", "welcome back", "let me help"),
    );

    const incoming = makeContext(
      "profile",
      turn(true, "me", "hello there", "welcome back", "let me help", "new task"),
    );

    expect(existing.tryUpdate(incoming)).toBe(true);
    expect(flattenedBodies(existing)).toEqual([
      "hello there",
      "welcome back",
      "let me help",
      "new task",
    ]);
  });

  it("accepts a 2-message anchor when one message is meaningfully long", () => {
    const existing = makeContext(
      "profile",
      turn(true, "me", "please review", "thanks"),
    );

    const incoming = makeContext(
      "profile",
      turn(true, "me", "hello", "please review", "thanks"),
    );

    expect(existing.tryUpdate(incoming)).toBe(true);
    expect(flattenedBodies(existing)).toEqual([
      "hello",
      "please review",
      "thanks",
    ]);
  });

  it("clears cached suggestions when merge ends with a new user message", () => {
    const existing = makeContext(
      "profile",
      turn(false, "them", "A", "B", "C"),
    );
    existing.updateSuggestion("C", "C confirmed");

    const incoming = makeContext(
      "profile",
      turn(false, "them", "0"),
      turn(false, "them", "A", "B", "C"),
      turn(true, "me", "D"),
    );

    expect(existing.tryUpdate(incoming)).toBe(true);
    expect(existing.getSuggestion("C")).toBeNull();
    expect(flattenedBodies(existing)).toEqual(["0", "A", "B", "C", "D"]);
  });

  it("returns false instead of throwing on malformed incoming data", () => {
    const existing = makeContext("profile", turn(true, "me", "hello"));
    const malformed = {
      data: {
        turns: [
          {
            userSent: true,
          },
        ],
      },
    } as unknown as ChatContextImpl;

    expect(existing.tryUpdate(malformed)).toBe(false);
    expect(flattenedBodies(existing)).toEqual(["hello"]);
  });

  it("toJSON only exposes extracted context fields", () => {
    const context = new ChatContextImpl(
      makeProfile("profile"),
      {
        title: "Alice",
        turns: [turn(false, "Alice", "hello")],
      },
      "messages",
    );

    expect(context.toJSON()).toEqual({
      type: "chat",
      data: {
        title: "Alice",
        turns: [turn(false, "Alice", "hello")],
      },
    });
  });
});
