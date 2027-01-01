import { useState } from "react";
import { Uniwind } from "uniwind";
import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DemoConversation } from "coreply-shared-components/src/components/groups/demo-conversation";
import { messages as en } from "coreply-shared-components/locales/en";
import { messages as de } from "coreply-shared-components/locales/de";
import { messages as es } from "coreply-shared-components/locales/es";
import { messages as fr } from "coreply-shared-components/locales/fr";
import { messages as sv } from "coreply-shared-components/locales/sv";
import { messages as zhHK } from "coreply-shared-components/locales/zh-HK";
import { messages as zhTW } from "coreply-shared-components/locales/zh-TW";
import type { Locale } from "../i18n/locales";

Uniwind.setTheme("light");

const catalogs = { en, de, es, fr, sv, "zh-HK": zhHK, "zh-TW": zhTW };
const copy = {
  en: ["Try Coreply", "Pick a conversation and start typing. Tap a suggestion to add a word, or hold it to add the whole thing."],
  de: ["Coreply ausprobieren", "Wähle eine Unterhaltung und fang an zu tippen. Tippe auf einen Vorschlag für ein Wort oder halte ihn gedrückt für den ganzen Text."],
  es: ["Prueba Coreply", "Elige una conversación y empieza a escribir. Toca una sugerencia para añadir una palabra o mantenla pulsada para añadirla entera."],
  fr: ["Essayez Coreply", "Choisissez une conversation et commencez à écrire. Touchez une suggestion pour ajouter un mot, ou maintenez-la pour l'ajouter en entier."],
  sv: ["Prova Coreply", "Välj en konversation och börja skriva. Tryck på ett förslag för att lägga till ett ord, eller håll ned för att lägga till hela."],
  "zh-HK": ["試試 Coreply", "選一個對話，然後開始輸入。點一下建議可加入一個詞，長按則可加入整句。"],
  "zh-TW": ["試試 Coreply", "選一個對話，然後開始輸入。點一下建議可以加入一個詞，長按則能加入整句。"],
};

export default function ConversationDemo({ locale, url }: { locale: Locale; url: string }) {
  const [queryClient] = useState(() => new QueryClient());
  const [i18n] = useState(() => setupI18n({ locale, messages: { [locale]: catalogs[locale] } }));
  return <div className="mx-auto max-w-4xl">
    <h2 className="text-center text-4xl font-bold tracking-[-0.04em] sm:text-5xl">{copy[locale][0]}</h2>
    <p className="mx-auto mt-4 max-w-2xl text-center text-lg text-[color:var(--cp-muted-strong)]">{copy[locale][1]}</p>
    <div className="mt-8"><I18nProvider i18n={i18n}><QueryClientProvider client={queryClient}><DemoConversation chooseThemes url={url} /></QueryClientProvider></I18nProvider></div>
  </div>;
}
