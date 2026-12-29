/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = (about: string, appId: string) => ({
  about,
  rateSources: {
    "open-exchange-rates": {
      label: "Open Exchange Rates",
      about,
      settings: { appId: { label: appId, hint: "openexchangerates.org/account/app-ids" } },
    },
  },
});

export const texts = Plugin.texts({
  en: words("Exchange rates of about 170 currencies", "App ID"),
  "zh-Hans": words("约 170 种货币的汇率", "应用 ID"),
  "zh-Hant": words("約 170 種貨幣的匯率", "應用程式 ID"),
  ja: words("約 170 通貨の為替レート", "アプリ ID"),
  de: words("Wechselkurse von rund 170 Währungen", "App-ID"),
  fr: words("Taux de change d’environ 170 devises", "Identifiant d’application"),
  "pt-BR": words("Taxas de câmbio de cerca de 170 moedas", "ID do aplicativo"),
});
