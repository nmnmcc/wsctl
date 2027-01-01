/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({
  about,
  address,
  user,
  token,
  list,
}: Readonly<Record<"about" | "address" | "user" | "token" | "list", string>>) => ({
  about,
  mailingLists: {
    listmonk: {
      label: "listmonk",
      about,
      settings: {
        address: { label: address, hint: "https://news.example.com" },
        user: { label: user, hint: "wsctl" },
        token: { label: token },
        list: { label: list, hint: "3" },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Keeps customers who want news on a list of listmonk",
    address: "Address",
    user: "API user",
    token: "Token",
    list: "List ID",
  }),
  "zh-Hans": words({
    about: "将愿意接收新闻的客户同步到 listmonk 的列表",
    address: "地址",
    user: "API 用户",
    token: "令牌",
    list: "列表 ID",
  }),
  "zh-Hant": words({
    about: "將願意接收最新消息的客戶同步到 listmonk 的名單",
    address: "網址",
    user: "API 使用者",
    token: "權杖",
    list: "名單 ID",
  }),
  ja: words({
    about: "お知らせを希望する顧客を listmonk のリストに登録",
    address: "アドレス",
    user: "API ユーザー",
    token: "トークン",
    list: "リスト ID",
  }),
  de: words({
    about: "Führt alle, die Neuigkeiten wünschen, auf einer Liste von listmonk",
    address: "Adresse",
    user: "API-Benutzer",
    token: "Token",
    list: "ID der Liste",
  }),
  fr: words({
    about: "Inscrit les clients qui souhaitent des actualités dans une liste de listmonk",
    address: "Adresse",
    user: "Utilisateur d’API",
    token: "Jeton",
    list: "Identifiant de la liste",
  }),
  "pt-BR": words({
    about: "Mantém os clientes que querem novidades em uma lista do listmonk",
    address: "Endereço",
    user: "Usuário de API",
    token: "Token",
    list: "ID da lista",
  }),
});
