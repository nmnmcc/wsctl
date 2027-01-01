/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Words {
  readonly about: string;
  readonly account: string;
  readonly dates: string;
  readonly dayFirst: string;
  readonly monthFirst: string;
  readonly rates: string;
  readonly ratesHint: string;
  readonly untaxed: string;
  readonly reverseCharge: string;
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({ about, account, dates, dayFirst, monthFirst, rates, ratesHint, reverseCharge, untaxed }: Words) => ({
  about,
  exporters: {
    xero: {
      label: "Xero",
      about,
      settings: {
        account: { label: account },
        dates: { label: dates, choices: { dayFirst, monthFirst } },
        rates: { label: rates, hint: ratesHint },
        untaxed: { label: untaxed },
        reverseCharge: { label: reverseCharge },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Invoice files to import into Xero",
    account: "Code of the revenue account",
    dates: "Order of the date",
    dayFirst: "Day first",
    monthFirst: "Month first (United States)",
    rates: "Tax rates",
    ratesHint: "Rate and its name in Xero, one per line: 20 20% (VAT on Income), abroad FR 20 France 20%",
    untaxed: "Tax rate for sales without tax",
    reverseCharge: "Tax rate where the buyer owes the tax",
  }),
  "zh-Hans": words({
    about: "供 Xero 导入的账单文件",
    account: "收入科目代码",
    dates: "日期顺序",
    dayFirst: "日在前",
    monthFirst: "月在前（美国）",
    rates: "税率",
    ratesHint: "每行一个税率及其在 Xero 中的名称：20 20% (VAT on Income)，国外为 FR 20 France 20%",
    untaxed: "不含税销售的税率名称",
    reverseCharge: "由买方缴税时的税率名称",
  }),
  "zh-Hant": words({
    about: "供 Xero 匯入的帳單檔案",
    account: "收入科目代碼",
    dates: "日期順序",
    dayFirst: "日在前",
    monthFirst: "月在前（美國）",
    rates: "稅率",
    ratesHint: "每行一個稅率及其在 Xero 中的名稱：20 20% (VAT on Income)，國外為 FR 20 France 20%",
    untaxed: "免稅銷售的稅率名稱",
    reverseCharge: "由買方繳稅時的稅率名稱",
  }),
  ja: words({
    about: "Xero に取り込む請求書ファイル",
    account: "売上勘定のコード",
    dates: "日付の順序",
    dayFirst: "日が先",
    monthFirst: "月が先（米国）",
    rates: "税率",
    ratesHint: "1 行に税率と Xero での名前を 1 つずつ: 20 20% (VAT on Income)、国外は FR 20 France 20%",
    untaxed: "税のない売上の税率名",
    reverseCharge: "購入者が納税する場合の税率名",
  }),
  de: words({
    about: "Rechnungsdateien für den Import in Xero",
    account: "Code des Erlöskontos",
    dates: "Reihenfolge des Datums",
    dayFirst: "Tag zuerst",
    monthFirst: "Monat zuerst (USA)",
    rates: "Steuersätze",
    ratesHint: "Je Zeile ein Satz und sein Name in Xero: 20 20% (VAT on Income), im Ausland FR 20 France 20%",
    untaxed: "Steuersatz für Verkäufe ohne Steuer",
    reverseCharge: "Steuersatz, wenn die Käuferseite die Steuer schuldet",
  }),
  fr: words({
    about: "Fichiers de factures à importer dans Xero",
    account: "Code du compte de produits",
    dates: "Ordre de la date",
    dayFirst: "Jour en premier",
    monthFirst: "Mois en premier (États-Unis)",
    rates: "Taux de taxe",
    ratesHint: "Un taux et son nom dans Xero par ligne : 20 20% (VAT on Income), à l’étranger FR 20 France 20%",
    untaxed: "Taux pour les ventes sans taxe",
    reverseCharge: "Taux lorsque l’acheteur est redevable de la taxe",
  }),
  "pt-BR": words({
    about: "Arquivos de faturas para importar no Xero",
    account: "Código da conta de receita",
    dates: "Ordem da data",
    dayFirst: "Dia primeiro",
    monthFirst: "Mês primeiro (Estados Unidos)",
    rates: "Alíquotas",
    ratesHint: "Uma alíquota e o nome dela no Xero por linha: 20 20% (VAT on Income), no exterior FR 20 France 20%",
    untaxed: "Alíquota para vendas sem imposto",
    reverseCharge: "Alíquota quando o comprador deve o imposto",
  }),
});
