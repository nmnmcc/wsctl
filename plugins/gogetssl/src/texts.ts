/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = <Module extends { readonly about: string }>(module: Module) => ({
  about: module.about,
  certificateSuppliers: { gogetssl: module },
});

export const texts = Plugin.texts({
  en: words({
    label: "GoGetSSL",
    about: "Partner account with an API password",
    settings: { username: { label: "Username" }, password: { label: "API password" } },
  }),
  "zh-Hans": words({
    label: "GoGetSSL",
    about: "已设置 API 密码的合作伙伴账户",
    settings: { username: { label: "用户名" }, password: { label: "API 密码" } },
  }),
  "zh-Hant": words({
    label: "GoGetSSL",
    about: "已設定 API 密碼的合作夥伴帳號",
    settings: { username: { label: "使用者名稱" }, password: { label: "API 密碼" } },
  }),
  ja: words({
    label: "GoGetSSL",
    about: "API パスワードを発行したパートナーアカウント",
    settings: { username: { label: "ユーザー名" }, password: { label: "API パスワード" } },
  }),
  de: words({
    label: "GoGetSSL",
    about: "Partnerkonto mit API-Passwort",
    settings: { username: { label: "Benutzername" }, password: { label: "API-Passwort" } },
  }),
  fr: words({
    label: "GoGetSSL",
    about: "Compte partenaire avec un mot de passe d’API",
    settings: { username: { label: "Nom d’utilisateur" }, password: { label: "Mot de passe de l’API" } },
  }),
  "pt-BR": words({
    label: "GoGetSSL",
    about: "Conta de parceiro com senha da API",
    settings: { username: { label: "Nome de usuário" }, password: { label: "Senha da API" } },
  }),
});
