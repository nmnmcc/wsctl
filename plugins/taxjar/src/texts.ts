/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({
  about,
  token,
  taxCode,
  sandbox,
}: Readonly<Record<"about" | "token" | "taxCode" | "sandbox", string>>) => ({
  about,
  taxServices: {
    taxjar: {
      label: "TaxJar",
      about,
      settings: {
        token: { label: token, hint: "app.taxjar.com" },
        taxCode: { label: taxCode, hint: "30070" },
        sandbox: { label: sandbox, hint: "api.sandbox.taxjar.com" },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Sales taxes in the United States by exact address, and a report of every sale",
    token: "API token",
    taxCode: "Usual tax code",
    sandbox: "Test environment",
  }),
  "zh-Hans": words({
    about: "按具体地址计算美国销售税，并上报每笔销售",
    token: "API 令牌",
    taxCode: "默认税码",
    sandbox: "测试环境",
  }),
  "zh-Hant": words({
    about: "按詳細地址計算美國銷售稅，並回報每筆銷售",
    token: "API 權杖",
    taxCode: "預設稅碼",
    sandbox: "測試環境",
  }),
  ja: words({
    about: "アメリカの売上税を住所ごとに計算し、すべての売上を報告",
    token: "API トークン",
    taxCode: "通常のタックスコード",
    sandbox: "テスト環境",
  }),
  de: words({
    about: "Umsatzsteuern in den USA nach genauer Adresse, mit Meldung jedes Verkaufs",
    token: "API-Token",
    taxCode: "Üblicher Steuercode",
    sandbox: "Testumgebung",
  }),
  fr: words({
    about: "Taxes de vente aux États-Unis selon l’adresse exacte, avec déclaration de chaque vente",
    token: "Jeton d’API",
    taxCode: "Code de taxe habituel",
    sandbox: "Environnement de test",
  }),
  "pt-BR": words({
    about: "Impostos sobre vendas nos Estados Unidos por endereço exato, com registro de cada venda",
    token: "Token de API",
    taxCode: "Código de imposto usual",
    sandbox: "Ambiente de testes",
  }),
});
