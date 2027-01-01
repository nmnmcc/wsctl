/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Words {
  readonly about: string;
  readonly token: string;
  readonly administration: string;
  readonly category: string;
  /** That a setting can be empty, and what holds then. */
  readonly usual: string;
  readonly untaxed: string;
  readonly reverseCharge: string;
  readonly outside: string;
  readonly payments: string;
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({ about, category, payments, usual, ...settings }: Words) => ({
  about,
  bookkeepers: {
    moneybird: {
      label: "Moneybird",
      about,
      settings: {
        token: { label: settings.token, hint: "moneybird.com/user/applications/new" },
        administration: { label: settings.administration, hint: "moneybird.com/…" },
        category: { label: category, hint: usual },
        untaxed: { label: settings.untaxed },
        reverseCharge: { label: settings.reverseCharge },
        outside: { label: settings.outside },
        payments: { label: payments },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Accounting in the Netherlands",
    token: "API token",
    administration: "Number of the administration",
    category: "Revenue category",
    usual: "Empty for the default one",
    untaxed: "VAT rate for untaxed sales",
    reverseCharge: "VAT rate for reverse charge in the EU",
    outside: "VAT rate for sales outside the EU",
    payments: "Enter payments",
  }),
  "zh-Hans": words({
    about: "荷兰的会计软件",
    token: "API 令牌",
    administration: "账套编号",
    category: "收入类别",
    usual: "留空则使用默认类别",
    untaxed: "免税销售的增值税税率",
    reverseCharge: "欧盟反向征收的增值税税率",
    outside: "欧盟以外销售的增值税税率",
    payments: "录入付款",
  }),
  "zh-Hant": words({
    about: "荷蘭的會計軟體",
    token: "API 權杖",
    administration: "帳套編號",
    category: "收入類別",
    usual: "留空則使用預設類別",
    untaxed: "免稅銷售的加值稅稅率",
    reverseCharge: "歐盟反向課徵的加值稅稅率",
    outside: "歐盟以外銷售的加值稅稅率",
    payments: "記入付款",
  }),
  ja: words({
    about: "オランダの会計ソフト",
    token: "API トークン",
    administration: "管理単位の番号",
    category: "売上のカテゴリー",
    usual: "空欄なら既定のカテゴリー",
    untaxed: "非課税売上の税率",
    reverseCharge: "EU 域内のリバースチャージの税率",
    outside: "EU 域外への売上の税率",
    payments: "支払いを記入",
  }),
  de: words({
    about: "Buchhaltung in den Niederlanden",
    token: "API-Token",
    administration: "Nummer der Administration",
    category: "Erlöskategorie",
    usual: "Leer für die Standardkategorie",
    untaxed: "Steuersatz für Umsätze ohne Steuer",
    reverseCharge: "Steuersatz für Reverse Charge in der EU",
    outside: "Steuersatz für Umsätze außerhalb der EU",
    payments: "Zahlungen eintragen",
  }),
  fr: words({
    about: "Comptabilité aux Pays-Bas",
    token: "Jeton d’API",
    administration: "Numéro de l’administration",
    category: "Catégorie de produits",
    usual: "Vide pour la catégorie par défaut",
    untaxed: "Taux de TVA des ventes sans taxe",
    reverseCharge: "Taux de TVA de l’autoliquidation dans l’UE",
    outside: "Taux de TVA des ventes hors de l’UE",
    payments: "Saisir les paiements",
  }),
  "pt-BR": words({
    about: "Contabilidade nos Países Baixos",
    token: "Token de API",
    administration: "Número da administração",
    category: "Categoria de receita",
    usual: "Vazio para a categoria padrão",
    untaxed: "Alíquota de IVA para vendas sem imposto",
    reverseCharge: "Alíquota de IVA para autoliquidação na UE",
    outside: "Alíquota de IVA para vendas fora da UE",
    payments: "Registrar pagamentos",
  }),
});
