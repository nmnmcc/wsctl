/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Words {
  readonly about: string;
  readonly apiKey: string;
  readonly account: string;
  readonly payments: string;
  readonly paymentsHint: string;
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({ about, account, apiKey, payments, paymentsHint }: Words) => ({
  about,
  bookkeepers: {
    sevdesk: {
      label: "sevdesk",
      about,
      settings: {
        apiKey: { label: apiKey },
        account: { label: account },
        payments: { label: payments, hint: paymentsHint },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Accounting in Germany",
    apiKey: "API token",
    account: "Number of the revenue account",
    payments: "Name of the payment account",
    paymentsHint: "An account with file import; empty for no payments",
  }),
  "zh-Hans": words({
    about: "德国的会计软件",
    apiKey: "API 令牌",
    account: "收入科目编号",
    payments: "收款账户名称",
    paymentsHint: "支持文件导入的账户；留空则不传送付款",
  }),
  "zh-Hant": words({
    about: "德國的會計軟體",
    apiKey: "API 權杖",
    account: "收入科目編號",
    payments: "收款帳戶名稱",
    paymentsHint: "支援檔案匯入的帳戶；留空則不傳送付款",
  }),
  ja: words({
    about: "ドイツの会計ソフト",
    apiKey: "API トークン",
    account: "売上勘定の番号",
    payments: "入金口座の名前",
    paymentsHint: "ファイル取り込み用の口座。空欄なら入金を送信しません",
  }),
  de: words({
    about: "Buchhaltung",
    apiKey: "API-Token",
    account: "Nummer des Erlöskontos",
    payments: "Name des Zahlungskontos",
    paymentsHint: "Ein Konto mit Dateiimport; leer für keine Zahlungen",
  }),
  fr: words({
    about: "Comptabilité en Allemagne",
    apiKey: "Jeton d’API",
    account: "Numéro du compte de produits",
    payments: "Nom du compte de paiement",
    paymentsHint: "Compte à import de fichiers ; vide pour ne transmettre aucun paiement",
  }),
  "pt-BR": words({
    about: "Contabilidade na Alemanha",
    apiKey: "Token de API",
    account: "Número da conta de receita",
    payments: "Nome da conta de pagamentos",
    paymentsHint: "Conta com importação de arquivos; vazio para não enviar pagamentos",
  }),
});
