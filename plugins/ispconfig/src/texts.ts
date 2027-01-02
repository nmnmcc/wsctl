/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = <Module extends { readonly about: string }>(module: Module) => ({
  about: module.about,
  panels: { ispconfig: module },
});

export const texts = Plugin.texts({
  en: words({
    label: "ISPConfig",
    about: "Web hosting accounts",
    access: { user: { name: { label: "Remote user" }, secret: { label: "Password" } } },
    settings: { template: { label: "Client template" } },
  }),
  "zh-Hans": words({
    label: "ISPConfig",
    about: "虚拟主机账户",
    access: { user: { name: { label: "远程用户" }, secret: { label: "密码" } } },
    settings: { template: { label: "客户模板" } },
  }),
  "zh-Hant": words({
    label: "ISPConfig",
    about: "虛擬主機帳戶",
    access: { user: { name: { label: "遠端使用者" }, secret: { label: "密碼" } } },
    settings: { template: { label: "客戶範本" } },
  }),
  ja: words({
    label: "ISPConfig",
    about: "レンタルサーバーのアカウント",
    access: { user: { name: { label: "リモートユーザー" }, secret: { label: "パスワード" } } },
    settings: { template: { label: "クライアントテンプレート" } },
  }),
  de: words({
    label: "ISPConfig",
    about: "Webhosting-Konten",
    access: { user: { name: { label: "Remote-Benutzer" }, secret: { label: "Passwort" } } },
    settings: { template: { label: "Kundenvorlage" } },
  }),
  fr: words({
    label: "ISPConfig",
    about: "Comptes d’hébergement web",
    access: { user: { name: { label: "Utilisateur distant" }, secret: { label: "Mot de passe" } } },
    settings: { template: { label: "Modèle de client" } },
  }),
  "pt-BR": words({
    label: "ISPConfig",
    about: "Contas de hospedagem de sites",
    access: { user: { name: { label: "Usuário remoto" }, secret: { label: "Senha" } } },
    settings: { template: { label: "Modelo de cliente" } },
  }),
});
