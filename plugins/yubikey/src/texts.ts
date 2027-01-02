/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Said {
  readonly about: string;
  readonly clientId: string;
  readonly secret: string;
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({ about, clientId, secret }: Said) => ({
  about,
  secondSteps: {
    yubikey: {
      label: "YubiKey",
      about,
      settings: { clientId: { label: clientId }, secret: { label: secret } },
    },
  },
});

export const texts = Plugin.texts({
  en: words({ about: "One touch types a code", clientId: "Client ID", secret: "Secret key" }),
  "zh-Hans": words({ about: "轻触即可输入验证码", clientId: "客户端 ID", secret: "私密密钥" }),
  "zh-Hant": words({ about: "輕觸即可輸入驗證碼", clientId: "用戶端 ID", secret: "私密金鑰" }),
  ja: words({ about: "タッチするだけでコードを入力", clientId: "クライアント ID", secret: "シークレットキー" }),
  de: words({ about: "Eine Berührung tippt einen Code", clientId: "Client-ID", secret: "Geheimer Schlüssel" }),
  fr: words({ about: "Un contact saisit un code", clientId: "Identifiant client", secret: "Clé secrète" }),
  "pt-BR": words({ about: "Um toque digita um código", clientId: "ID do cliente", secret: "Chave secreta" }),
});
