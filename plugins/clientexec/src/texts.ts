/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Said {
  readonly about: string;
  readonly address: string;
  readonly key: readonly [label: string, hint: string];
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({ about, address, key: [label, hint] }: Said) => ({
  about,
  importers: {
    clientexec: {
      label: "Clientexec",
      about,
      settings: { address: { label: address, hint: "https://billing.example.com" }, key: { label, hint } },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about:
      "Customers and all that belongs to them but their credit, and what is on sale, read through version 3 of its API; each customer takes several requests, and each service, product and ticket one",
    address: "Address",
    key: ["API key", "That of an administrator who uses it in English"],
  }),
  de: words({
    about:
      "Kundenkonten mit allem, was dazugehört, außer dem Guthaben, und das Angebot, über Version 3 der API gelesen; je Konto mehrere Aufrufe, je Dienst, Produkt und Anfrage einer",
    address: "Adresse",
    key: ["API-Schlüssel", "Der einer Person mit Administratorrechten, deren Sprache dort Englisch ist"],
  }),
  fr: words({
    about:
      "Les clients, tout ce qui les concerne sauf leur crédit, et l’offre, lus par la version 3 de son API\u202f; plusieurs requêtes par client, une par service, produit et ticket",
    address: "Adresse",
    key: ["Clé d’API", "Celle d’un compte d’administration réglé en anglais"],
  }),
  "pt-BR": words({
    about:
      "Os clientes, tudo o que pertence a eles menos o crédito, e a oferta, lidos pela versão 3 da API; cada cliente exige várias requisições, e cada serviço, produto e ticket, uma",
    address: "Endereço",
    key: ["Chave de API", "A de uma conta de administração em inglês"],
  }),
  ja: words({
    about:
      "顧客とその情報（前払い残高を除く）、販売中の商品をバージョン 3 の API で読み取り。顧客ごとに数回、サービス、商品、お問い合わせごとに 1 回のリクエスト",
    address: "アドレス",
    key: ["API キー", "表示言語が英語の管理者のもの"],
  }),
  "zh-Hans": words({
    about:
      "通过第 3 版 API 读取客户及其资料（余额除外）和在售产品；每位客户需多次请求，每项服务、每个产品和每张工单各需一次",
    address: "地址",
    key: ["API 密钥", "界面语言为英语的管理员的密钥"],
  }),
  "zh-Hant": words({
    about:
      "透過第 3 版 API 讀取客戶及其資料（餘額除外）和販售中的產品；每位客戶需多次請求，每項服務、每個產品和每張工單各需一次",
    address: "位址",
    key: ["API 金鑰", "介面語言為英文的管理員的金鑰"],
  }),
});
