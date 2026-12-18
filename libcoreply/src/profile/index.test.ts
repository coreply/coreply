import jsonata from "jsonata";
import { describe, expect, it } from "vitest";
import { generateGenericProfile, builtInProfiles } from "./index";

function getProfile(id: string) {
  const profile = builtInProfiles.find((profile) => profile.id === id);
  if (!profile) {
    throw new Error(`Profile ${id} not found`);
  }
  return profile;
}

describe("WhatsApp web chat extractor", () => {
  it("extracts message containers and uses their position to identify sent messages", async () => {
    const extractor = jsonata(getProfile("whatsapp-web-chat").contextExtractors[0].extractor);
    const snapshot = { children: [{ attributes: { "data-testid": "conversation-panel-wrapper" }, children: [
      { attributes: { "data-testid": "conversation-panel-messages" }, bounds: { left: 100, right: 500 }, children: [
        { isVisible: true, attributes: { "data-testid": "msg-container" }, bounds: { left: 110, right: 300 }, text: "Hello", children: [] },
        { isVisible: true, attributes: { "data-testid": "msg-container" }, bounds: { left: 300, right: 490 }, text: "Hi", children: [] },
      ] },
      { attributes: { "data-testid": "conversation-compose-box-input" }, isContentEditable: true, isVisible: true, isFocused: true },
    ] }] };
    expect(await extractor.evaluate(snapshot)).toEqual({
      type: "chat", label: "messages", snapshotFrequency: "active", turns: [
        { sender: "Others", userSent: false, messages: [{ body: "Hello" }] },
        { sender: "Me", userSent: true, messages: [{ body: "Hi" }] },
      ],
    });
    expect(await extractor.evaluate({ children: [] })).toBeNull();
  });
});

describe("Instagram Android chat extractor", () => {
  const extractor = jsonata(getProfile("com.instagram.android").contextExtractors[0].extractor);
  const composer = { id: "com.instagram.android:id/row_thread_composer_edittext" };
  const question = {
    className: "android.widget.TextView", isVisibleToUser: true,
    text: "What is your fav color?", bounds: { left: 147, right: 633, top: 1219 },
  };
  const reply = { ...question, text: "Blue", bounds: { left: 820, right: 1059, top: 1400 } };
  const legacy = {
    id: "com.instagram.android:id/message_list",
    children: [
      { ...reply, id: "com.instagram.android:id/direct_text_message_text_view" },
      { className: "com.facebook.compose.view.MetaComposeView", children: [{ children: [question] }] },
    ],
  };
  const compose = {
    id: "com.instagram.android:id/direct_thread_lazy_column_host",
    children: [{ children: [{ children: [
      { children: [reply] },
      { children: [{ children: [{ ...question, text: "coreply.app" }] }] },
      { children: [question, { ...question, text: "Tap and hold to react" }] },
    ] }] }],
  };

  const text = (value: string, top: number, height: number, left = 168, right = 600) => ({
    ...question, text: value, bounds: { top, bottom: top + height, left, right },
  });
  const wrap = (...children: object[]) => ({ children });
  const extract = async (list: object) => (await extractor.evaluate({
    bounds: { left: 0, right: 1080 }, children: [list, composer],
  })).turns;

  it.each([legacy.id, compose.id])("separates bodies from group labels, previews and hints in %s", async (id) => {
    const rows = [
      wrap(wrap(wrap(text("media attribution", 271, 36)))),
      wrap(text("A replied to B", 1167, 49, 216, 907), wrap(wrap(text("Long quote", 1270, 200))), text("OK", 1500, 130)),
      wrap(text("02:06", 1650, 42, 24, 1056)),
      wrap(text("B replied to A", 1700, 49), wrap(wrap(text("OK", 1780, 61))), wrap({
        className: "android.widget.Button", contentDescription: "@alex", isVisibleToUser: true,
        bounds: { left: 204, right: 548, top: 1882, bottom: 2001 },
      })),
      wrap(text("Name", 2010, 49), text("02:06", 2070, 102), text("Tap and hold to react", 2180, 38)),
      wrap(text("Wide incoming bubble", 2240, 102, 147, 980)),
    ];
    const children = id === compose.id ? [wrap(wrap(...rows))] : rows.map(row => ({
      className: "com.facebook.compose.view.MetaComposeView", children: [row],
    }));
    expect(await extract({ id, children })).toEqual([
      { body: "OK", quote: "Long quote" }, { body: "@alex", quote: "OK" },
      { body: "02:06" }, { body: "Wide incoming bubble" },
    ].map(message => ({ sender: "Others", userSent: false, messages: [message] })));
  });

  it("pairs native previews with the body in the same row", async () => {
    const native = (body: typeof question, quote: string) => wrap(
      { id: "com.instagram.android:id/direct_context_reply_context_info_text_view" },
      wrap({ ...question, text: quote, id: "com.instagram.android:id/direct_expandable_text_message_text_view" }),
      wrap({ ...body, id: "com.instagram.android:id/direct_text_message_text_view" }),
    );
    expect(await extract({ id: legacy.id, children: [native(question, "First"), native(reply, question.text)] })).toEqual([
      { sender: "Others", userSent: false, messages: [{ body: question.text, quote: "First" }] },
      { sender: "Me", userSent: true, messages: [{ body: reply.text, quote: question.text }] },
    ]);
  });

  it.each([legacy, compose])("extracts ordered turns from $id", async (list) => {
    const snapshot = { bounds: { left: 0, right: 1080 }, children: [list, composer] };
    expect(await extractor.evaluate(snapshot)).toEqual({
      type: "chat", label: "messages", snapshotFrequency: "active", turns: [
        { sender: "Others", userSent: false, messages: [{ body: question.text }] },
        { sender: "Me", userSent: true, messages: [{ body: reply.text }] },
      ],
    });
    expect(await extractor.evaluate({ children: [list] })).toBeNull();
  });
});

