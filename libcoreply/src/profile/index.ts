// ** Implemented Profile type with extractors, platform, and drop rule
/* A Profile contains:
- an id
- an array of extractors
- a field 'platform' : 'android' | 'web'
- a drop rule defining how context would be dropped when this profile is active. e.g. {
  differentProfile: 0,
  sameProfile: {
    chat: 1
    todoList: 2
  }
} instructs store to remove all contexts not from this profile, keep the latest chat type context, and the two latest contexts with label 'todoList'.

An extractor contains:
- a JSONata that takes a representation of the AccessibilityNodeInfo (android) / DOM tree (web) of the entire rootInActiveWindow (android)/ webpage (web) and results in a structured object containing the following:
  - a field indicating how the native layer should collect snapshots in the future: 'minimal' | 'frequent' | 'active', rationale: 
    'minimal' when the snapshot is not used at a context, signalling the screen is not important, so only updates when major changes occur is enough;
    'frequent' when context is detected, so updates should be sent more frequently to capture more;
    'active' is same frequency as 'frequent', plus sending all typing updates as this indicate the focus target should activate coreply.
  - literal type of the context: 'chat' | 'screen'
  - an optional arbitrary (except 'chat' and 'screen') label
  - the structured data compatible with that type of context
*/

import type { DropRule, Profile } from "./schema";
import { exactPackageRule, profileSchema } from "./schema";
export * from "./schema";

interface BuiltInDefinition {
  id: string;
  extractors: string[]; // array of JSONata expressions
  platform: "android" | "web";
  dropRule: DropRule;
}

interface TemplateGroup {
  rule: string; // A coarse rule that matches packageNames (android) or URLs (web), serves as id at the same time.
  profiles: BuiltInDefinition[];
}

const buildWhatsAppChatExtractor = (packageName: string) => `(
  $packageId := "${packageName}";
  $rootBounds := $.bounds;
  $hasInput := $count($.**[id = $packageId & ":id/entry"]) > 0;
  $rows := $.**[
    viewIdResourceName = $packageId & ":id/conversation_text_row" and
    $count(children[
      (id = $packageId & ":id/message_text" or id = $packageId & ":id/caption") and
      isVisibleToUser = true
    ]) > 0
  ];
  $result := $not($hasInput) ? null : (
    $count($rows) = 0 ? {
      "type": "chat",
      "label": "messages",
      "snapshotFrequency": "active",
      "turns": []
    } : (
      $sorted := $sort($rows, function($a, $b) {
        $a.bounds.top > $b.bounds.top or
        ($a.bounds.top = $b.bounds.top and $a.bounds.left > $b.bounds.left)
      });
      $turns := [$map($sorted, function($row) {(
        $messageNode := $row.children[
          (id = $packageId & ":id/message_text" or id = $packageId & ":id/caption") and
          isVisibleToUser = true
        ][0];
        $quoteNode := $row.**[id = $packageId & ":id/quoted_text" and isVisibleToUser = true][0];
        $timeNode := $row.**[id = $packageId & ":id/date"][0];
        $nameNode := $row.**[id = $packageId & ":id/name_in_group_tv" and isVisibleToUser = true][0];
         $userSent := $exists($row.**[id = $packageId & ":id/status"][0]) or
           (($messageNode.bounds.left + $messageNode.bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2);
        {
          "sender": $userSent ? "Me" : ($exists($nameNode.text) ? $nameNode.text : "Others"),
          "userSent": $userSent,
          "messages": [{
            "body": $messageNode.text,
            "time": $exists($timeNode.text) ? $timeNode.text : "",
            "quote": $exists($quoteNode.text) ? $quoteNode.text : ""
          }]
        }
      )})];
      {
        "type": "chat",
        "label": "messages",
        "snapshotFrequency": "active",
        "turns": $turns
      }
    )
  );
  $result
)`;

