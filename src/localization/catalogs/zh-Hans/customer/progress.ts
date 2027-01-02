import type { CustomerTexts } from "../../en/customer/index.ts";

export const progress: CustomerTexts["progress"] = {
  title: "进度",
  task: "任务",
  by: "执行",
  steps: { payment: "付款", review: "审核", done: "完成" },
  payment: (amount) => `付款 ${amount}`,
  review: (order) => `审核订单 ${order}`,
  domain: (target) => `域名指向 ${target}`,
  unlock: (domain) => `在当前注册商处解除 ${domain} 的转移锁`,
  waiting: "未开始",
  missing: "未填写",
  underWay: "进行中",
  /** Who does it has failed at it, and knows that. */
  delayed: "延迟",
  delayedBy: (company: string) => `已延迟；${company} 已获知并正在处理`,
  done: "完成",
};
