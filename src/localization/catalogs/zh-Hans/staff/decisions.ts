import type { StaffTexts } from "../../en/staff/index.ts";

export const decisions: StaffTexts["decisions"] = {
  who: "由谁决定",
  what: "决定",
  plugins: "插件",
  nobody: "无插件",
  off: "已关闭",
  lately: "最近 30 天",
  made: "最近的决定",
  by: "插件的决定",
  plugin: "插件",
  about: "对象",
  decided: "决定结果",
  empty: "还没有插件作出过决定",
  instead: (usual) => `原为 ${usual}`,
  withSetup: (price, setup) => `${price}，开通费 ${setup}`,
  withRenewal: (first, renewal) => `${first}，之后每次续费 ${renewal}`,
  until: (day) => `暂缓至 ${day}`,
  points: {
    Product: "产品价格",
    Domain: "域名价格",
    Change: "更换套餐的价格",
    Cart: "订单总额",
    Commission: "推广佣金",
    LateFee: "逾期费用",
    Suspension: "暂停服务",
  },
};
