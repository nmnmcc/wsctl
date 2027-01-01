/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({ about, key, list }: Readonly<Record<"about" | "key" | "list", string>>) => ({
  about,
  mailingLists: {
    brevo: {
      label: "Brevo",
      about,
      settings: {
        key: { label: key, hint: "xkeysib-…" },
        list: { label: list, hint: "2" },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Keeps customers who want news on a list of Brevo",
    key: "API key",
    list: "List ID",
  }),
  "zh-Hans": words({
    about: "将愿意接收新闻的客户同步到 Brevo 的列表",
    key: "API 密钥",
    list: "列表 ID",
  }),
  "zh-Hant": words({
    about: "將願意接收最新消息的客戶同步到 Brevo 的名單",
    key: "API 金鑰",
    list: "名單 ID",
  }),
  ja: words({
    about: "お知らせを希望する顧客を Brevo のリストに登録",
    key: "API キー",
    list: "リスト ID",
  }),
  de: words({
    about: "Führt alle, die Neuigkeiten wünschen, auf einer Liste von Brevo",
    key: "API-Schlüssel",
    list: "ID der Liste",
  }),
  fr: words({
    about: "Inscrit les clients qui souhaitent des actualités dans une liste de Brevo",
    key: "Clé d’API",
    list: "Identifiant de la liste",
  }),
  "pt-BR": words({
    about: "Mantém os clientes que querem novidades em uma lista do Brevo",
    key: "Chave de API",
    list: "ID da lista",
  }),
});
