import type { StaffTexts } from "../../en/staff/index.ts";

export const decisions: StaffTexts["decisions"] = {
  who: "由誰決定",
  what: "決定",
  plugins: "擴充功能",
  nobody: "無擴充功能",
  off: "已關閉",
  lately: "最近 30 天",
  made: "最近的決定",
  by: "擴充功能的決定",
  plugin: "擴充功能",
  about: "對象",
  decided: "決定結果",
  empty: "還沒有擴充功能作出過決定",
  instead: (usual) => `原為 ${usual}`,
  withSetup: (price, setup) => `${price}，開通費 ${setup}`,
  withRenewal: (first, renewal) => `${first}，之後每次續費 ${renewal}`,
  until: (day) => `暫緩至 ${day}`,
  points: {
    Product: "產品價格",
    Domain: "網域價格",
    Change: "更換方案的價格",
    Cart: "訂單總額",
    Commission: "推廣佣金",
    LateFee: "逾期費用",
    Suspension: "暫停服務",
  },
};
