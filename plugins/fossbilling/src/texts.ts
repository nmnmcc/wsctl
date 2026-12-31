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
    fossbilling: {
      label: "FOSSBilling",
      about,
      settings: { address: { label: address, hint: "https://billing.example.com" }, key: { label, hint } },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about:
      "Customers and all that belongs to them, read through its API; each domain and ticket takes a request, of which it usually allows 1,000 an hour",
    address: "Address",
    key: ["API key", "That of an administrator"],
  }),
  de: words({
    about:
      "Kundenkonten mit allem, was dazugehört, über die API gelesen; jede Domain und jedes Ticket ist eine Anfrage, und meist sind 1.000 je Stunde erlaubt",
    address: "Adresse",
    key: ["API-Schlüssel", "Der einer Person mit Administratorrechten"],
  }),
  fr: words({
    about:
      "Les clients et tout ce qui les concerne, lus par son API\u202f; une requête par domaine et par ticket, en général 1\u202f000 par heure au plus",
    address: "Adresse",
    key: ["Clé d’API", "Celle d’un compte d’administration"],
  }),
  "pt-BR": words({
    about:
      "Os clientes e tudo o que pertence a eles, lidos pela API; cada domínio e ticket é uma requisição, em geral até 1.000 por hora",
    address: "Endereço",
    key: ["Chave de API", "A de uma conta de administração"],
  }),
  ja: words({
    about:
      "顧客とそのすべての情報を API で読み取り。ドメインとチケットごとに 1 回のリクエストで、通常は 1 時間に 1,000 回まで",
    address: "アドレス",
    key: ["API キー", "管理者のもの"],
  }),
  "zh-Hans": words({
    about: "通过 API 读取客户及其全部资料；每个域名和每张工单各需一次请求，通常每小时最多 1,000 次",
    address: "地址",
    key: ["API 密钥", "管理员的密钥"],
  }),
  "zh-Hant": words({
    about: "透過 API 讀取客戶及其全部資料；每個網域和每張工單各需一次請求，通常每小時最多 1,000 次",
    address: "位址",
    key: ["API 金鑰", "管理員的金鑰"],
  }),
});
