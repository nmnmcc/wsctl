import { closely } from "../../Closely.ts";
import type { Messages } from "../../Messages.ts";
import { document } from "./document.ts";
import { feed } from "./feed.ts";
import { ideas } from "./ideas.ts";
import { mail } from "./mail.ts";
import {
  activity,
  byProgram,
  credit,
  device,
  event,
  handWork,
  installation,
  invoice,
  objection,
  records,
  serverFields,
  suspension,
} from "./records.ts";
import { report } from "./report.ts";
import { denial, rule } from "./rules.ts";
import { modules, settings } from "./settings.ts";
import { statement } from "./statement.ts";
import { vocabulary } from "./vocabulary.ts";

export const messages: Messages = closely({
  activity,
  byProgram,
  credit,
  denial,
  device,
  document,
  event,
  handWork,
  ideas,
  feed,
  installation,
  serverFields,
  invoice,
  mail,
  modules,
  objection,
  records,
  report,
  rule,
  settings,
  statement,
  suspension,
  vocabulary,
});
