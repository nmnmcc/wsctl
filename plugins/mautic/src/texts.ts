/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({
  about,
  address,
  user,
  password,
  segment,
}: Readonly<Record<"about" | "address" | "user" | "password" | "segment", string>>) => ({
  about,
  mailingLists: {
    mautic: {
      label: "Mautic",
      about,
      settings: {
        address: { label: address, hint: "https://mautic.example.com" },
        user: { label: user, hint: "wsctl" },
        password: { label: password },
        segment: { label: segment, hint: "4" },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Keeps customers who want news in a segment of Mautic",
    address: "Address",
    user: "Username",
    password: "Password",
    segment: "Segment ID",
  }),
  "zh-Hans": words({
    about: "将愿意接收新闻的客户同步到 Mautic 的细分群体",
    address: "地址",
    user: "用户名",
    password: "密码",
    segment: "细分群体 ID",
  }),
  "zh-Hant": words({
    about: "將願意接收最新消息的客戶同步到 Mautic 的區隔",
    address: "網址",
    user: "使用者名稱",
    password: "密碼",
    segment: "區隔 ID",
  }),
  ja: words({
    about: "お知らせを希望する顧客を Mautic のセグメントに登録",
    address: "アドレス",
    user: "ユーザー名",
    password: "パスワード",
    segment: "セグメント ID",
  }),
  de: words({
    about: "Führt alle, die Neuigkeiten wünschen, in einem Segment von Mautic",
    address: "Adresse",
    user: "Benutzername",
    password: "Passwort",
    segment: "ID des Segments",
  }),
  fr: words({
    about: "Inscrit les clients qui souhaitent des actualités dans un segment de Mautic",
    address: "Adresse",
    user: "Nom d’utilisateur",
    password: "Mot de passe",
    segment: "Identifiant du segment",
  }),
  "pt-BR": words({
    about: "Mantém os clientes que querem novidades em um segmento do Mautic",
    address: "Endereço",
    user: "Nome de usuário",
    password: "Senha",
    segment: "ID do segmento",
  }),
});
