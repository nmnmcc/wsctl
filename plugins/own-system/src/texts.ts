/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = <Module extends { readonly about: string }>(module: Module) => ({
  about: module.about,
  panels: { "own-system": module },
});

export const texts = Plugin.texts({
  en: words({
    label: "A system of your own",
    about: "Whatever a program of yours sets up",
    access: {
      user: {
        name: { label: "Path", hint: "Such as /wsctl" },
        secret: { label: "Signing secret", hint: "whsec_ and at least 24 bytes in Base64" },
      },
    },
    settings: {
      plan: { label: "Plan", hint: "Sent to your system" },
      takesPasswords: { label: "Takes new passwords" },
      signsIn: { label: "Signs customers in" },
      tellsUse: { label: "Tells what is used" },
    },
  }),
  "zh-Hans": words({
    label: "自有系统",
    about: "由您自己的程序开通的任何内容",
    access: {
      user: {
        name: { label: "路径", hint: "例如 /wsctl" },
        secret: { label: "签名密钥", hint: "whsec_ 加至少 24 字节的 Base64" },
      },
    },
    settings: {
      plan: { label: "套餐", hint: "会发送给您的系统" },
      takesPasswords: { label: "接受新密码" },
      signsIn: { label: "可让客户登录" },
      tellsUse: { label: "提供用量" },
    },
  }),
  "zh-Hant": words({
    label: "自有系統",
    about: "由您自己的程式開通的任何內容",
    access: {
      user: {
        name: { label: "路徑", hint: "例如 /wsctl" },
        secret: { label: "簽章密鑰", hint: "whsec_ 加至少 24 位元組的 Base64" },
      },
    },
    settings: {
      plan: { label: "方案", hint: "會傳送給您的系統" },
      takesPasswords: { label: "接受新密碼" },
      signsIn: { label: "可讓客戶登入" },
      tellsUse: { label: "提供用量" },
    },
  }),
  ja: words({
    label: "自社システム",
    about: "自社のプログラムで設定するもの全般",
    access: {
      user: {
        name: { label: "パス", hint: "例：/wsctl" },
        secret: { label: "署名用シークレット", hint: "whsec_ と 24 バイト以上の Base64" },
      },
    },
    settings: {
      plan: { label: "プラン", hint: "自社システムに送信されます" },
      takesPasswords: { label: "新しいパスワードを受け付ける" },
      signsIn: { label: "顧客をログインさせる" },
      tellsUse: { label: "使用量を通知する" },
    },
  }),
  de: words({
    label: "Eigenes System",
    about: "Alles, was ein eigenes Programm einrichtet",
    access: {
      user: {
        name: { label: "Pfad", hint: "Zum Beispiel /wsctl" },
        secret: { label: "Signaturgeheimnis", hint: "whsec_ und mindestens 24 Byte in Base64" },
      },
    },
    settings: {
      plan: { label: "Tarif", hint: "Wird an Ihr System gesendet" },
      takesPasswords: { label: "Übernimmt neue Passwörter" },
      signsIn: { label: "Meldet die Kundschaft an" },
      tellsUse: { label: "Teilt den Verbrauch mit" },
    },
  }),
  fr: words({
    label: "Votre propre système",
    about: "Tout ce que met en place un programme à vous",
    access: {
      user: {
        name: { label: "Chemin", hint: "Par exemple /wsctl" },
        secret: { label: "Secret de signature", hint: "whsec_ suivi d’au moins 24 octets en Base64" },
      },
    },
    settings: {
      plan: { label: "Formule", hint: "Envoyée à votre système" },
      takesPasswords: { label: "Accepte les nouveaux mots de passe" },
      signsIn: { label: "Connecte les clients" },
      tellsUse: { label: "Indique la consommation" },
    },
  }),
  "pt-BR": words({
    label: "Seu próprio sistema",
    about: "Tudo o que um programa seu configura",
    access: {
      user: {
        name: { label: "Caminho", hint: "Por exemplo, /wsctl" },
        secret: { label: "Segredo de assinatura", hint: "whsec_ e pelo menos 24 bytes em Base64" },
      },
    },
    settings: {
      plan: { label: "Plano", hint: "Enviado ao seu sistema" },
      takesPasswords: { label: "Aceita novas senhas" },
      signsIn: { label: "Conecta os clientes" },
      tellsUse: { label: "Informa o uso" },
    },
  }),
});
