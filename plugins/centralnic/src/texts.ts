/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

const label = "CentralNic Reseller";

const words = <Module extends { readonly about: string }>(module: Module) => ({
  about: module.about,
  registrars: { centralnic: { label, ...module } },
});

export const texts = Plugin.texts({
  en: words({
    about: "Login and password of the API",
    settings: {
      account: { label: "Login", hint: "A user of the account is written account:user" },
      password: { label: "Password" },
      sandbox: { label: "Test environment", hint: "OT&E, which has a password of its own" },
    },
  }),
  "zh-Hans": words({
    about: "API 的登录名和密码",
    settings: {
      account: { label: "登录名", hint: "账户下的用户写作 account:user" },
      password: { label: "密码" },
      sandbox: { label: "测试环境", hint: "OT&E，使用单独的密码" },
    },
  }),
  "zh-Hant": words({
    about: "API 的登入名稱和密碼",
    settings: {
      account: { label: "登入名稱", hint: "帳戶下的使用者寫作 account:user" },
      password: { label: "密碼" },
      sandbox: { label: "測試環境", hint: "OT&E，使用單獨的密碼" },
    },
  }),
  ja: words({
    about: "API のログイン名とパスワード",
    settings: {
      account: { label: "ログイン名", hint: "アカウントのユーザーは account:user と書きます" },
      password: { label: "パスワード" },
      sandbox: { label: "テスト環境", hint: "OT&E。パスワードは別です" },
    },
  }),
  de: words({
    about: "Anmeldename und Passwort der API",
    settings: {
      account: { label: "Anmeldename", hint: "Ein Benutzer des Kontos wird account:user geschrieben" },
      password: { label: "Passwort" },
      sandbox: { label: "Testumgebung", hint: "OT&E, mit eigenem Passwort" },
    },
  }),
  fr: words({
    about: "Identifiant et mot de passe de l’API",
    settings: {
      account: { label: "Identifiant", hint: "Un utilisateur du compte s’écrit account:user" },
      password: { label: "Mot de passe" },
      sandbox: { label: "Environnement de test", hint: "OT&E, avec son propre mot de passe" },
    },
  }),
  "pt-BR": words({
    about: "Acesso e senha da API",
    settings: {
      account: { label: "Acesso", hint: "Um usuário da conta é escrito account:user" },
      password: { label: "Senha" },
      sandbox: { label: "Ambiente de testes", hint: "OT&E, com senha própria" },
    },
  }),
});
