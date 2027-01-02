/** What private customers read when they withdraw from a contract, and before they order. */
import type { CustomerTexts } from "../../en/customer/index.ts";

export const withdrawals: CustomerTexts["withdrawals"] = {
  link: "撤回合同",
  confirm: "确认撤回",
  right: "撤回权",
  until: "可撤回至",
  empty: "没有可撤回的合同",
  made: "撤回记录",
  madeAt: "提交时间",
  signIn: "登录后可撤回合同",
  used: "已使用",
  setup: "开通费（不退还）",
  paid: "已付",
  receipt: "收讫确认发送至",
  by: "姓名",
  received: "已收到撤回",
  instructions: "撤回说明",
  waiting: "撤回期结束后开始",
  starts: (day) => `${day} 开始`,
  beginNow: "立即开始",
  begun: "已要求开始",
  otherwise: (day, unreserved) =>
    unreserved === null
      ? `否则订单最早于 ${day} 开始`
      : `否则订单最早于 ${day} 开始。在此之前不会注册或保留：${unreserved}`,
  must: "此订单需要",
  order: (order) => `订单 ${order}`,
  exempt: (names) => `无撤回权：${names}`,
  countries: (names) => `适用于：${names}`,
  days: (n) => `撤回权：${n.text} 天`,
  kind: { service: "订购", change: "变更套餐", renewal: "续费", domain: "域名", domain_renewal: "域名续费" },
  standing: { open: "可撤回", done: "已全部履行", exempt: "无撤回权", ended: "已终止" },
};
