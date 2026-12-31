import type { StaffTexts } from "../../en/staff/index.ts";

export const views: StaffTexts["views"] = {
  save: "保存当前视图",
  add: "保存视图",
  edit: "编辑视图",
  name: "名称",
  conditions: "条件",
  condition: "条件",
  operator: "运算符",
  operators: {
    is: { yes: "是", no: "不是" },
    holds: { yes: "包含", no: "不包含" },
    days: { from: "不早于", until: "不晚于" },
    amounts: { from: "不少于", until: "不超过" },
  },
  value: "值",
  more: "新建条件",
  others: "还限定于某一条记录，例如某个客户",
  matches: "匹配",
  readers: "可见范围",
  reader: { Self: "仅自己", Everyone: "全部员工", Role: "某个角色" },
  role: "角色",
  watch: "有新匹配时发送邮件",
  watchHint: "每小时最多一次",
  question: (name) => `删除视图“${name}”`,
  consequence: "其中的记录会保留",
};
