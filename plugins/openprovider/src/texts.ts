/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = <Module extends { readonly about: string }>(module: Module) => ({
  about: module.about,
  registrars: { openprovider: module },
});

export const texts = Plugin.texts({
  en: words({
    label: "Openprovider",
    about: "User with API access, allowed IP address",
    settings: {
      username: { label: "Username" },
      sandbox: { label: "Test environment", hint: "api.sandbox.openprovider.nl, with a user of its own" },
      password: { label: "Password" },
    },
  }),
  "zh-Hans": words({
    label: "Openprovider",
    about: "已启用 API 访问的用户、允许的 IP 地址",
    settings: {
      username: { label: "用户名" },
      sandbox: { label: "测试环境", hint: "api.sandbox.openprovider.nl，使用单独的用户" },
      password: { label: "密码" },
    },
  }),
  "zh-Hant": words({
    label: "Openprovider",
    about: "已啟用 API 存取的使用者、允許的 IP 位址",
    settings: {
      username: { label: "使用者名稱" },
      sandbox: { label: "測試環境", hint: "api.sandbox.openprovider.nl，使用另外的使用者" },
      password: { label: "密碼" },
    },
  }),
  ja: words({
    label: "Openprovider",
    about: "API アクセスを有効にしたユーザー、許可された IP アドレス",
    settings: {
      username: { label: "ユーザー名" },
      sandbox: { label: "テスト環境", hint: "api.sandbox.openprovider.nl（専用のユーザーが必要です）" },
      password: { label: "パスワード" },
    },
  }),
  de: words({
    label: "Openprovider",
    about: "Zugang mit API-Zugriff, freigegebene IP-Adresse",
    settings: {
      username: { label: "Benutzername" },
      sandbox: { label: "Testumgebung", hint: "api.sandbox.openprovider.nl, mit eigenem Zugang" },
      password: { label: "Passwort" },
    },
  }),
  fr: words({
    label: "Openprovider",
    about: "Utilisateur avec accès à l’API, adresse IP autorisée",
    settings: {
      username: { label: "Nom d’utilisateur" },
      sandbox: { label: "Environnement de test", hint: "api.sandbox.openprovider.nl, avec un utilisateur distinct" },
      password: { label: "Mot de passe" },
    },
  }),
  "pt-BR": words({
    label: "Openprovider",
    about: "Usuário com acesso à API, endereço IP liberado",
    settings: {
      username: { label: "Nome de usuário" },
      sandbox: { label: "Ambiente de testes", hint: "api.sandbox.openprovider.nl, com um usuário próprio" },
      password: { label: "Senha" },
    },
  }),
});
