import type { CustomerTexts } from "../../en/customer/index.ts";

export const progress: CustomerTexts["progress"] = {
  title: "進度",
  task: "任務",
  by: "執行",
  steps: { payment: "付款", review: "審核", done: "完成" },
  payment: (amount) => `付款 ${amount}`,
  review: (order) => `審核訂單 ${order}`,
  domain: (target) => `網域指向 ${target}`,
  unlock: (domain) => `在目前註冊商處解除 ${domain} 的轉移鎖`,
  waiting: "未開始",
  missing: "未填寫",
  underWay: "進行中",
  /** Who does it has failed at it, and knows that. */
  delayed: "延遲",
  delayedBy: (company: string) => `已延遲；${company} 已獲知並正在處理`,
  done: "完成",
};
