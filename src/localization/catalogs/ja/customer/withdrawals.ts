/** What private customers read when they withdraw from a contract, and before they order. */
import type { CustomerTexts } from "../../en/customer/index.ts";

export const withdrawals: CustomerTexts["withdrawals"] = {
  link: "契約を撤回する",
  confirm: "撤回を確定",
  right: "撤回権",
  until: "撤回できる期限",
  empty: "撤回できる契約はありません",
  made: "撤回の履歴",
  madeAt: "送信日時",
  signIn: "ログインして契約を撤回",
  used: "利用済み",
  setup: "初期費用（返金対象外）",
  paid: "支払い済み",
  receipt: "受領確認の送信先",
  by: "氏名",
  received: "撤回を受け付けました",
  instructions: "撤回に関する説明",
  waiting: "撤回期間の終了後に開始",
  starts: (day) => `${day} に開始`,
  beginNow: "今すぐ開始",
  begun: "開始を請求しました",
  otherwise: (day, unreserved) =>
    unreserved === null
      ? `チェックしない場合、最短で ${day} に開始します`
      : `チェックしない場合、最短で ${day} に開始します。それまで登録も確保もされないドメイン：${unreserved}`,
  must: "この注文に必要です",
  order: (order) => `注文 ${order}`,
  exempt: (names) => `撤回権なし：${names}`,
  countries: (names) => `対象：${names}`,
  days: (n) => `撤回権：${n.text} 日間`,
  kind: {
    service: "注文",
    change: "プラン変更",
    renewal: "契約の更新",
    domain: "ドメイン",
    domain_renewal: "ドメインの更新",
  },
  standing: { open: "撤回可", done: "提供済み", exempt: "撤回権なし", ended: "終了" },
};
