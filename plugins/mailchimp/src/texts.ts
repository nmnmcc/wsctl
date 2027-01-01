/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({ about, key, audience }: Readonly<Record<"about" | "key" | "audience", string>>) => ({
  about,
  mailingLists: {
    mailchimp: {
      label: "Mailchimp",
      about,
      settings: {
        key: { label: key, hint: "…-us6" },
        audience: { label: audience, hint: "a1b2c3d4e5" },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Keeps customers who want news in an audience of Mailchimp",
    key: "API key",
    audience: "Audience ID",
  }),
  "zh-Hans": words({
    about: "将愿意接收新闻的客户同步到 Mailchimp 的受众",
    key: "API 密钥",
    audience: "受众 ID",
  }),
  "zh-Hant": words({
    about: "將願意接收最新消息的客戶同步到 Mailchimp 的受眾",
    key: "API 金鑰",
    audience: "受眾 ID",
  }),
  ja: words({
    about: "お知らせを希望する顧客を Mailchimp のオーディエンスに登録",
    key: "API キー",
    audience: "オーディエンス ID",
  }),
  de: words({
    about: "Führt alle, die Neuigkeiten wünschen, in einer Zielgruppe von Mailchimp",
    key: "API-Schlüssel",
    audience: "ID der Zielgruppe",
  }),
  fr: words({
    about: "Inscrit les clients qui souhaitent des actualités dans une audience de Mailchimp",
    key: "Clé d’API",
    audience: "Identifiant de l’audience",
  }),
  "pt-BR": words({
    about: "Mantém os clientes que querem novidades em um público do Mailchimp",
    key: "Chave de API",
    audience: "ID do público",
  }),
});
