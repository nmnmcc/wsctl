/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = <Module extends { readonly about: string }>(module: Module) => ({
  about: module.about,
  registrars: { enom: module },
});

export const texts = Plugin.texts({
  en: words({
    label: "Enom",
    about: "API token, allowed IP address",
    settings: {
      account: { label: "Account", hint: "Login ID" },
      sandbox: { label: "Test environment", hint: "resellertest.enom.com" },
      token: { label: "API token", hint: "cp.enom.com/apitokens" },
    },
  }),
  "zh-Hans": words({
    label: "Enom",
    about: "API 令牌、允许的 IP 地址",
    settings: {
      account: { label: "账户", hint: "登录名" },
      sandbox: { label: "测试环境" },
      token: { label: "API 令牌", hint: "cp.enom.com/apitokens" },
    },
  }),
  "zh-Hant": words({
    label: "Enom",
    about: "API 權杖、允許的 IP 位址",
    settings: {
      account: { label: "帳戶", hint: "登入名稱" },
      sandbox: { label: "測試環境" },
      token: { label: "API 權杖", hint: "cp.enom.com/apitokens" },
    },
  }),
  ja: words({
    label: "Enom",
    about: "API トークン、許可された IP アドレス",
    settings: {
      account: { label: "アカウント", hint: "ログイン ID" },
      sandbox: { label: "テスト環境" },
      token: { label: "API トークン", hint: "cp.enom.com/apitokens" },
    },
  }),
  de: words({
    label: "Enom",
    about: "API-Token, freigegebene IP-Adresse",
    settings: {
      account: { label: "Konto", hint: "Anmeldename" },
      sandbox: { label: "Testumgebung" },
      token: { label: "API-Token", hint: "cp.enom.com/apitokens" },
    },
  }),
  fr: words({
    label: "Enom",
    about: "Jeton d’API, adresse IP autorisée",
    settings: {
      account: { label: "Compte", hint: "Identifiant de connexion" },
      sandbox: { label: "Environnement de test" },
      token: { label: "Jeton d’API", hint: "cp.enom.com/apitokens" },
    },
  }),
  "pt-BR": words({
    label: "Enom",
    about: "Token de API, endereço IP liberado",
    settings: {
      account: { label: "Conta", hint: "Nome de login" },
      sandbox: { label: "Ambiente de testes" },
      token: { label: "Token de API", hint: "cp.enom.com/apitokens" },
    },
  }),
});
