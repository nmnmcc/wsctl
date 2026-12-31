/** What a service consists of and what each part costs: the product with what was chosen for it, and its add-ons. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import { Part } from "#components/Record";
import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import type { ServiceCourse } from "#domain/ServiceCourse";
import type { ChosenOption, ServiceEntry, StaffServiceView } from "#domain/Services";
import { isOpenService } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { counted } from "#localization/Counted";

import { type Reader, ServiceLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { SetupBadge } from "../../States.ts";
import { optionsText } from "./Differences.ts";

interface Reads {
  readonly words: Wording;
  readonly texts: StaffTexts;
  readonly visit: Reader;
}

type Row = Pick<ServiceEntry, "cycle" | "id" | "product" | "quantity" | "recurring" | "status"> & {
  readonly options: ReadonlyArray<typeof ChosenOption.Type>;
};

export const ServiceContents = <M>(
  h: Html.H<M>,
  { texts, visit, words }: Reads,
  { addons, customer, cycle, failedSetup, id, options, parent, product, quantity, recurring, status }: StaffServiceView,
  { cost, included }: Pick<ServiceCourse, "cost" | "included">,
) => {
  const { sales, titles } = texts;
  const own = sales.service;
  const { format, messages, translate } = words;
  const { vocabulary } = messages;
  const itself: Row = { id, product, quantity, recurring, cycle, status, options };
  const rows: Array.NonEmptyReadonlyArray<Row> = [
    itself,
    ...Array.map(addons, (addon): Row => ({ ...addon, options: [] })),
  ];
  /** What was chosen for a part, and what its product has anyway, each with its name, as "yes" alone would say nothing. */
  const contentsOf = (row: Row): string =>
    format.list([
      ...Array.flatMap(included, (each) =>
        each.id === row.id
          ? Array.map(each.traits, ({ name, value }) => {
              const most = translate(value);
              return most === "" ? translate(name) : messages.common.about(translate(name), most);
            })
          : [],
      ),
      ...(Array.isReadonlyArrayNonEmpty(row.options) ? [optionsText(words, row)] : []),
    ]);
  const hasContents = Array.some(rows, (row) => contentsOf(row) !== "");
  return Part(
    h,
    {
      title: own.contents,
      more:
        parent === null &&
        isOpenService(status) &&
        visit.sees("NewService") &&
        h.a
          .attr("href", StaffRoute.NewService.href({ params: { id: customer.id }, search: { parent: id } }))
          .children(titles.NewAddon),
    },
    Table(h, words, {
      rows,
      key: (row) => row.id,
      columns: [
        {
          name: titles.Service,
          cell: (row) =>
            row.id === id
              ? counted(words, translate(row.product), row.quantity)
              : ServiceLink(h, words, visit, { ...row, domain: null }),
        },
        ...(hasContents ? [{ name: own.specification, cell: contentsOf }] : []),
        {
          name: sales.state,
          isShort: true,
          cell: (row) =>
            SetupBadge(h, words, texts, { status: row.status, hasFailed: row.id === id && failedSetup !== null }),
        },
        {
          name: vocabulary.cycle[cycle],
          isNumber: true,
          // An add-on may be billed as often as it likes.
          cell: (row) =>
            row.cycle === cycle
              ? format.money(row.recurring)
              : h.div(format.money(row.recurring), h.div.class("faint small").children(vocabulary.cycle[row.cycle])),
        },
      ],
      sums:
        cost === null
          ? []
          : [
              {
                label: cost.taxes.amount === 0 ? messages.document.total : own.totalWithTaxes(format.money(cost.taxes)),
                value: format.money(cost.total),
                isTotal: true,
              },
            ],
    }),
  );
};
