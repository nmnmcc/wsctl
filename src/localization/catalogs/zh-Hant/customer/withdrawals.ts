/** What private customers read when they withdraw from a contract, and before they order. */
import type { CustomerTexts } from "../../en/customer/index.ts";

export const withdrawals: CustomerTexts["withdrawals"] = {
  link: "撤回合約",
  confirm: "確認撤回",
  right: "撤回權",
  until: "可撤回至",
  empty: "沒有可撤回的合約",
  made: "撤回紀錄",
  madeAt: "提交時間",
  signIn: "登入後可撤回合約",
  used: "已使用",
  setup: "開通費（不退還）",
  paid: "已付",
  receipt: "收訖確認傳送至",
  by: "姓名",
  received: "已收到撤回",
  instructions: "撤回說明",
  waiting: "撤回期結束後開始",
  starts: (day) => `${day} 開始`,
  beginNow: "立即開始",
  begun: "已要求開始",
  otherwise: (day, unreserved) =>
    unreserved === null
      ? `否則訂單最早於 ${day} 開始`
      : `否則訂單最早於 ${day} 開始。在此之前不會註冊或保留：${unreserved}`,
  must: "此訂單需要",
  order: (order) => `訂單 ${order}`,
  exempt: (names) => `無撤回權：${names}`,
  countries: (names) => `適用於：${names}`,
  days: (n) => `撤回權：${n.text} 天`,
  kind: { service: "訂購", change: "變更方案", renewal: "續費", domain: "網域", domain_renewal: "網域續費" },
  standing: { open: "可撤回", done: "已全部履行", exempt: "無撤回權", ended: "已終止" },
};
