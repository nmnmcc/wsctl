import type { CustomerTexts } from "../../en/customer/index.ts";

export const progress: CustomerTexts["progress"] = {
  title: "進行状況",
  task: "作業",
  by: "担当",
  steps: { payment: "お支払い", review: "確認", done: "完了" },
  payment: (amount) => `${amount} のお支払い`,
  review: (order) => `ご注文 ${order} の確認`,
  domain: (target) => `ドメインを ${target} に向ける設定`,
  unlock: (domain) => `現在のレジストラでの ${domain} の移管ロック解除`,
  waiting: "未着手",
  missing: "未入力",
  underWay: "進行中",
  /** Who does it has failed at it, and knows that. */
  delayed: "遅延",
  delayedBy: (company: string) => `遅れています。${company} に連絡済みで、対応中です`,
  done: "完了",
};
