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
    title: "第三方服务",
    provider: "提供方",
    data: "数据",
    learnt: {
      visits: "Cookie 和访问的页面",
      orders: "已付款的订单，不含姓名",
      person: "姓名和电子邮箱",
    },
    allow: "允许",
    decline: "拒绝",
  },
  siteClosing: {
    title: "维护",
    unopened: "尚未开放",
    start: "开始",
    end: "结束",
    planned: (when) => `维护：${when}`,
    from: (moment) => `维护将于 ${moment} 开始`,
  },
  common,
  credit,
  denial,
  device,
  document,
  entrance,
  invoice,
  license: {
    title: "许可证",
    key: "许可证密钥",
    place: "运行位置",
    unused: "尚未使用",
    anywhere: "任意位置",
    since: "开始时间",
    checkedAt: "上次检查",
    movesLeft: "今年剩余释放次数",
    release: "释放",
    released: "许可证已释放",
    releaseQuestion: "释放许可证",
    releaseConsequence: "此后归下一个检查许可证的位置使用",
    mark: { domain: "域名", address: "IP 地址", directory: "文件夹" },
  },
  machine: {
    title: "机器",
    on: "已开机",
    off: "已关机",
    processors: "处理器",
    memory: "内存",
    disk: "硬盘",
    system: "系统",
    reinstallQuestion: (name) => `重装 ${name}`,
    reinstallConsequence: "删除磁盘上的全部数据，保留地址",
    sshKey: "SSH 密钥",
    network: "网络",
    allowed: "允许",
    blocked: "已阻止",
    nothingToChoose: "没有可选项",
  },
  metering,
  network: {
    availability: "90 天可用率",
    fine: "无故障",
    on: (state, days) => `${state}：${days}`,
  },
  objection,
  records,
  registry,
  rights: {
    role: "角色",
    permissions: "权限",
    scope: "范围",
    whole: "全部",
    until: "到期",
    untilDay: (day) => `${day} 到期`,
    needsSecondStep: "必须两步验证",
    twoStep: "两步验证",
    on: "开",
    off: "关",
    owner: "所有者",
    inArea: (area, permissions) => `${area}：${permissions}`,
  },
  rule,
  statement,
  suspension,
  terms: {
    title: "服务条款",
    version: (day) => `版本（${day}）`,
    elsewhere: "其他网站",
    accepted: (moment) => `同意时间：${moment}`,
  },
  vocabulary,
});
