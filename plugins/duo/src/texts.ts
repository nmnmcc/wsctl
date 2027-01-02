/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Said {
  readonly about: string;
  readonly clientId: string;
  readonly secret: string;
  readonly host: string;
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({ about, clientId, host, secret }: Said) => ({
  about,
  secondSteps: {
    duo: {
      label: "Duo",
      about,
      settings: { clientId: { label: clientId }, secret: { label: secret }, host: { label: host } },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Asks on the phone, and on pages of its own",
    clientId: "Client ID",
    secret: "Client secret",
    host: "API hostname",
  }),
  "zh-Hans": words({
    about: "在手机上和自己的页面上确认",
    clientId: "客户端 ID",
    secret: "客户端密钥",
    host: "API 主机名",
  }),
  "zh-Hant": words({
    about: "在手機上和自己的頁面上確認",
    clientId: "用戶端 ID",
    secret: "用戶端密鑰",
    host: "API 主機名稱",
  }),
  ja: words({
    about: "スマートフォンと Duo のページで確認",
    clientId: "クライアント ID",
    secret: "クライアントシークレット",
    host: "API ホスト名",
  }),
  de: words({
    about: "Fragt auf dem Telefon und auf eigenen Seiten nach",
    clientId: "Client-ID",
    secret: "Client-Geheimnis",
    host: "API-Hostname",
  }),
  fr: words({
    about: "Demande sur le téléphone et sur ses propres pages",
    clientId: "Identifiant client",
    secret: "Secret client",
    host: "Nom d’hôte de l’API",
  }),
  "pt-BR": words({
    about: "Pergunta no telefone e em páginas próprias",
    clientId: "ID do cliente",
    secret: "Segredo do cliente",
    host: "Nome de host da API",
  }),
});
