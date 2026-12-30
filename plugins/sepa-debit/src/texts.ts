/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = <Module extends { readonly about: string }>(module: Module) => ({
  about: module.about,
  gateways: { sepadebit: module },
});

export const texts = Plugin.texts({
  en: words({
    label: "SEPA direct debit",
    about: "Collected through your own bank, without a payment provider",
    pay: "Pay by SEPA direct debit",
    settings: {
      creditor: { label: "Creditor name", hint: "As the bank has it for the account" },
      identifier: { label: "Creditor identifier", hint: "Given by the central bank of your country" },
      account: { label: "IBAN", hint: "The account that receives the money" },
      bic: { label: "BIC", hint: "Only if your bank asks for it" },
      noticeDays: {
        label: "Notice in days",
        hint: "The mandate says it; so long before each debit customers get an email",
      },
    },
  }),
  "zh-Hans": words({
    label: "SEPA 直接扣款",
    about: "通过自己的银行收款，不经支付平台",
    pay: "通过 SEPA 直接扣款付款",
    settings: {
      creditor: { label: "债权人名称", hint: "与银行登记的账户名称一致" },
      identifier: { label: "债权人识别号", hint: "由所在国家的中央银行发放" },
      account: { label: "IBAN", hint: "收款账户" },
      bic: { label: "BIC", hint: "仅在银行要求时填写" },
      noticeDays: { label: "提前通知天数", hint: "写入授权书；每次扣款前提前这么多天发邮件通知客户" },
    },
  }),
  "zh-Hant": words({
    label: "SEPA 直接扣款",
    about: "透過自己的銀行收款，不經付款平台",
    pay: "以 SEPA 直接扣款付款",
    settings: {
      creditor: { label: "債權人名稱", hint: "與銀行登記的帳戶名稱一致" },
      identifier: { label: "債權人識別碼", hint: "由所在國家的中央銀行發放" },
      account: { label: "IBAN", hint: "收款帳戶" },
      bic: { label: "BIC", hint: "僅在銀行要求時填寫" },
      noticeDays: { label: "提前通知天數", hint: "寫入授權書；每次扣款前提前這麼多天寄信通知客戶" },
    },
  }),
  ja: words({
    label: "SEPA 口座振替",
    about: "決済サービスを使わず、自社の銀行で回収",
    pay: "SEPA 口座振替で支払う",
    settings: {
      creditor: { label: "債権者名", hint: "銀行に登録された口座名義" },
      identifier: { label: "債権者識別番号", hint: "自国の中央銀行が発行する番号" },
      account: { label: "IBAN", hint: "入金先の口座" },
      bic: { label: "BIC", hint: "銀行から求められた場合のみ" },
      noticeDays: { label: "事前通知の日数", hint: "依頼書に記載。引き落としのこの日数前に顧客へメールで通知" },
    },
  }),
  de: words({
    label: "SEPA-Lastschrift",
    about: "Einzug über die eigene Bank, ohne Zahlungsanbieter",
    pay: "Per SEPA-Lastschrift bezahlen",
    settings: {
      creditor: { label: "Name des Zahlungsempfängers", hint: "Wie ihn die Bank zum Konto führt" },
      identifier: {
        label: "Gläubiger-Identifikationsnummer",
        hint: "Von der Zentralbank des Landes vergeben, in Deutschland der Bundesbank",
      },
      account: { label: "IBAN", hint: "Konto, auf dem das Geld eingeht" },
      bic: { label: "BIC", hint: "Nur wenn die Bank danach fragt" },
      noticeDays: {
        label: "Vorankündigung in Tagen",
        hint: "Steht im Mandat; so lange vor jeder Lastschrift erhält die Kundschaft eine E-Mail",
      },
    },
  }),
  fr: words({
    label: "Prélèvement SEPA",
    about: "Encaissé par votre propre banque, sans prestataire de paiement",
    pay: "Payer par prélèvement SEPA",
    settings: {
      creditor: { label: "Nom du créancier", hint: "Tel que la banque le connaît pour le compte" },
      identifier: { label: "Identifiant créancier SEPA", hint: "Attribué par la banque centrale de votre pays" },
      account: { label: "IBAN", hint: "Compte qui reçoit l’argent" },
      bic: { label: "BIC", hint: "Seulement si votre banque le demande" },
      noticeDays: {
        label: "Préavis en jours",
        hint: "Indiqué dans le mandat ; le client reçoit un e-mail au moins ce nombre de jours avant chaque prélèvement",
      },
    },
  }),
  "pt-BR": words({
    label: "Débito direto SEPA",
    about: "Cobrado pelo seu próprio banco, sem provedor de pagamento",
    pay: "Pagar por débito direto SEPA",
    settings: {
      creditor: { label: "Nome do credor", hint: "Como consta no banco para a conta" },
      identifier: { label: "Identificador do credor", hint: "Atribuído pelo banco central do seu país" },
      account: { label: "IBAN", hint: "Conta que recebe o dinheiro" },
      bic: { label: "BIC", hint: "Só se o seu banco o pedir" },
      noticeDays: {
        label: "Aviso em dias",
        hint: "Consta na autorização; com essa antecedência o cliente recebe um e-mail antes de cada débito",
      },
    },
  }),
});
