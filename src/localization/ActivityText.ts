import { Array } from "effect";

import { Activity } from "#domain/Activity";
import { LoggedValue } from "#domain/Logged";

import { moduleName, type Naming } from "./Cells.ts";
import { named } from "./Counted.ts";
import type { Format } from "./Format.ts";
import type { Messages } from "./Messages.ts";
import { projectStatusName, statusName } from "./Statuses.ts";
import type { Words } from "./Words.ts";

/** What everything that is told of the log needs of its reader. */
export type LogWords = Pick<
  Words<Pick<Messages, "activity" | "document" | "invoice" | "vocabulary">>,
  "find" | "messages"
> & { readonly format: Format; readonly naming: Naming };

/** What a field said, as the reader says it. */
const valueText = (words: LogWords, value: LoggedValue): string => {
  const { format, messages, naming } = words;
  const { vocabulary } = messages;
  return LoggedValue.match(value, {
    Text: ({ text }) => text,
    Colleague: ({ name }) => name,
    Texts: ({ texts }) => format.list(texts),
    Name: ({ name }) => naming.translate(name),
    Host: ({ host }) => format.host(host),
    Service: ({ domain, product, quantity }) => named(words, naming.translate(product), { domain, quantity }),
    Number: ({ number }) => format.decimal(number),
    Money: ({ money }) => format.money(money),
    Day: ({ day }) => format.day(day),
    Answer: ({ isSo }) => vocabulary.answer[isSo ? "yes" : "no"],
    Language: ({ language }) => format.language(language),
    Module: ({ module }) => moduleName(module, naming),
    TicketStatus: ({ name, status }) => statusName(words, { id: status, name }),
    ProjectStatus: ({ name, status }) => projectStatusName(words, { id: status, name }),
    ServiceStatus: ({ status }) => vocabulary.serviceStatus[status],
    DomainStatus: ({ status }) => vocabulary.domainStatus[status],
    Cycle: ({ cycle }) => vocabulary.cycle[cycle],
    Priority: ({ priority }) => vocabulary.priority[priority],
    Closers: ({ closers }) => vocabulary.closers[closers],
    Terms: ({ terms }) => vocabulary.projectTerms[terms],
    Invoicing: ({ invoicing }) => vocabulary.invoicing[invoicing],
    Parts: ({ parts }) => format.list(Array.map(parts, (part) => vocabulary.projectPart[part])),
  });
};

/** What someone did, in the words of the reader. */
export const activityText = (words: LogWords, activity: Activity): string =>
  Activity.match(
    // The log keeps the name by which wsctl knows a processor.
    "gateway" in activity ? { ...activity, gateway: moduleName(activity.gateway, words.naming) } : activity,
    words.messages.activity(words.format, (value) => valueText(words, value)),
  );
