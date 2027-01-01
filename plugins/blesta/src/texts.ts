/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Said {
  readonly about: string;
  readonly address: string;
  readonly identifier: string;
  readonly secret: string;
  readonly company: readonly [label: string, hint: string];
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({ about, address, company: [label, hint], identifier, secret }: Said) => ({
  about,
  importers: {
    blesta: {
      label: "Blesta",
      about,
      settings: {
        address: { label: address, hint: "https://billing.example.com" },
        identifier: { label: identifier },
        secret: { label: secret },
        company: { label, hint },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about:
      "Customers and all that belongs to them, and what is on sale, read through its API; each customer takes several requests, and each service, invoice and ticket one or two",
    address: "Address",
    identifier: "API user",
    secret: "API key",
    company: ["Company", "Its name, if the installation has several"],
  }),
  de: words({
    about:
      "Kundenkonten mit allem, was dazugehört, und das Angebot, über die API gelesen; je Konto mehrere Aufrufe, je Dienst, Rechnung und Anfrage ein oder zwei",
    address: "Adresse",
    identifier: "API-Benutzer",
    secret: "API-Schlüssel",
    company: ["Firma", "Ihr Name, falls die Installation mehrere hat"],
  }),
  fr: words({
    about:
      "Les clients, tout ce qui les concerne et l’offre, lus par son API\u202f; plusieurs requêtes par client, une ou deux par service, facture et ticket",
    address: "Adresse",
    identifier: "Utilisateur d’API",
    secret: "Clé d’API",
    company: ["Société", "Son nom, si l’installation en a plusieurs"],
  }),
  "pt-BR": words({
    about:
      "Os clientes, tudo o que pertence a eles e a oferta, lidos pela API; cada cliente exige várias requisições, e cada serviço, fatura e ticket, uma ou duas",
    address: "Endereço",
    identifier: "Usuário da API",
    secret: "Chave de API",
    company: ["Empresa", "O nome dela, se a instalação tiver várias"],
  }),
  ja: words({
    about:
      "顧客とそのすべての情報、販売中の商品を API で読み取り。顧客ごとに数回、サービス、請求書、お問い合わせごとに 1～2 回のリクエスト",
    address: "アドレス",
    identifier: "API ユーザー",
    secret: "API キー",
    company: ["会社", "複数ある場合のみ、その名前"],
  }),
  "zh-Hans": words({
    about: "通过 API 读取客户及其全部资料和在售产品；每位客户需多次请求，每项服务、每张账单和每张工单各需一两次",
    address: "地址",
    identifier: "API 用户",
    secret: "API 密钥",
    company: ["公司", "安装中有多家公司时，填写其名称"],
  }),
  "zh-Hant": words({
    about: "透過 API 讀取客戶及其全部資料和販售中的產品；每位客戶需多次請求，每項服務、每張帳單和每張工單各需一兩次",
    address: "位址",
    identifier: "API 使用者",
    secret: "API 金鑰",
    company: ["公司", "安裝中有多家公司時，填寫其名稱"],
  }),
});
