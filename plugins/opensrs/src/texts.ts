/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = <Module extends { readonly about: string }>(module: Module) => ({
  about: module.about,
  registrars: { opensrs: { label: "OpenSRS", ...module } },
});

export const texts = Plugin.texts({
  en: words({
    about: "API key, allowed IP address",
    settings: {
      username: { label: "Reseller username" },
      sandbox: { label: "Test environment", hint: "horizon.opensrs.net" },
      apiKey: { label: "API key", hint: "Account Settings › API Settings" },
    },
  }),
  "zh-Hans": words({
    about: "API 密钥、允许的 IP 地址",
    settings: {
      username: { label: "代理商用户名" },
      sandbox: { label: "测试环境" },
      apiKey: { label: "API 密钥" },
    },
  }),
  "zh-Hant": words({
    about: "API 金鑰、允許的 IP 位址",
    settings: {
      username: { label: "經銷商使用者名稱" },
      sandbox: { label: "測試環境" },
      apiKey: { label: "API 金鑰" },
    },
  }),
  ja: words({
    about: "API キー、許可された IP アドレス",
    settings: {
      username: { label: "リセラーのユーザー名" },
      sandbox: { label: "テスト環境" },
      apiKey: { label: "API キー" },
    },
  }),
  de: words({
    about: "API-Schlüssel, freigegebene IP-Adresse",
    settings: {
      username: { label: "Benutzername des Resellers" },
      sandbox: { label: "Testumgebung" },
      apiKey: { label: "API-Schlüssel" },
    },
  }),
  fr: words({
    about: "Clé d’API, adresse IP autorisée",
    settings: {
      username: { label: "Nom d’utilisateur du revendeur" },
      sandbox: { label: "Environnement de test" },
      apiKey: { label: "Clé d’API" },
    },
  }),
  "pt-BR": words({
    about: "Chave de API, endereço IP liberado",
    settings: {
      username: { label: "Nome de usuário da revenda" },
      sandbox: { label: "Ambiente de testes" },
      apiKey: { label: "Chave de API" },
    },
  }),
});
