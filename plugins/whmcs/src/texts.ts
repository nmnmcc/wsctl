/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Said {
  readonly about: string;
  readonly address: string;
  readonly identifier: string;
  readonly secret: string;
  readonly accessKey: readonly [label: string, hint: string];
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({ about, accessKey: [label, hint], address, identifier, secret }: Said) => ({
  about,
  importers: {
    whmcs: {
      label: "WHMCS",
      about,
      settings: {
        address: { label: address, hint: "https://billing.example.com" },
        identifier: { label: identifier },
        secret: { label: secret },
        accessKey: { label, hint },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about:
      "Customers and all that belongs to them, read through its API; each account, invoice and ticket takes a request",
    address: "Address",
    identifier: "API identifier",
    secret: "API secret",
    accessKey: ["API access key", "Only if it limits the IP addresses that may use the API"],
  }),
  de: words({
    about:
      "Kundenkonten mit allem, was dazugehört, über die API gelesen; jedes Konto, jede Rechnung und jedes Ticket ist eine Anfrage",
    address: "Adresse",
    identifier: "API-Kennung",
    secret: "API-Geheimnis",
    accessKey: ["API-Zugriffsschlüssel", "Nur wenn die IP-Adressen beschränkt sind, die die API nutzen dürfen"],
  }),
  fr: words({
    about: "Les clients et tout ce qui les concerne, lus par son API\u202f; une requête par compte, facture et ticket",
    address: "Adresse",
    identifier: "Identifiant d’API",
    secret: "Secret d’API",
    accessKey: ["Clé d’accès à l’API", "Seulement si les adresses IP autorisées à utiliser l’API sont limitées"],
  }),
  "pt-BR": words({
    about: "Os clientes e tudo o que pertence a eles, lidos pela API; cada conta, fatura e ticket é uma requisição",
    address: "Endereço",
    identifier: "Identificador da API",
    secret: "Segredo da API",
    accessKey: ["Chave de acesso da API", "Só se os endereços IP que podem usar a API forem limitados"],
  }),
  ja: words({
    about: "顧客とそのすべての情報を API で読み取り。アカウント、請求書、チケットごとに 1 回のリクエスト",
    address: "アドレス",
    identifier: "API 識別子",
    secret: "API シークレット",
    accessKey: ["API アクセスキー", "API を使える IP アドレスが制限されている場合のみ"],
  }),
  "zh-Hans": words({
    about: "通过 API 读取客户及其全部资料；每个账户、每张账单和每张工单各需一次请求",
    address: "地址",
    identifier: "API 标识符",
    secret: "API 密钥",
    accessKey: ["API 访问密钥", "仅在限制了可使用 API 的 IP 地址时需要"],
  }),
  "zh-Hant": words({
    about: "透過 API 讀取客戶及其全部資料；每個帳戶、每張帳單和每張工單各需一次請求",
    address: "位址",
    identifier: "API 識別碼",
    secret: "API 密鑰",
    accessKey: ["API 存取金鑰", "僅在限制了可使用 API 的 IP 位址時需要"],
  }),
});