// ** Fixed JSONata syntax: replaced custom shorthand with standard $.** for recursive descent
const templateGroups: TemplateGroup[] = [
  {
    rule: "web.whatsapp.com",
    profiles: [
      {
        id: "whatsapp-web-chat",
        platform: "web",
        dropRule: { differentProfile: 0, sameProfile: 1 },
        extractors: [
          `(
            $wrapper := $.**[$lookup(attributes, "data-testid") = "conversation-panel-wrapper"][0];
            $editor := $wrapper.**[$lookup(attributes, "data-testid") = "conversation-compose-box-input" and isContentEditable = true and isVisible = true][0];
            $panel := $wrapper.**[$lookup(attributes, "data-testid") = "conversation-panel-messages"][0];
            $rows := $panel.**[$lookup(attributes, "data-testid") = "msg-container" and isVisible = true];
            $turns := $count($rows) = 0 ? [] : [$map($rows, function($row) {(
              $userSent := ($row.bounds.left + $row.bounds.right) > ($panel.bounds.left + $panel.bounds.right);
              $row.text != null and $trim($row.text) != "" ? {"sender": $userSent ? "Me" : "Others", "userSent": $userSent, "messages": [{"body": $row.text}]} : null
            )})[$ != null]];
            $editor ? {"type": "chat", "label": "messages", "snapshotFrequency": $editor.isFocused ? "active" : "frequent", "turns": $turns} : null
          )`,
        ],
      },
    ],
  },
  {
    rule: "www.instagram.com",
    profiles: [
      {
        id: "instagram-web-chat",
        platform: "web",
        dropRule: { differentProfile: 0, sameProfile: 1 },
        extractors: [
          `(
            $editor := $.**[tagName = "DIV" and isContentEditable = true and isVisible = true and $lookup(attributes, "data-lexical-editor") = "true"][0];
            $rows := $.**[role = "group" and isVisible = true and $exists($.**[role = "article"])];
            $turns := $count($rows) = 0 ? [] : [$map($rows, function($row) {(
              $message := $row.**[role = "article" and isVisible = true and text != null and $trim(text) != ""][0];
              $userSent := ($message.bounds.left + $message.bounds.right) > ($row.bounds.left + $row.bounds.right);
              $message ? {"sender": $userSent ? "Me" : "Others", "userSent": $userSent, "messages": [{"body": $message.text}]} : null
            )})[$ != null]];
            $editor ? {"type": "chat", "label": "messages", "snapshotFrequency": $editor.isFocused ? "active" : "frequent", "turns": $turns} : null
          )`,
        ],
      },
    ],
  },
  {
    rule: "gemini.google.com",
    profiles: [
      {
        id: "gemini-web-chat",
        platform: "web",
        dropRule: { differentProfile: 0, sameProfile: 1 },
        extractors: [
          `(
            $matches := $.**[(isContentEditable = true and isVisible = true and $contains(className, "ql-editor") and $contains(className, "textarea")) or (tagName = "DIV" and $contains(className, "conversation-container"))];
            $editor := $matches[isContentEditable = true and isVisible = true and $contains(className, "ql-editor") and $contains(className, "textarea")][0];
            $containers := $matches[tagName = "DIV" and $contains(className, "conversation-container")];
            $turns := $count($containers) = 0 ? [] : $reduce($containers, function($turns, $container) {(
              $user := $container.**[tagName = "P" and $contains(className, "query-text-line")][0];
              $assistant := $container.**[tagName = "DIV" and $contains(className, "markdown") and isVisible = true][0];
              $append($turns, $append(
                $user ? [{"sender": "Me", "userSent": true, "messages": [{"body": $user.text}]}] : [],
                $assistant ? [{"sender": "Others", "userSent": false, "messages": [{"body": $assistant.text}]}] : []
              ))
            )}, []);
            $editor ? {"type": "chat", "label": "messages", "snapshotFrequency": $editor.isFocused ? "active" : "frequent", "turns": $turns} : null
          )`,
        ],
      },
    ],
  },
  {
    rule: "chatgpt.com",
    profiles: [
      {
        id: "chatgpt-web-chat",
        platform: "web",
        dropRule: { differentProfile: 0, sameProfile: 1 },
        extractors: [
          `(
            $matches := $.**[(id = "mobile-composer-prompt" and isVisible = true) or $lookup(attributes, "data-message-role") in ["user", "assistant"]];
            $editor := $matches[id = "mobile-composer-prompt" and isVisible = true][0];
            $rows := $matches[$lookup(attributes, "data-message-role") in ["user", "assistant"]];
            $turns := $count($rows) = 0 ? [] : [$map($rows, function($row) {(
              $body := $row.**[isVisible = true and ($exists($lookup(attributes, "data-user-message-copy")) or $exists($lookup(attributes, "data-assistant-markdown")))][0];
              {"sender": $lookup($row.attributes, "data-message-role") = "user" ? "Me" : "Others", "userSent": $lookup($row.attributes, "data-message-role") = "user", "messages": $body ? [{"body": $body.text}] : []}
            )})];
            $editor ? {"type": "chat", "label": "messages", "snapshotFrequency": $editor.isFocused ? "active" : "frequent", "turns": $turns} : null
          )`,
        ],
      },
    ],
  },
  {
    rule: "www.perplexity.ai",
    profiles: [
      {
        id: "perplexity-web-chat",
        platform: "web",
        dropRule: { differentProfile: 0, sameProfile: 1 },
        extractors: [
          `(
            $editor := $.**[id = "ask-input" and isContentEditable = true and isVisible = true][0];
            $entries := $.**[$exists($lookup(attributes, "data-workflow-entry")) or $exists($lookup(attributes, "data-workflow-final-text"))];
            $turns := $count($entries) = 0 ? [] : [$map($entries, function($entry) {(
              $userSent := $exists($lookup($entry.attributes, "data-workflow-entry"));
              $body := $entry.**[$lookup(attributes, "data-renderer") = "lm" and isVisible = true and ($userSent or $contains(className, "prose"))][0];
              $body ? {"sender": $userSent ? "Me" : "Others", "userSent": $userSent, "messages": [{"body": $body.text}]} : null
            )})[$ != null]];
            $editor ? {"type": "chat", "label": "messages", "snapshotFrequency": $editor.isFocused ? "active" : "frequent", "turns": $turns} : null
          )`,
        ],
      },
    ],
  },
  {
    rule: "chat.mistral.ai",
    profiles: [
      {
        id: "mistral-vibe-web-chat",
        platform: "web",
        dropRule: { differentProfile: 0, sameProfile: 1 },
        extractors: [
          `(
            $editor := $.**[tagName = "DIV" and isContentEditable = true and isVisible = true and $contains(className, "ProseMirror")][0];
            $editor ? {"type": "chat", "label": "messages", "snapshotFrequency": $editor.isFocused ? "active" : "frequent", "turns": []} : null
          )`,
        ],
      },
    ],
  },
  {
    rule: "127.0.0.1",
    profiles: [
      {
        id: "opencode-web-chat",
        platform: "web",
        dropRule: { differentProfile: 0, sameProfile: 1 },
        extractors: [
          `(
            $editor := $.**[
              tagName = "DIV" and
              isContentEditable = true and
              isVisible = true and
              ariaLabel = "Prompt" and
              $lookup(attributes, "data-component") = "composer-editor"
            ][0];
            $rows := $.**[
              isVisible = true and
              $lookup(attributes, "data-timeline-row") in ["UserMessage", "AssistantPart"]
            ];
            $turns := $count($rows) = 0 ? [] : [$map($rows, function($row) {(
              $userSent := $lookup($row.attributes, "data-timeline-row") = "UserMessage";
              $body := $userSent
                ? $row.**[$lookup(attributes, "data-slot") = "user-message-body" and isVisible = true and text != null and $trim(text) != ""][0]
                : $row.**[$lookup(attributes, "data-slot") = "text-part-body" and isVisible = true and text != null and $trim(text) != ""][0];
              $body ? {"sender": $userSent ? "Me" : "Others", "userSent": $userSent, "messages": [{"body": $body.text}]} : null
            )})[$ != null]];
            $editor ? {"type": "chat", "label": "messages", "snapshotFrequency": $editor.isFocused ? "active" : "frequent", "turns": $turns} : null
          )`,
        ],
      },
    ],
  },
  {
    rule: "com.whatsapp",
    profiles: [
      {
        id: "whatsapp-chat",
        extractors: [buildWhatsAppChatExtractor("com.whatsapp")],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "org.telegram.messenger",
    profiles: [
      {
        id: "telegram-chat",
        extractors: [
          `(
            $rootBounds := $.bounds;
            $input := $.**[packageName = "org.telegram.messenger" and className = "android.widget.EditText" and isFocused = true][0];
            $hasTrigger := $exists($input) and (($rootBounds.top + $rootBounds.bottom) / 2 < $input.bounds.bottom);
            $bubbles := $.**[
              packageName = "org.telegram.messenger" and
              className = "android.view.ViewGroup" and
              text != null and
              $trim(text) != "" and
              bounds.bottom <= $input.bounds.top
            ];
             $result := ($not($hasTrigger) or $count($bubbles) = 0) ? null : (
               $sorted := $sort($bubbles, function($a, $b) { $a.bounds.top > $b.bounds.top });
               $turns := $sorted[].{
                 "sender": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2) ? "Me" : "Others",
                 "userSent": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2),
                 "messages": [{
                   "body": text
                 }]
               };
              {
                "type": "chat",
                "label": "messages",
                "snapshotFrequency": "active",
                "turns": $turns
              }
            );
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "com.whatsapp.w4b",
    profiles: [
      {
        id: "whatsapp-business-chat",
        extractors: [buildWhatsAppChatExtractor("com.whatsapp.w4b")],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "org.telegram.messenger.web",
    // ** Fixed platform from web to android as this is an Android app package
    profiles: [
      {
        id: "telegram-web-chat",
        extractors: [
          `(
            $rootBounds := $.bounds;
            $input := $.**[packageName = "org.telegram.messenger.web" and className = "android.widget.EditText" and isFocused = true][0];
            $hasTrigger := $exists($input) and (($rootBounds.top + $rootBounds.bottom) / 2 < $input.bounds.bottom);
             $bubbles := $.**[
               packageName = "org.telegram.messenger.web" and
               className = "android.view.ViewGroup" and
               text != null and
               $trim(text) != "" and
               bounds.bottom <= $input.bounds.top
             ];
             $result := ($not($hasTrigger) or $count($bubbles) = 0) ? null : (
               $sorted := $sort($bubbles, function($a, $b) { $a.bounds.top > $b.bounds.top });
               $turns := $sorted[].{
                 "sender": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2) ? "Me" : "Others",
                 "userSent": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2),
                 "messages": [{"body": text}]
               };
              {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
            );
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "jp.naver.line.android",
    profiles: [
      {
        id: "line-chat",
        extractors: [
          `(
            $rootBounds := $.bounds;
            $hasInput := $count($.**[id = "jp.naver.line.android:id/chat_ui_message_edit"] ) > 0;
             $messages := $.**[id = "jp.naver.line.android:id/chat_ui_message_text"];
             $result := $not($hasInput) ? null : (
               $count($messages) = 0 ? {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": []} : (
                 $sorted := $sort($messages, function($a, $b) { $a.bounds.top > $b.bounds.top });
                 $turns := $sorted[].{
                   "sender": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2) ? "Me" : "Others",
                   "userSent": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2),
                   "messages": [{"body": text}]
                 };
                {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
              )
            );
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "com.instagram.android",
    profiles: [
      {
        id: "instagram-chat",
        extractors: [
          `(
            $rootBounds := $.bounds;
            $hasInput := $count($.**[id = "com.instagram.android:id/row_thread_composer_edittext"]) > 0;
            $composeHost := $.**[id = "com.instagram.android:id/direct_thread_lazy_column_host"][0];
            $messageList := $.**[id = "com.instagram.android:id/message_list"][0];
            $width := $rootBounds.right - $rootBounds.left;
            $visibleText := function($n) {
              $n.isVisibleToUser and $type($n.text) = "string" and $trim($n.text) != ""
            };
            $height := function($n) { $n.bounds.bottom - $n.bounds.top };
            $composeRow := function($row) {(
              /* A reply preview is nested between the header and the body.
                 Never compare its height with the height of the body. */
              $preview := ($row.children.children.children[
                className = "android.widget.TextView" and $visibleText($)
              ])[-1];
              $texts := $row.children[
                className = "android.widget.TextView" and $visibleText($) and
                ($not($exists($preview)) or bounds.top > $preview.bounds.top) and
                $not(bounds.right - bounds.left > $width * 0.9 and
                  $abs(bounds.left + bounds.right - $rootBounds.left - $rootBounds.right) < $width * 0.05)
              ];
              /* The bubble is usually taller than the name above or the hint below. */
              $body := $reduce($texts, function($best, $next) {
                $height($next) > $height($best) ? $next : $best
              });
              $mention := ($row.children.children[
                className = "android.widget.Button" and isVisibleToUser and
                $contains(contentDescription, /^@/) and
                ($not($exists($preview)) or bounds.top > $preview.bounds.top)
              ])[0];
              $exists($body) ? {"bounds": $body.bounds, "body": $body.text, "quote": $preview.text} :
              $exists($mention) ? {"bounds": $mention.bounds, "body": $mention.contentDescription, "quote": $preview.text}
            )};
            $messages := $exists($composeHost) ? [
              $composeHost.children.children.children.$composeRow($)
            ] : [
              $messageList.**[className = "com.facebook.compose.view.MetaComposeView"].children.$composeRow($),
              $messageList.children.(
                $body := ($.**[id = "com.instagram.android:id/direct_text_message_text_view" and $visibleText($)])[0];
                $quote := $exists($.**[id = "com.instagram.android:id/direct_context_reply_context_info_text_view"]) ?
                  ($.**[id = "com.instagram.android:id/direct_expandable_text_message_text_view" and $visibleText($)])[0];
                $exists($body) ? {"bounds": $body.bounds, "body": $body.text, "quote": $quote.text}
              )
            ];
            $result := $not($hasInput) ? null : (
              $count($messages) = 0 ? {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": []} : (
                $sorted := $sort($messages, function($a, $b) { $a.bounds.top > $b.bounds.top });
                $turns := [$map($sorted, function($message) {(
                  $left := $message.bounds.left - $rootBounds.left;
                  $right := $rootBounds.right - $message.bounds.right;
                  /* Received bubbles reserve the avatar gutter even without an avatar. */
                  $sent := $right < $left and ($right < $width * 0.05 or $left > $width * 0.18);
                  {
                    "sender": $sent ? "Me" : "Others",
                    "userSent": $sent,
                    "messages": [{"body": $message.body, "quote": $message.quote}]
                  }
                )})];
                {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
              )
            );
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "org.thoughtcrime.securesms",
    profiles: [
      {
        id: "signal-chat",
        extractors: [
          `(
            $rootBounds := $.bounds;
            $hasInput := $count($.**[id = "org.thoughtcrime.securesms:id/embedded_text_editor"]) > 0;
             $messages := $.**[id = "org.thoughtcrime.securesms:id/conversation_item_body"];
             $result := $not($hasInput) ? null : (
               $count($messages) = 0 ? {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": []} : (
                 $sorted := $sort($messages, function($a, $b) { $a.bounds.top > $b.bounds.top });
                 $turns := $sorted[].{
                   "sender": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2) ? "Me" : "Others",
                   "userSent": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2),
                   "messages": [{"body": text}]
                 };
                {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
              )
            );
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "com.discord",
    profiles: [
      {
        id: "discord-chat",
        extractors: [
          `(
            $rootBounds := $.bounds;
            $hasInput := $count($.**[id = "com.discord:id/chat_input_edit_text"]) > 0;
             $messageNodes := $.**[id = "com.discord:id/accessories_view"].(
               $count(children) > 0 ? children[0] : $
             );
             $result := $not($hasInput) ? null : (
               $count($messageNodes) = 0 ? {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": []} : (
                 $sorted := $sort($messageNodes, function($a, $b) { $a.bounds.top > $b.bounds.top });
                 $turns := $sorted[].{
                   "sender": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2) ? "Me" : "Others",
                   "userSent": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2),
                   "messages": [{"body": text ?? ""}]
                 };
                {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
               )
             );
             $result
           )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "co.hinge.app",
    profiles: [
      {
        id: "hinge-chat",
        extractors: [
          `(
            $rootBounds := $.bounds;
            $hasInput := $count($.**[id = "co.hinge.app:id/messageComposition"]) > 0;
             $messages := $.**[id = "co.hinge.app:id/chatBubble"];
             $result := $not($hasInput) ? null : (
               $count($messages) = 0 ? {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": []} : (
                 $sorted := $sort($messages, function($a, $b) { $a.bounds.top > $b.bounds.top });
                 $turns := $sorted[].{
                   "sender": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2) ? "Me" : "Others",
                   "userSent": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2),
                   "messages": [{"body": text}]
                 };
                {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
              )
            );
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "com.tinder",
    profiles: [
      {
        id: "tinder-chat",
        extractors: [
          `(
            $rootBounds := $.bounds;
            $hasInput := $count($.**[id = "com.tinder:id/textMessageInput"]) > 0;
             $messages := $.**[id = "com.tinder:id/chatTextMessageContent"];
             $result := $not($hasInput) ? null : (
               $count($messages) = 0 ? {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": []} : (
                 $sorted := $sort($messages, function($a, $b) { $a.bounds.top > $b.bounds.top });
                 $turns := $sorted[].{
                   "sender": (((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2)) ? "Me" : "Others",
                   "userSent": (((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2)),
                   "messages": [{"body": text}]
                 };
                {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
              )
            );
            $result
          )`,
          `(
            $profilePage := $.**[id = "com.tinder:id/user_rec_sparks_profile"][];
            $isProfilePage := $count($profilePage) = 1;
            $extractNestedText := function($node) {(
                $node.isEditable = true and $node.isFocused = true ? {"text": "", "children": []} : {"text": $exists($node.text) and $node.text != null ? $node.text : "", "children": $append([], $map($node.children[($count(children) > 0 or text != null) and $not(isEditable = true and isFocused = true)], $extractNestedText))}
            )};
            $screenText := $extractNestedText($profilePage[0]);
             $result := $isProfilePage ? (
               $merge([{"type": "screen", "label": "user_profile", "snapshotFrequency": "frequent"}, $screenText])
             ) : null;
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: {
            messages: 1,
            user_profile: 1,
          },
        },
      },
    ],
  },
  {
    rule: "com.vr.heymandi",
    profiles: [
      {
        id: "heymandi-chat",
        extractors: [
          `(
            $rootBounds := $.bounds;
            $hasInput := $count($.**[id = "com.vr.heymandi:id/messageInput"]) > 0;
             $messages := $.**[id = "com.vr.heymandi:id/messageText"];
             $result := $not($hasInput) ? null : (
               $count($messages) = 0 ? {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": []} : (
                 $sorted := $sort($messages, function($a, $b) { $a.bounds.top > $b.bounds.top });
                 $turns := $sorted[].{
                   "sender": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2) ? "Me" : "Others",
                   "userSent": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2),
                   "messages": [{"body": text}]
                 };
                {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
              )
            );
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "com.android.systemui",
    profiles: [
      {
        id: "systemui",
        extractors: [
          `(
            $input := $.**[isFocused = true and isEditable = true][0];
            $expandedAreas := $.**[id = "com.android.systemui:id/expanded"];
            $notificationRows := $.**[id = "com.android.systemui:id/expandableNotificationRow"];
            $targets := $count($expandedAreas) > 0 ? $expandedAreas : $notificationRows;
            $candidates := $input ? $targets[bounds.top <= $input.bounds.top] : [];
            $closest := $count($candidates) > 0 ? $sort($candidates, function($a, $b) { $a.bounds.top < $b.bounds.top })[0] : null;
            $messages := $closest ? $closest.**[id != null and $contains(id, "android:id/message_text")] : [];
            $result := ($not($input) or $not($closest) or $count($messages) = 0) ? null : (
              $sorted := $sort($messages, function($a, $b) { $a.bounds.top > $b.bounds.top });
              $turns := $sorted[].{
                "sender": "Others",
                "userSent": false,
                "messages": [{"body": text ?? ""}]
              };
              {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
            );
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "tw.nekomimi.nekogram",
    profiles: [
      {
        id: "nekogram-chat",
        extractors: [
          `(
            $rootBounds := $.bounds;
            $contentNodes := $.**[id = "android:id/content"];
            $contentNode := (($count($contentNodes) = 1) and ($contentNodes[0].packageName = "tw.nekomimi.nekogram")) ? $contentNodes[0] : null;
            $input := $.**[packageName = "tw.nekomimi.nekogram" and className = "android.widget.EditText" and isFocused = true][0];
            $hasTrigger := $contentNode and $input and (($contentNode.bounds.top + $contentNode.bounds.bottom) / 2 < $input.bounds.bottom);
             $bubbles := $.**[className = "android.view.ViewGroup" and text != null and text != ""];
             $result := ($not($hasTrigger) or $count($bubbles) = 0) ? null : (
               $sorted := $sort($bubbles, function($a, $b) { $a.bounds.top > $b.bounds.top });
               $turns := $sorted[].{
                 "sender": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2) ? "Me" : "Others",
                 "userSent": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2),
                 "messages": [{"body": text}]
               };
              {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
            );
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "com.mattermost.rn",
    profiles: [
      {
        id: "mattermost-chat",
        extractors: [
          `(
            $hasInput := $count($.**[id = "channel.post_draft.post.input"]) > 0;
            $messageRows := $.**[
              $exists(children[viewIdResourceName = "markdown_paragraph"])
            ];
            $messages := $distinct(
              $messageRows.children[
                className = "android.widget.TextView" and
                text != null and
                $trim(text) != "" and
                $not(id = "post_header.display_name") and
                $not(id = "post_header.date_time") and
                $not(id = "post_footer.reply_count")
              ]
            );
            $result := $not($hasInput) ? null : (
              $count($messages) = 0 ? {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": []} : (
                $sorted := $sort($messages, function($a, $b) { $a.bounds.top > $b.bounds.top });
                $turns := $sorted[].{
                  "sender": "Others",
                  "userSent": false,
                  "messages": [{"body": text}]
                };
                {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
              )
            );
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "com.google.android.apps.messaging",
    profiles: [
      {
        id: "google-messages-chat",
        extractors: [
          `(
            $rootBounds := $.bounds;
            $hasInput := $count($.**[id = "com.google.android.apps.messaging:id/compose_message_text"]) > 0;
             $messages := $.**[viewIdResourceName = "message_text"];
             $result := $not($hasInput) ? null : (
               $count($messages) = 0 ? {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": []} : (
                 $sorted := $sort($messages, function($a, $b) { $a.bounds.top > $b.bounds.top });
                 $turns := $sorted[].{
                   "sender": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2) ? "Me" : "Others",
                   "userSent": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2),
                   "messages": [{"body": text}]
                 };
                {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
              )
            );
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "com.facebook.orca",
    profiles: [
      {
        id: "messenger-chat",
        extractors: [
          `(
             $rootBounds := $.bounds;
              $hasInput := $count($.**[packageName = "com.facebook.orca" and isFocused = true]) > 0;
              $bubbles := $.**[className = "android.view.ViewGroup" and text != null and $trim(text) != ""];
              $result := ($not($hasInput) or $count($bubbles) = 0) ? null : (
                $sorted := $sort($bubbles, function($a, $b) { $a.bounds.top > $b.bounds.top });
                $messagesWithSender := [$map($sorted, function($bubble) {
                  {
                    "sender": (($bubble.bounds.left + $bubble.bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2) ? "Me" : "Others",
                    "userSent": (($bubble.bounds.left + $bubble.bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2),
                    "body": $substringAfter($bubble.text, ", ")
                  }
                })];
                $groupTurns := function($remaining, $current, $acc) {
                  $count($remaining) = 0 ?
                    ($current ? $append($acc, $current) : $acc)
                  : (
                    $msg := $remaining[0];
                    $nextCurrent := $current = null ? {
                      "sender": $msg.sender,
                      "userSent": $msg.userSent,
                      "messages": [{"body": $msg.body}]
                    } : (
                      ($current.sender = $msg.sender and $current.userSent = $msg.userSent) ? {
                        "sender": $current.sender,
                        "userSent": $current.userSent,
                        "messages": $append($current.messages, {"body": $msg.body})
                      } : {
                        "sender": $msg.sender,
                        "userSent": $msg.userSent,
                        "messages": [{"body": $msg.body}]
                      }
                    );
                    $nextAcc := $current != null and ($current.sender != $msg.sender or $current.userSent != $msg.userSent) ? $append($acc, $current) : $acc;
                    $groupTurns($remaining[[1..$count($remaining)-1]], $nextCurrent, $nextAcc)
                  )
                };
                $turns := $groupTurns($messagesWithSender, null, []);
                {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
              );
              $result
            )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "com.snapchat.android",
    profiles: [
      {
        id: "snapchat-chat",
        extractors: [
          `(
            $hasInput := $count($.**[id = "com.snapchat.android:id/chat_input_text_field"]) > 0;
            $messages := $.**[className = "javaClass" and text != null and text != ""];
            $result := $not($hasInput) ? null : (
              $count($messages) = 0 ? {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": []} : (
                $sorted := $sort($messages, function($a, $b) { $a.bounds.top > $b.bounds.top });
                $turns := $sorted[].{
                  "sender": "Others",
                  "userSent": false,
                  "messages": [{"body": text}]
                };
                {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
              )
            );
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "com.microsoft.teams",
    profiles: [
      {
        id: "teams-chat",
        extractors: [
          `(
            $rootBounds := $.bounds;
            $hasInput := $count($.**[id = "com.microsoft.teams:id/message_area_edit_text"]) > 0;
             $messages := $.**[id = "com.microsoft.teams:id/rich_text_layout"];
             $result := $not($hasInput) ? null : (
               $count($messages) = 0 ? {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": []} : (
                 $sorted := $sort($messages, function($a, $b) { $a.bounds.top > $b.bounds.top });
                 $turns := $sorted[].{
                   "sender": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2) ? "Me" : "Others",
                   "userSent": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2),
                   "messages": [{"body": contentDescription ?? ""}]
                 };
                {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
              )
            );
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "com.viber.voip",
    profiles: [
      {
        id: "viber-chat",
        extractors: [
          `(
            $rootBounds := $.bounds;
            $hasInput := $count($.**[id = "com.viber.voip:id/send_text"]) > 0;
             $messages := $.**[id = "com.viber.voip:id/textMessageView"];
             $result := $not($hasInput) ? null : (
               $count($messages) = 0 ? {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": []} : (
                 $sorted := $sort($messages, function($a, $b) { $a.bounds.top > $b.bounds.top });
                 $turns := $sorted[].{
                   "sender": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2) ? "Me" : "Others",
                   "userSent": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2),
                   "messages": [{"body": text}]
                 };
                {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
              )
            );
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "com.beeper.android",
    profiles: [
      {
        id: "beeper-chat",
        extractors: [
          `(
            $rootBounds := $.bounds;
            $contentNode := $.**[id = "android:id/content"][0];
            $input := $.**[packageName = "com.beeper.android" and isFocused = true][0];
            $hasTrigger := $contentNode and $input and (($contentNode.bounds.top + $contentNode.bounds.bottom) / 2 < $input.bounds.bottom);
             $messages := $.**[viewIdResourceName = "messageBubbleTextContent"];
             $result := ($not($hasTrigger) or $count($messages) = 0) ? null : (
               $sorted := $sort($messages, function($a, $b) { $a.bounds.top > $b.bounds.top });
               $turns := $sorted[].{
                 "sender": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2) ? "Me" : "Others",
                 "userSent": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2),
                 "messages": [{"body": text}]
               };
              {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
            );
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "com.openai.chatgpt",
    profiles: [
      {
        id: "chatgpt-chat",
        extractors: [
          `(
            $input := $.**[className = "android.widget.EditText" and isFocused = true][0];
            $contentNode := $.**[id = "android:id/content"][0];
            $hasTrigger := $contentNode and $input and (($contentNode.bounds.top + $contentNode.bounds.bottom) / 2 < $input.bounds.bottom);
            $messages := $input ? $.**[text != null and $trim(text) != "" and $not(isShowingHintText) and $not(isFocused) and bounds.top <= $input.bounds.top] : [];
            $result := ($not($hasTrigger) or $count($messages) = 0) ? null : (
              $sorted := $sort($messages, function($a, $b) { $a.bounds.top > $b.bounds.top });
              $turns := $sorted[].{
                "sender": "OnScreen",
                "userSent": false,
                "messages": [{"body": text}]
              };
              {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
            );
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  {
    rule: "ai.perplexity.app.android",
    profiles: [
      {
        id: "perplexity-home-search",
        extractors: [
          `(
            $input := $.**[id = "input-search" and isFocused = true][0];
            $isHomeScreen := $count($.**[id = "home-screen"]) > 0;
            $result := ($not($input) or $not($isHomeScreen)) ? null : {
              "type": "screen",
              "label": "search",
              "snapshotFrequency": "active",
               "text": "Perplexity search composer",
               "children": []
            };
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
      {
        id: "perplexity-chat",
        extractors: [
          `(
            $rootBounds := $.bounds;
            $hasInput := $count($.**[id = "input-search"]) > 0;
            $thread := $.**[viewIdResourceName = "thread-screen"][0];
            $allTextViews := $thread ? $thread.**[className = "android.widget.TextView" and text != null and $trim(text) != ""] : [];
            $relatedTextViews := $thread ? $thread.**[viewIdResourceName != null and $contains(viewIdResourceName, "related")].**[className = "android.widget.TextView" and text != null and $trim(text) != ""] : [];
            $messages := $filter($allTextViews, function($msg) {
              $count($relatedTextViews[text = $msg.text and bounds.top = $msg.bounds.top and bounds.left = $msg.bounds.left and bounds.right = $msg.bounds.right and bounds.bottom = $msg.bounds.bottom]) = 0
            });
             $result := ($not($hasInput) or $not($thread) or $count($messages) = 0) ? null : (
               $sorted := $sort($messages, function($a, $b) { $a.bounds.top > $b.bounds.top });
               $turns := $sorted[].{
                 "sender": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2) ? "Me" : "Others",
                 "userSent": ((bounds.left + bounds.right) / 2) > (($rootBounds.left + $rootBounds.right) / 2),
                 "messages": [{"body": text}]
               };
              {"type": "chat", "label": "messages", "snapshotFrequency": "active", "turns": $turns}
            );
            $result
          )`,
        ],
        platform: "android",
        dropRule: {
          differentProfile: 0,
          sameProfile: 1,
        },
      },
    ],
  },
  // ** Added profiles for ALL supported Android apps
];

export const builtInProfiles: readonly Profile[] = templateGroups.flatMap((group) => {
  const definitions = group.profiles[0].platform === "android"
    ? [{ ...group.profiles[0], extractors: group.profiles.flatMap((definition) => definition.extractors) }]
    : group.profiles;
  return definitions.map((definition) => ({
    id: definition.platform === "android" ? group.rule : definition.id,
    displayName: group.rule,
    platform: definition.platform,
    matchingRule: definition.platform === "android"
      ? exactPackageRule(group.rule)
      : `^https?://${group.rule.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?::[0-9]+)?(?:/|$)`,
    dropRule: definition.dropRule,
    contextExtractors: definition.extractors.map((extractor) => ({ extractor })),
  }));
});

export function resolveProfiles(profiles: Profile[], platform: Profile["platform"]): Profile[] {
  const resolved = new Map(
    builtInProfiles
      .filter((profile) => profile.platform === platform)
      .map((profile) => [profile.id, profile]),
  );
  for (const profile of profiles) {
    if (profile.platform === platform) resolved.set(profile.id, profile);
  }
  return Array.from(resolved.values(), (profile) => profileSchema.parse(profile));
}

export function resolveAndroidProfile(profiles: Profile[], packageName: string, displayName: string): Profile {
  const profile = profiles.find((entry) => entry.platform === "android" && entry.id === packageName)
    ?? builtInProfiles.find((entry) => entry.platform === "android" && entry.id === packageName);
  return profile
    ? { ...profileSchema.parse(profile), displayName }
    : generateGenericProfile(packageName, displayName);
}

// ** Dynamically generates a generic profile for any selected app without predefined extractors.
// ** A single extractor builds a nested screen-context tree from all visible text; snapshotFrequency
// ** is "active" when an editable node is focused, otherwise "frequent".
export function generateGenericProfile(
  packageName: string,
  displayName: string,
): Profile {
  const extractor = `(
    $extract := function($node) {(
      $node.isEditable = true and $node.isFocused = true ? {"text": "", "children": []} : {"text": $exists($node.text) and $node.text != null ? $node.text : "", "children": $append([], $map($node.children[($count(children) > 0 or text != null) and $not(isEditable = true and isFocused = true)], $extract))}
    )};
    $tree := $extract($);
    $hasText := $tree.text != "" or $count($tree.**[$exists(text) and text != ""]) > 0;
    $input := $.**[isEditable = true and isFocused = true][0];
    $result := $hasText ? {
      "type": "screen",
      "label": "screen",
      "snapshotFrequency": $exists($input) ? "active" : "frequent",
      "text": $tree.text,
      "children": $append([], $tree.children)
    } : null;
    $result
  )`;
  return {
    id: packageName,
    displayName,
    matchingRule: exactPackageRule(packageName),
    contextExtractors: [{ extractor }],
    platform: "android",
    dropRule: {
      differentProfile: 0,
      sameProfile: 2,
    },
  };
}

// ** Updated JSONata extractors with input position checks and not-found handling
// ** Added profiles for WhatsApp Business and Telegram Web
// ** Fixed telegram.messenger.web platform from web to android