describe("Instagram web chat extractor", () => {
  it("extracts incoming and outgoing text and tracks composer focus", async () => {
    const extractor = jsonata(getProfile("instagram-web-chat").contextExtractors[0].extractor);
    const snapshot = {
      children: [
        { role: "group", isVisible: true, bounds: { left: 100, right: 500 }, children: [
          { role: "article", isVisible: true, bounds: { left: 110, right: 300 }, text: "Hello" },
        ] },
        { role: "group", isVisible: true, bounds: { left: 100, right: 500 }, children: [
          { role: "article", isVisible: true, bounds: { left: 300, right: 490 }, text: "Hi" },
        ] },
        { tagName: "DIV", isVisible: true, isContentEditable: true, isFocused: true, attributes: { "data-lexical-editor": "true" } },
      ],
    };
    expect(await extractor.evaluate(snapshot)).toEqual({
      type: "chat", label: "messages", snapshotFrequency: "active", turns: [
        { sender: "Others", userSent: false, messages: [{ body: "Hello" }] },
        { sender: "Me", userSent: true, messages: [{ body: "Hi" }] },
      ],
    });
    expect(await extractor.evaluate({ children: snapshot.children.slice(0, 2) })).toBeNull();
  });
});

describe("screen extractors", () => {
  it("emits text and children on every generic screen node", async () => {
    const profile = generateGenericProfile("com.example.app", "Example");
    const result = await jsonata(profile.contextExtractors[0].extractor).evaluate({
      children: [
        { text: "Leaf" },
        { text: null, children: [{ text: "Nested" }] },
      ],
    });

    expect(result).toEqual({
      type: "screen",
      label: "screen",
      snapshotFrequency: "frequent",
      text: "",
      children: [
        { text: "Leaf", children: [] },
        { text: "", children: [{ text: "Nested", children: [] }] },
      ],
    });
  });

  it("does not create a generic context solely because empty text fields exist", async () => {
    const profile = generateGenericProfile("com.example.app", "Example");
    expect(await jsonata(profile.contextExtractors[0].extractor).evaluate({ children: [{ text: "" }] })).toBeNull();
  });

  it("excludes focused editable nodes and their descendants from generic screen context", async () => {
    const profile = generateGenericProfile("com.example.app", "Example");
    const extractor = jsonata(profile.contextExtractors[0].extractor);
    const page = {
      children: [
        { text: "Screen content" },
        { text: "Draft", isEditable: true, isFocused: true, children: [{ text: "Nested draft" }] },
        { text: "Unfocused editable", isEditable: true, isFocused: false },
        { text: "Focused non-editable", isEditable: false, isFocused: true },
      ],
    };
    const result = await extractor.evaluate(page);
    expect(result).toEqual({
      type: "screen", label: "screen", snapshotFrequency: "active", text: "",
      children: [
        { text: "Screen content", children: [] },
        { text: "Unfocused editable", children: [] },
        { text: "Focused non-editable", children: [] },
      ],
    });
    page.children[1].text = "Changed draft";
    expect(await extractor.evaluate(page)).toEqual(result);
    expect(await extractor.evaluate({ children: [page.children[1]] })).toBeNull();
  });

  it("emits required fields in the Tinder screen tree", async () => {
    const profile = getProfile("com.tinder");
    const result = await jsonata(profile.contextExtractors[1].extractor).evaluate({
      children: [{ id: "com.tinder:id/user_rec_sparks_profile", children: [{ text: "Profile" }] }],
    });

    expect(result).toEqual({
      type: "screen",
      label: "user_profile",
      snapshotFrequency: "frequent",
      text: "",
      children: [{ text: "Profile", children: [] }],
    });
  });

  it("excludes focused editable nodes from the Tinder screen tree", async () => {
    const extractor = jsonata(getProfile("com.tinder").contextExtractors[1].extractor);
    const result = await extractor.evaluate({
      children: [{ id: "com.tinder:id/user_rec_sparks_profile", children: [
        { text: "Profile" },
        { text: "Draft", isEditable: true, isFocused: true, children: [{ text: "Nested draft" }] },
      ] }],
    });
    expect(result).toEqual({
      type: "screen", label: "user_profile", snapshotFrequency: "frequent", text: "",
      children: [{ text: "Profile", children: [] }],
    });
  });

  it("emits empty children for the Perplexity search composer", async () => {
    const profile = getProfile("ai.perplexity.app.android");
    const result = await jsonata(profile.contextExtractors[0].extractor).evaluate({
      children: [{ id: "input-search", isFocused: true }, { id: "home-screen" }],
    });

    expect(result).toEqual({
      type: "screen",
      label: "search",
      snapshotFrequency: "active",
      text: "Perplexity search composer",
      children: [],
    });
  });
});
