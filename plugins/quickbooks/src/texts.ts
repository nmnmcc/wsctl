/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = (about: string) => ({
  about,
  exporters: { quickbooks: { label: "QuickBooks Online", about, settings: {} } },
});

export const texts = Plugin.texts({
  en: words("Invoice files to import into QuickBooks Online"),
  "zh-Hans": words("供 QuickBooks Online 导入的账单文件"),
  "zh-Hant": words("供 QuickBooks Online 匯入的帳單檔案"),
  ja: words("QuickBooks Online に取り込む請求書ファイル"),
  de: words("Rechnungsdateien für den Import in QuickBooks Online"),
  fr: words("Fichiers de factures à importer dans QuickBooks Online"),
  "pt-BR": words("Arquivos de faturas para importar no QuickBooks Online"),
});
