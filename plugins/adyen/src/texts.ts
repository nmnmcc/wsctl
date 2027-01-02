/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = <Module extends { readonly about: string }>(module: Module) => ({
  about: module.about,
  gateways: { adyen: module },
});

export const texts = Plugin.texts({
  en: words({
    label: "Adyen",
    about: "Cards and other payment methods, renewals from the saved one",
    pay: "Pay online",
    settings: {
      merchantAccount: {
        label: "Merchant account",
      },
      livePrefix: {
        label: "Prefix of the live addresses",
        hint: "Empty for the test environment",
      },
      themeId: {
        label: "ID of the payment page’s theme",
        hint: "Empty for the default theme",
      },
      keepMethods: {
        label: "Keep payment methods for renewals",
      },
      apiKey: {
        label: "API key",
      },
      hmacKey: {
        label: "HMAC key of the webhook",
      },
    },
  }),
  "zh-Hans": words({
    label: "Adyen",
    about: "银行卡及其他付款方式，续费从已保存的付款方式扣款",
    pay: "在线支付",
    settings: {
      merchantAccount: {
        label: "商户账户",
      },
      livePrefix: {
        label: "正式环境的地址前缀",
        hint: "测试环境请留空",
      },
      themeId: {
        label: "付款页面的主题 ID",
        hint: "使用默认主题请留空",
      },
      keepMethods: {
        label: "保存付款方式用于续费",
      },
      apiKey: {
        label: "API 密钥",
      },
      hmacKey: {
        label: "Webhook 的 HMAC 密钥",
      },
    },
  }),
  "zh-Hant": words({
    label: "Adyen",
    about: "銀行卡及其他付款方式，續費從已儲存的付款方式扣款",
    pay: "線上付款",
    settings: {
      merchantAccount: {
        label: "商戶帳戶",
      },
      livePrefix: {
        label: "正式環境的網址前綴",
        hint: "測試環境請留空",
      },
      themeId: {
        label: "付款頁面的主題 ID",
        hint: "使用預設主題請留空",
      },
      keepMethods: {
        label: "儲存付款方式以供續費",
      },
      apiKey: {
        label: "API 金鑰",
      },
      hmacKey: {
        label: "Webhook 的 HMAC 金鑰",
      },
    },
  }),
  ja: words({
    label: "Adyen",
    about: "カードなどの支払い方法、更新は保存済みの支払い方法から",
    pay: "オンラインで支払う",
    settings: {
      merchantAccount: {
        label: "加盟店アカウント",
      },
      livePrefix: {
        label: "本番環境のアドレスのプレフィックス",
        hint: "テスト環境では空欄",
      },
      themeId: {
        label: "支払いページのテーマ ID",
        hint: "既定のテーマを使う場合は空欄",
      },
      keepMethods: {
        label: "更新用にお支払い方法を保存する",
      },
      apiKey: {
        label: "API キー",
      },
      hmacKey: {
        label: "Webhook の HMAC キー",
      },
    },
  }),
  de: words({
    label: "Adyen",
    about: "Karten und weitere Zahlungsmittel, Verlängerungen über das gespeicherte Zahlungsmittel",
    pay: "Online bezahlen",
    settings: {
      merchantAccount: {
        label: "Händlerkonto",
      },
      livePrefix: {
        label: "Präfix der Live-Adressen",
        hint: "Leer für die Testumgebung",
      },
      themeId: {
        label: "ID des Designs der Zahlungsseite",
        hint: "Leer für das Standarddesign",
      },
      keepMethods: {
        label: "Zahlungsmittel für Verlängerungen hinterlegen",
      },
      apiKey: {
        label: "API-Schlüssel",
      },
      hmacKey: {
        label: "HMAC-Schlüssel des Webhooks",
      },
    },
  }),
  fr: words({
    label: "Adyen",
    about: "Cartes et autres moyens de paiement, renouvellements sur le moyen enregistré",
    pay: "Payer en ligne",
    settings: {
      merchantAccount: {
        label: "Compte marchand",
      },
      livePrefix: {
        label: "Préfixe des adresses de production",
        hint: "Vide pour l’environnement de test",
      },
      themeId: {
        label: "Identifiant du thème de la page de paiement",
        hint: "Vide pour le thème par défaut",
      },
      keepMethods: {
        label: "Enregistrer les moyens de paiement pour les renouvellements",
      },
      apiKey: {
        label: "Clé d’API",
      },
      hmacKey: {
        label: "Clé HMAC du webhook",
      },
    },
  }),
  "pt-BR": words({
    label: "Adyen",
    about: "Cartões e outras formas de pagamento, renovações na forma salva",
    pay: "Pagar online",
    settings: {
      merchantAccount: {
        label: "Conta de comerciante",
      },
      livePrefix: {
        label: "Prefixo dos endereços de produção",
        hint: "Vazio para o ambiente de teste",
      },
      themeId: {
        label: "ID do tema da página de pagamento",
        hint: "Vazio para o tema padrão",
      },
      keepMethods: {
        label: "Salvar formas de pagamento para renovações",
      },
      apiKey: {
        label: "Chave de API",
      },
      hmacKey: {
        label: "Chave HMAC do webhook",
      },
    },
  }),
});
