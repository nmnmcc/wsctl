/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

const words = (label: string, about: string) => ({ about, authorities: { uid: { label, about, settings: {} } } });

export const texts = Plugin.texts({
  en: words("UID register", "VAT numbers of Switzerland (CHE)"),
  "zh-Hans": words("UID 登记册", "瑞士（CHE）的增值税号"),
  "zh-Hant": words("UID 登記冊", "瑞士（CHE）的增值稅號"),
  ja: words("UID 登録簿", "スイス（CHE）の VAT 番号"),
  de: words("UID-Register", "Mehrwertsteuernummern aus der Schweiz (CHE)"),
  fr: words("Registre IDE", "Numéros de TVA de Suisse (CHE)"),
  "pt-BR": words("Registro UID", "Números de IVA da Suíça (CHE)"),
});
