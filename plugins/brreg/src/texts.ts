/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

const words = (label: string, about: string) => ({ about, authorities: { brreg: { label, about, settings: {} } } });

const name = "Brønnøysundregistrene";

export const texts = Plugin.texts({
  en: words(name, "VAT numbers of Norway (NO)"),
  "zh-Hans": words(name, "挪威（NO）的增值税号"),
  "zh-Hant": words(name, "挪威（NO）的增值稅號"),
  ja: words(name, "ノルウェー（NO）の VAT 番号"),
  de: words(name, "Umsatzsteuernummern aus Norwegen (NO)"),
  fr: words(name, "Numéros de TVA de Norvège (NO)"),
  "pt-BR": words(name, "Números de IVA da Noruega (NO)"),
});
