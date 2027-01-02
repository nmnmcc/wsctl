/** What the pages for customers and those for staff have in common. */
import { closely } from "../../Closely.ts";
import type { SharedMessages } from "../../Messages.ts";
import { common } from "./common.ts";
import { document } from "./document.ts";
import { entrance } from "./entrance.ts";
import { metering } from "./metering.ts";
import { activity, credit, device, invoice, objection, records, suspension } from "./records.ts";
import { registry } from "./registry.ts";
import { denial, rule } from "./rules.ts";
import { statement } from "./statement.ts";
import { vocabulary } from "./vocabulary.ts";

export const shared: SharedMessages = closely({
  activity,
  others: {
    title: "第三方服務",
    provider: "提供者",
    data: "資料",
    learnt: {
      visits: "Cookie 和造訪的頁面",
      orders: "已付款的訂單，不含姓名",
      person: "姓名和電子郵件地址",
    },
    allow: "允許",
    decline: "拒絕",
  },
  siteClosing: {
    title: "維護",
    unopened: "尚未開放",
    start: "開始",
    end: "結束",
    planned: (when) => `維護：${when}`,
    from: (moment) => `維護將於 ${moment} 開始`,
  },
  common,
  credit,
  denial,
  device,
  document,
  entrance,
  invoice,
  license: {
    title: "授權",
    key: "授權金鑰",
    place: "執行位置",
    unused: "尚未使用",
    anywhere: "任意位置",
    since: "開始時間",
    checkedAt: "上次檢查",
    movesLeft: "今年剩餘釋放次數",
    release: "釋放",
    released: "授權已釋放",
    releaseQuestion: "釋放授權",
    releaseConsequence: "此後歸下一個檢查授權的位置使用",
    mark: { domain: "網域", address: "IP 位址", directory: "資料夾" },
  },
  machine: {
    title: "機器",
    on: "已開機",
    off: "已關機",
    processors: "處理器",
    memory: "記憶體",
    disk: "硬碟",
    system: "系統",
    reinstallQuestion: (name) => `重新安裝 ${name}`,
    reinstallConsequence: "刪除磁碟上的全部資料，保留位址",
    sshKey: "SSH 金鑰",
    network: "網路",
    allowed: "允許",
    blocked: "已封鎖",
    nothingToChoose: "沒有可選項目",
  },
  metering,
  network: {
    availability: "90 天可用率",
    fine: "無故障",
    on: (state, days) => `${state}：${days}`,
  },
  objection,
  records,
  registry,
  rights: {
    role: "角色",
    permissions: "權限",
    scope: "範圍",
    whole: "全部",
    until: "到期",
    untilDay: (day) => `${day} 到期`,
    needsSecondStep: "必須兩步驟驗證",
    twoStep: "兩步驟驗證",
    on: "開",
    off: "關",
    owner: "擁有者",
    inArea: (area, permissions) => `${area}：${permissions}`,
  },
  rule,
  statement,
  suspension,
  terms: {
    title: "服務條款",
    version: (day) => `版本（${day}）`,
    elsewhere: "其他網站",
    accepted: (moment) => `同意時間：${moment}`,
  },
  vocabulary,
});
