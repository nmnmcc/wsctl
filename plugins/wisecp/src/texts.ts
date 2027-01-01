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
    wisecp: {
      label: "WISECP",
      about,
      settings: { address: { label: address, hint: "https://billing.example.com" }, key: { label, hint } },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about:
      "Customers and all that belongs to them, and what is on sale without the prices of products, read through its API; each customer takes six requests, each service and ticket three, and a key usually may ask 120 times a minute",
    address: "Address",
    key: ["API key", "That of an administrator, which begins with wak_"],
  }),
  de: words({
    about:
      "Kundenkonten mit allem, was dazugehört, und das Angebot ohne die Preise der Produkte, über die API gelesen; je Konto sechs Aufrufe, je Dienst und Anfrage drei; meist sind 120 Aufrufe je Minute erlaubt",
    address: "Adresse",
    key: ["API-Schlüssel", "Der einer Person mit Administratorrechten; er beginnt mit wak_"],
  }),
  fr: words({
    about:
      "Les clients, tout ce qui les concerne et l’offre sans les prix des produits, lus par son API\u202f; six requêtes par client, trois par service et par ticket, en général 120 par minute au plus",
    address: "Adresse",
    key: ["Clé d’API", "Celle d’un compte d’administration, qui commence par wak_"],
  }),
  "pt-BR": words({
    about:
      "Os clientes, tudo o que pertence a eles e a oferta sem os preços dos produtos, lidos pela API; cada cliente exige seis requisições, e cada serviço e ticket, três, em geral até 120 por minuto",
    address: "Endereço",
    key: ["Chave de API", "A de uma conta de administração, que começa com wak_"],
  }),
  ja: words({
    about:
      "顧客とそのすべての情報、販売中の商品（価格を除く）を API で読み取り。顧客ごとに 6 回、サービスとお問い合わせごとに 3 回のリクエストで、通常は 1 分間に 120 回まで",
    address: "アドレス",
    key: ["API キー", "wak_ で始まる管理者のもの"],
  }),
  "zh-Hans": words({
    about:
      "通过 API 读取客户及其全部资料和在售产品（不含价格）；每位客户需六次请求，每项服务和每张工单各需三次，通常每分钟最多 120 次",
    address: "地址",
    key: ["API 密钥", "管理员的密钥，以 wak_ 开头"],
  }),
  "zh-Hant": words({
    about:
      "透過 API 讀取客戶及其全部資料和販售中的產品（不含價格）；每位客戶需六次請求，每項服務和每張工單各需三次，通常每分鐘最多 120 次",
    address: "位址",
    key: ["API 金鑰", "管理員的金鑰，以 wak_ 開頭"],
  }),
});
