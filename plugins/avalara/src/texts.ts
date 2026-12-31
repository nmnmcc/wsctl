/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({
  about,
  accountId,
  licenseKey,
  companyCode,
  taxCode,
  sandbox,
}: Readonly<Record<"about" | "accountId" | "licenseKey" | "companyCode" | "taxCode" | "sandbox", string>>) => ({
  about,
  taxServices: {
    avalara: {
      label: "Avalara AvaTax",
      about,
      settings: {
        accountId: { label: accountId },
        licenseKey: { label: licenseKey },
        companyCode: { label: companyCode, hint: "DEFAULT" },
        taxCode: { label: taxCode, hint: "SW050400" },
        sandbox: { label: sandbox, hint: "sandbox-rest.avatax.com" },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Sales taxes in the United States by exact address, and a report of every sale",
    accountId: "Account ID",
    licenseKey: "License key",
    companyCode: "Company code",
    taxCode: "Usual tax code",
    sandbox: "Test environment",
  }),
  "zh-Hans": words({
    about: "按具体地址计算美国销售税，并上报每笔销售",
    accountId: "账户 ID",
    licenseKey: "许可证密钥",
    companyCode: "公司代码",
    taxCode: "默认税码",
    sandbox: "测试环境",
  }),
  "zh-Hant": words({
    about: "按詳細地址計算美國銷售稅，並回報每筆銷售",
    accountId: "帳戶 ID",
    licenseKey: "授權金鑰",
    companyCode: "公司代碼",
    taxCode: "預設稅碼",
    sandbox: "測試環境",
  }),
  ja: words({
    about: "アメリカの売上税を住所ごとに計算し、すべての売上を報告",
    accountId: "アカウント ID",
    licenseKey: "ライセンスキー",
    companyCode: "会社コード",
    taxCode: "通常のタックスコード",
    sandbox: "テスト環境",
  }),
  de: words({
    about: "Umsatzsteuern in den USA nach genauer Adresse, mit Meldung jedes Verkaufs",
    accountId: "Konto-ID",
    licenseKey: "Lizenzschlüssel",
    companyCode: "Firmencode",
    taxCode: "Üblicher Steuercode",
    sandbox: "Testumgebung",
  }),
  fr: words({
    about: "Taxes de vente aux États-Unis selon l’adresse exacte, avec déclaration de chaque vente",
    accountId: "Identifiant du compte",
    licenseKey: "Clé de licence",
    companyCode: "Code de la société",
    taxCode: "Code de taxe habituel",
    sandbox: "Environnement de test",
  }),
  "pt-BR": words({
    about: "Impostos sobre vendas nos Estados Unidos por endereço exato, com registro de cada venda",
    accountId: "ID da conta",
    licenseKey: "Chave de licença",
    companyCode: "Código da empresa",
    taxCode: "Código de imposto usual",
    sandbox: "Ambiente de testes",
  }),
});
