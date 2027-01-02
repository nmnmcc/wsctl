/** Something that the operator has paid: what it was for, where it is in the books, and the files of it. */
import { Array, Schema, Struct } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { LinkButton } from "#components/Button";
import * as Fields from "#components/Fields";
import { enclosing, Files, SomeEnclosures } from "#components/Files";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Lines } from "#components/Lines";
import { LoadedPage } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Detail, Figures, Part } from "#components/Record";
import { Day, Status } from "#components/Show";
import { ScanBadge } from "#components/Status";
import { Words } from "#components/Words";
import { ExpenseInput, type ExpenseView } from "#domain/Expenses";
import { ExpenseFileId, ExpenseId } from "#domain/Ids";
import { addressIn } from "#domain/Site";
import { moduleName } from "#localization/Cells";

import { addresses, commands } from "../../Client.ts";
import { History } from "../../History.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ExpenseFields } from "./ExpenseFields.ts";
import { GetExpense } from "./GetExpense.ts";
import { wayCalled } from "./MoneyFields.ts";

const of = { ...commands, group: "expenses" } as const;

class EditExpense extends UiHttpApi.CommandService<EditExpense>()("staff/EditExpense", { ...of, endpoint: "edit" }) {}
class RemoveExpense extends UiHttpApi.CommandService<RemoveExpense>()("staff/RemoveExpense", {
  ...of,
  endpoint: "remove",
}) {}
class AddFiles extends UiHttpApi.CommandService<AddFiles>()("staff/AddExpenseFiles", {
  ...of,
  endpoint: "addFiles",
  args: { params: Schema.Struct({ id: ExpenseId }), files: Files },
  request: ({ files, params }) => ({ params, payload: enclosing(files) }),
}) {}
class RemoveFile extends UiHttpApi.CommandService<RemoveFile>()("staff/RemoveExpenseFile", {
  ...of,
  endpoint: "removeFile",
}) {}

const EditForm = Form.about("ExpenseForm", ExpenseId, {
  input: ExpenseInput,
  command: EditExpense,
  args: (payload, id) => ({ params: { id }, payload }),
});
const FilesForm = Form.about("ExpenseFilesForm", ExpenseId, {
  input: Schema.Struct({ enclosures: SomeEnclosures }),
  command: AddFiles,
  args: ({ enclosures: { files } }, id) => ({ params: { id }, files }),
});
const RemoveButton = Action.make("RemoveExpenseButton", ExpenseId, {
  command: RemoveExpense,
  args: (id) => ({ params: { id } }),
  backTo: () => StaffRoute.Expenses.href(),
});
const RemoveFileButton = Action.make("RemoveExpenseFileButton", ExpenseFileId, {
  command: RemoveFile,
  args: (id) => ({ params: { id } }),
});

const Message = UiSchema.TaggedEnum({ Finished: {} });

const { Expense: address } = Router.navigable(StaffRoute);

