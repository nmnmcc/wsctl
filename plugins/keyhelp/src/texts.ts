/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = <Module extends { readonly about: string }>(module: Module) => ({
  about: module.about,
  panels: { keyhelp: module },
});

export const texts = Plugin.texts({
  en: words({
    label: "KeyHelp",
    about: "Web hosting accounts",
    access: { key: { label: "API key" } },
    settings: { plan: { label: "Hosting plan" } },
  }),
  "zh-Hans": words({
    label: "KeyHelp",
    about: "虚拟主机账户",
    access: { key: { label: "API 密钥" } },
    settings: { plan: { label: "主机套餐" } },
  }),
  "zh-Hant": words({
    label: "KeyHelp",
    about: "虛擬主機帳戶",
    access: { key: { label: "API 金鑰" } },
    settings: { plan: { label: "主機方案" } },
  }),
  ja: words({
    label: "KeyHelp",
    about: "レンタルサーバーのアカウント",
    access: { key: { label: "API キー" } },
    settings: { plan: { label: "ホスティングプラン" } },
  }),
  de: words({
    label: "KeyHelp",
    about: "Webhosting-Konten",
    access: { key: { label: "API-Schlüssel" } },
    settings: { plan: { label: "Hosting-Plan" } },
  }),
  fr: words({
    label: "KeyHelp",
    about: "Comptes d’hébergement web",
    access: { key: { label: "Clé d’API" } },
    settings: { plan: { label: "Offre d’hébergement" } },
  }),
  "pt-BR": words({
    label: "KeyHelp",
    about: "Contas de hospedagem de sites",
    access: { key: { label: "Chave de API" } },
    settings: { plan: { label: "Plano de hospedagem" } },
  }),
});
