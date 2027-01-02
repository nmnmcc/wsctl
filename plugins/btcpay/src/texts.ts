/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({
  about,
  pay,
  address,
  store,
  apiKey,
  webhookSecret,
}: Readonly<Record<"about" | "address" | "apiKey" | "pay" | "store" | "webhookSecret", string>>) => ({
  about,
  gateways: {
    btcpay: {
      label: "BTCPay Server",
      about,
      pay,
      settings: {
        address: { label: address, hint: "https://btcpay.example.com" },
        store: { label: store, hint: "Settings › General" },
        apiKey: { label: apiKey, hint: "Account › API Keys" },
        webhookSecret: { label: webhookSecret },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Bitcoin and Lightning, through a server of your own",
    pay: "Pay with Bitcoin",
    address: "Address",
    store: "Store ID",
    apiKey: "API key",
    webhookSecret: "Webhook signing secret",
  }),
  "zh-Hans": words({
    about: "比特币及闪电网络，通过您自己的服务器收款",
    pay: "使用比特币付款",
    address: "地址",
    store: "商店 ID",
    apiKey: "API 密钥",
    webhookSecret: "Webhook 签名密钥",
  }),
  "zh-Hant": words({
    about: "比特幣及閃電網路，透過您自己的伺服器收款",
    pay: "使用比特幣付款",
    address: "網址",
    store: "商店 ID",
    apiKey: "API 金鑰",
    webhookSecret: "Webhook 簽署密鑰",
  }),
  ja: words({
    about: "ビットコインとライトニング、自社のサーバーで受け取り",
    pay: "ビットコインで支払う",
    address: "アドレス",
    store: "ストア ID",
    apiKey: "API キー",
    webhookSecret: "Webhook の署名シークレット",
  }),
  de: words({
    about: "Bitcoin und Lightning über einen eigenen Server",
    pay: "Mit Bitcoin bezahlen",
    address: "Adresse",
    store: "ID des Shops",
    apiKey: "API-Schlüssel",
    webhookSecret: "Signaturschlüssel des Webhooks",
  }),
  fr: words({
    about: "Bitcoin et Lightning, par votre propre serveur",
    pay: "Payer en bitcoins",
    address: "Adresse",
    store: "Identifiant de la boutique",
    apiKey: "Clé d’API",
    webhookSecret: "Clé de signature du webhook",
  }),
  "pt-BR": words({
    about: "Bitcoin e Lightning, por um servidor próprio",
    pay: "Pagar com Bitcoin",
    address: "Endereço",
    store: "ID da loja",
    apiKey: "Chave de API",
    webhookSecret: "Chave de assinatura do webhook",
  }),
});