export const Expense = Html.component({
  name: "Expense",
  props: Schema.Struct({ route: StaffRoute.subset(["Expense"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { expense: { query: GetExpense, args: ({ props: { route } }) => ({ params: route.params }) } },
})
  .make({
    init: () => null,
    update: {
      Finished: ($) => $.run(address.push({ params: $.props.route.params }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common, document } = messages;
      const { billing, catalog, projects, reports, setup } = texts;
      const own = billing.expenses;
      const { params, search } = h.props.route;
      const back = StaffRoute.Expense.href({ params });
      const mayChange = visit.may("billing.change");

      const files = ({ files: kept, id, isHanded, supplierInvoice }: ExpenseView) => {
        const all = [
          ...Array.map(supplierInvoice?.files ?? [], (file) => ({
            ...file,
            href: addresses.supplierInvoices.file({ params: { id: file.id } }),
            own: null,
          })),
          ...Array.map(kept, (file) => ({
            ...file,
            href: addresses.expenses.file({ params: { id: file.id } }),
            own: isHanded || !visit.may("billing.delete") ? null : file.id,
          })),
        ];
        return Part(
          h,
          {
            title: reports.books.files,
            more: Opening(h, {
              props: {
                label: projects.files.upload,
                look: "text",
                needs: "billing.change",
                href: StaffRoute.Expense.href({ params: { id }, search: { form: "files" } }),
              },
            }),
          },
          Array.isReadonlyArrayEmpty(all)
            ? h.p.class("faint").children(projects.files.empty)
            : Lines(
                h,
                reports.books.files,
                Array.map(all, ({ href, id: key, name, own: removable, scan, size }) => ({
                  key,
                  name,
                  href: scan._tag === "Passed" ? addressIn(visit.site, href) : undefined,
                  link: h.a.attrs({ rel: "external", download: name }),
                  end: h.div.class("row row-end").children(
                    scan._tag !== "Passed" && ScanBadge(h, words, scan._tag),
                    h.span.class("faint small").children(format.fileSize(size)),
                    removable !== null &&
                      RemoveFileButton(h, {
                        key,
                        props: {
                          subject: removable,
                          label: common.remove,
                          object: name,
                          icon: "delete",
                          isBare: true,
                          doubt: {
                            question: projects.files.removeQuestion(name),
                            consequence: projects.files.removeConsequence,
                          },
                        },
                      }),
                  ),
                })),
              ),
        );
      };

      const form = (expense: ExpenseView) => {
        const { amount, gateway, id, supplierInvoice, tax } = expense;
        return search.form === "edit"
          ? EditForm(h, {
              key: "edit",
              props: {
                subject: id,
                initial: {
                  ...Struct.pick(expense, ["paidOn", "supplier", "description", "reference", "account", "note"]),
                  currency: amount.currency.code,
                  amount: amount.amount,
                  tax: tax.amount,
                  gateway: wayCalled(words.naming, gateway),
                  supplierInvoiceId: supplierInvoice?.id ?? null,
                },
              },
              onEmit: { Sent: () => Message.Finished() },
              view: (one) => {
                const fields = Fields.of(h, words, one);
                return fields.form(
                  ExpenseFields(h, { texts, words }, fields, one.whole, visit.site.currencies),
                  fields.finish(common.save, back),
                );
              },
            })
          : search.form === "files"
            ? FilesForm(h, {
                key: "files",
                props: {
                  subject: id,
                  success: projects.files.kept,
                  initial: { enclosures: { files: [], limits: visit.site.files.downloads } },
                },
                onEmit: { Sent: () => Message.Finished() },
                view: (one) => {
                  const fields = Fields.of(h, words, one);
                  return fields.form(
                    fields.files(fields.cell("enclosures")),
                    fields.finish(projects.files.upload, back),
                  );
                },
              })
            : null;
      };

      return LoadedPage(h, words, h.queries.expense, (expense) => {
        const { account, amount, description, gateway, id, isHanded, note, paidOn, reference, supplier } = expense;
        const { supplierInvoice, tax } = expense;
        return Page(h, {
          props: { title: description },
          view: (page) =>
            h.div.class("as-is").children(
              Detail(
                h,
                {
                  title: page.title(h.h1),
                  state: isHanded && Status(h, "good", reports.books.states.handed),
                  actions: [
                    mayChange &&
                      !isHanded &&
                      LinkButton(h, {
                        label: common.edit,
                        href: StaffRoute.Expense.href({ params, search: { form: "edit" } }),
                      }),
                    mayChange &&
                      LinkButton(h, { label: own.again, href: StaffRoute.NewExpense.href({ search: { like: id } }) }),
                    visit.may("billing.delete") &&
                      !isHanded &&
                      RemoveButton(h, {
                        props: {
                          subject: id,
                          label: common.remove,
                          look: "bad",
                          doubt: { question: catalog.question(description), consequence: catalog.consequence },
                        },
                      }),
                  ],
                  figures: Figures(h, [
                    [billing.suppliers.supplier, supplier],
                    [document.amount, format.money(amount)],
                    [own.tax, tax.amount === 0 ? null : format.money(tax)],
                    [billing.money.days.out, Day(h, words, paidOn)],
                    [document.method, moduleName(gateway, words.naming)],
                    [own.reference, reference],
                    [setup.settings.books.account, account ?? setup.settings.books.expenses],
                    [
                      own.pays,
                      supplierInvoice === null
                        ? null
                        : h.a
                            .attr("href", StaffRoute.SupplierInvoices.href({ search: { id: supplierInvoice.id } }))
                            .children(supplierInvoice.number),
                    ],
                  ]),
                  aside: [
                    note !== "" && Part(h, { title: billing.internalNote }, h.p(note)),
                    History(h, { props: { kind: "Expense", id } }),
                  ],
                },
                files(expense),
              ),
              Front(h, {
                props: {
                  name: "form",
                  title: search.form === "edit" ? own.edit : search.form === "files" ? projects.files.upload : null,
                },
                slots: { form: form(expense) },
              }),
            ),
        });
      });
    },
  })
  .pipe(
    Component.provide([GetExpense.layer, EditExpense.layer, RemoveExpense.layer, AddFiles.layer, RemoveFile.layer]),
  );
