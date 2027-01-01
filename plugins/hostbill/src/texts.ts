/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Said {
  readonly about: string;
  readonly address: string;
  readonly identifier: string;
  readonly secret: string;
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({ about, address, identifier, secret }: Said) => ({
  about,
  importers: {
    hostbill: {
      label: "HostBill",
      about,
      settings: {
        address: { label: address, hint: "https://billing.example.com" },
        identifier: { label: identifier },
        secret: { label: secret },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Customers and all that belongs to them, read through its API; everything but payments takes a request each",
    address: "Address",
    identifier: "API ID",
    secret: "API key",
  }),
  de: words({
    about: "Kundenkonten mit allem, was dazugehört, über die API gelesen; alles außer Zahlungen ist je eine Anfrage",
    address: "Adresse",
    identifier: "API-ID",
    secret: "API-Schlüssel",
  }),
  fr: words({
    about:
      "Les clients et tout ce qui les concerne, lus par son API\u202f; une requête pour chaque élément, sauf les paiements",
    address: "Adresse",
    identifier: "ID d’API",
    secret: "Clé d’API",
  }),
  "pt-BR": words({
    about: "Os clientes e tudo o que pertence a eles, lidos pela API; cada item, menos os pagamentos, é uma requisição",
    address: "Endereço",
    identifier: "ID da API",
    secret: "Chave de API",
  }),
  ja: words({
    about: "顧客とそのすべての情報を API で読み取り。支払い以外は 1 件ごとに 1 回のリクエスト",
    address: "アドレス",
    identifier: "API ID",
    secret: "API キー",
  }),
  "zh-Hans": words({
    about: "通过 API 读取客户及其全部资料；除付款外，每一项各需一次请求",
    address: "地址",
    identifier: "API ID",
    secret: "API 密钥",
  }),
  "zh-Hant": words({
    about: "透過 API 讀取客戶及其全部資料；除付款外，每一項各需一次請求",
    address: "位址",
    identifier: "API ID",
    secret: "API 金鑰",
  }),
});
