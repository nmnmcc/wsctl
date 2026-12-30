/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({ about, apiKey }: { readonly about: string; readonly apiKey: string }) => ({
  about,
  bookkeepers: {
    lexware: {
      label: "Lexware Office",
      about,
      settings: { apiKey: { label: apiKey, hint: "app.lexware.de/addons/public-api" } },
    },
  },
});

export const texts = Plugin.texts({
  en: words({ about: "Accounting in Germany, formerly lexoffice", apiKey: "API key" }),
  "zh-Hans": words({ about: "德国的会计软件，原名 lexoffice", apiKey: "API 密钥" }),
  "zh-Hant": words({ about: "德國的會計軟體，原名 lexoffice", apiKey: "API 金鑰" }),
  ja: words({ about: "ドイツの会計ソフト（旧 lexoffice）", apiKey: "API キー" }),
  de: words({ about: "Buchhaltung, früher lexoffice", apiKey: "API-Schlüssel" }),
  fr: words({ about: "Comptabilité en Allemagne, anciennement lexoffice", apiKey: "Clé d’API" }),
  "pt-BR": words({ about: "Contabilidade na Alemanha, antes lexoffice", apiKey: "Chave de API" }),
});
