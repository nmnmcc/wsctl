/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = <Module extends { readonly about: string }>(module: Module) => ({
  about: module.about,
  panels: { cyberpanel: module },
});

export const texts = Plugin.texts({
  en: words({
    label: "CyberPanel",
    about: "Web hosting accounts",
    access: { user: { name: { label: "Administrator" }, secret: { label: "Password" } } },
    settings: { package: { label: "Package" }, php: { label: "PHP version", hint: "PHP 8.3" } },
  }),
  "zh-Hans": words({
    label: "CyberPanel",
    about: "虚拟主机账户",
    access: { user: { name: { label: "管理员" }, secret: { label: "密码" } } },
    settings: { package: { label: "套餐" }, php: { label: "PHP 版本", hint: "PHP 8.3" } },
  }),
  "zh-Hant": words({
    label: "CyberPanel",
    about: "虛擬主機帳戶",
    access: { user: { name: { label: "管理員" }, secret: { label: "密碼" } } },
    settings: { package: { label: "方案" }, php: { label: "PHP 版本", hint: "PHP 8.3" } },
  }),
  ja: words({
    label: "CyberPanel",
    about: "レンタルサーバーのアカウント",
    access: { user: { name: { label: "管理者" }, secret: { label: "パスワード" } } },
    settings: { package: { label: "パッケージ" }, php: { label: "PHP のバージョン", hint: "PHP 8.3" } },
  }),
  de: words({
    label: "CyberPanel",
    about: "Webhosting-Konten",
    access: { user: { name: { label: "Administrationskonto" }, secret: { label: "Passwort" } } },
    settings: { package: { label: "Paket" }, php: { label: "PHP-Version", hint: "PHP 8.3" } },
  }),
  fr: words({
    label: "CyberPanel",
    about: "Comptes d’hébergement web",
    access: { user: { name: { label: "Compte d’administration" }, secret: { label: "Mot de passe" } } },
    settings: { package: { label: "Forfait" }, php: { label: "Version de PHP", hint: "PHP 8.3" } },
  }),
  "pt-BR": words({
    label: "CyberPanel",
    about: "Contas de hospedagem de sites",
    access: { user: { name: { label: "Administrador" }, secret: { label: "Senha" } } },
    settings: { package: { label: "Pacote" }, php: { label: "Versão do PHP", hint: "PHP 8.3" } },
  }),
});
