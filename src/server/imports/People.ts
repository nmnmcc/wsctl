/** The customers of an import with their contacts, and those who sign in to their accounts. */
import { Array, Effect, Function, Number, Option, pipe, Record, Result, Schema, String } from "effect";
import { SecureRandom } from "effect/crypto";

import { CustomerNumber } from "#domain/Accounts";
import type { Address } from "#domain/Address";
import * as Amount from "#domain/Amount";
import { allRights, completed, sets } from "#domain/ContactRights";
import { ContactId, CustomerId, UserId } from "#domain/Ids";
import type { ImportFault, ImportRemark, RowOf } from "#domain/Imports";
import { dialledIn, Phone } from "#domain/Phone";
import { Terms } from "#domain/Terms";
import type { CountryCode, Email } from "#domain/Text";
import { type ContactPermission, NamedSet } from "#domain/Vocabulary";

import { Database } from "../database/Database.ts";
import type * as tables from "../database/schema/index.ts";
import * as Logins from "../Logins.ts";
import { Office } from "../Operation.ts";
import { located, type Placed } from "../Places.ts";
import { isUsable } from "../security/Passwords.ts";
import type { Brought } from "./Catalogue.ts";
import { type Ground, pair } from "./Ground.ts";
import type { Filled } from "./Inquiries.ts";
import {
  all,
  cameBefore,
  type Candidate,
  candidates,
  finder,
  type Fit,
  type Judged,
  judging,
  noonOf,
  pass,
  repeats,
  unless,
  wherePossible,
  withoutWhole,
} from "./Passing.ts";
import { readIn, type Tables } from "./Reading.ts";

type NewUser = typeof tables.users.$inferInsert & { readonly id: UserId };
type NewCustomer = typeof tables.customers.$inferInsert & { readonly id: CustomerId };
type NewContact = typeof tables.contacts.$inferInsert & { readonly id: ContactId };

/** A customer, as far as what belongs to them has to know. */
export type Owner = Pick<
  typeof tables.customers.$inferSelect,
  "address" | "company" | "currency" | "id" | "language" | "name" | "ownerId" | "phone" | "taxId"
> & { readonly email: string; readonly decimals: number };

/** Somebody who signs in to an account that comes. */
type SigningIn = Omit<NewUser, "passwordSince">;

/** A customer who comes. */
interface Customer {
  readonly owner: Owner;
  /** The account and whoever owns it. Nothing if both are here already. */
  readonly added: { readonly customer: NewCustomer; readonly owner: SigningIn } | null;
  readonly credit: Amount.Amount;
  readonly notes: string | undefined;
  readonly filled: ReadonlyArray<Filled>;
}

type Account = typeof tables.customers.$inferSelect & { readonly email: string };

/** The amount that a column says, in the currency of a customer. Without any, it is nothing. */
export const amountIn =
  ({ must }: Pick<ReturnType<typeof judging>, "must">, decimals: number) =>
  (column: string, text = "0"): Judged<Amount.Amount> =>
    must(
      column,
      // A number it is already, as the column says, so that only the decimals of the currency are left.
      Result.fromOption(Amount.parse(text, decimals), (): ImportFault => ({
        _tag: "Field",
        problem: { _tag: "TooPrecise", most: decimals },
        value: text,
      })),
    );

/** The price that a column says, which is not below nothing. */
export const priceIn =
  (line: Pick<ReturnType<typeof judging>, "must" | "problem">, decimals: number) =>
  (column: string, text?: string): Judged<Amount.Amount> =>
    Result.filterOrFail(
      amountIn(line, decimals)(column, text),
      (amount) => amount >= 0,
      () => [line.problem(column, { _tag: "Field", problem: { _tag: "TooSmall", least: 0 }, value: text ?? "" })],
    );

type Written = Partial<
  Pick<
    RowOf<"contacts">,
    "address1" | "address2" | "address3" | "area" | "city" | "country" | "district" | "phone" | "postcode"
  >
>;

/** The address that a line says. One that no letter can be sent to is none. */
export const addressOf = (row: Written): Fit<Placed<Address> | null> => {
  const { address1, address2, address3, area = "", city = "", country, district = "", postcode = "" } = row;
  const lines = Array.filter([address1, address2, address3], (line) => line !== undefined);
  if (country === undefined || !Array.isReadonlyArrayNonEmpty(lines)) {
    const isTold = country !== undefined || lines.length > 0 || String.isNonEmpty(city + area + district + postcode);
    return { value: null, remarks: isTold ? [{ _tag: "NoAddress" }] : [] };
  }
  const value = located({ country, area, locality: city, district, postcode, sortingCode: "", lines });
  const isLost = String.isNonEmpty(area) && String.isEmpty(value.area);
  return { value, remarks: isLost ? [{ _tag: "LeftOut", column: "area" }] : [] };
};

const phoneOf = ({ country, phone }: { readonly country?: CountryCode; readonly phone?: string }) =>
  wherePossible("phone", phone, (text) => Schema.decodeOption(Phone)(dialledIn(country, text)));

/** The names of the way to pay that somebody likes, if there is such a way here. */
export const gatewayOf = ({ catalog }: Pick<Ground, "catalog">, name: string | undefined) =>
  wherePossible("gateway", name, (text) => Result.getSuccess(catalog.gateway(text)));

/** What stood there for a customer, if it is written as a number is here. */
const numberIn = (id: string) =>
  Option.filter(Option.filter(Number.parse(id), Schema.is(CustomerNumber)), (number) => `${number}` === id);

/** Customers go on with the number that they had, unless somebody has it already. */
const freeNumbers = Effect.fnUntraced(function* (ids: ReadonlyArray<string>) {
  const { read } = yield* Database;
  const asked = Array.getSomes(
    Array.map(Array.dedupe(ids), (id) => Option.map(numberIn(id), (number) => [id, number] as const)),
  );
  const taken = yield* read.query.customers.findMany({
    columns: { number: true },
    where: { number: { in: Array.map(asked, ([, number]) => number) } },
  });
  return new Map(Array.filter(asked, ([, number]) => !Array.some(taken, (one) => one.number === number)));
});

/** Those who sign in to the accounts that come. Who gets into several of them is one person. */
const persons = Effect.fnUntraced(function* ({ people }: Ground, files: Tables) {
  const { now } = yield* Office;
  const random = yield* SecureRandom.SecureRandom;
  const named = [
    ...Array.map(readIn(files.customers), ({ email, ownerEmail = email, passwordHash }) => ({
      email: ownerEmail,
      passwordHash,
    })),
    ...readIn(files.contacts),
  ];
  const hashes = Array.dedupe(
    Array.filterMap(named, ({ passwordHash }) => Result.fromNullishOr(passwordHash, Function.constVoid)),
  );
  const usable = new Set(yield* Effect.filter(hashes, isUsable));
  const newIds = new Map(
    yield* Effect.forEach(Array.dedupe(Array.map(named, ({ email }) => email)), (email) =>
      Effect.map(random.uuidV7(), (id) => [email, UserId.make(id)] as const),
    ),
  );
  return {
    /**
     * Whose address it is, here or from now on. It is nobody's if somebody has it here who has not shown that it is theirs:
     * anybody could have signed up with the address of a customer, and would get the account.
     */
    idOf: (email: Email): UserId | undefined => {
      const person = people.get(email);
      return person === undefined ? newIds.get(email) : person.isTheirs ? person.id : undefined;
    },
    /** What they sign in with, unless they have a password here or nobody can check this one. */
    passwordOf: (email: Email, passwordHash: string | undefined) =>
      wherePossible("passwordHash", passwordHash, (hash) =>
        Option.liftPredicate(hash, (one) => !people.has(email) && usable.has(one)),
      ),
    /** Those of them who are nobody here yet. */
    newAmong: (signingIn: ReadonlyArray<SigningIn>): ReadonlyArray<NewUser> =>
      pipe(
        signingIn,
        Array.filter(({ email }) => !people.has(email)),
        Array.groupBy(({ email }) => email),
        Record.values,
        // Whoever gets into several accounts signs in with the first password that is told of them.
        Array.map((own) => ({
          ...Array.headNonEmpty(own),
          // Nobody tells since when it was theirs there.
          ...Option.match(
            Array.head(Array.getSomes(Array.map(own, ({ passwordHash }) => Option.fromNullishOr(passwordHash)))),
            {
              onNone: () => Logins.withoutPassword,
              onSome: (passwordHash) => ({ passwordHash, passwordSince: now }),
            },
          ),
        })),
      ),
  };
});
type Persons = Effect.Success<ReturnType<typeof persons>>;

/** The customers, each with whoever owns the account. */
const customersIn = Effect.fnUntraced(function* (
  ground: Ground,
  files: Tables,
  { asked }: Brought,
  { idOf, passwordOf }: Persons,
) {
  const { now, settings, today } = yield* Office;
  const { catalog, met, same } = ground;
  const rows = readIn(files.customers);
  /** The numbers that customers had there, as far as nobody has them here. */
  const numbers = yield* freeNumbers(Array.map(rows, ({ id }) => id));
  const ownCurrency = yield* Effect.orDie(Effect.fromOption(catalog.ownCurrency));

  /** What was filled in for a customer in the fields that every customer has. */
  const filledIn = (id: string) => asked.filled("customers", id, ({ of }) => of === "customers");

  /** What somebody has there goes to the account that is theirs here, which stays as it is. */
  const join = (record: RowOf<"customers">, { row }: Candidate<"customers">, account: Account) => {
    const line = judging("customers", row.line);
    return pipe(
      line.must("currency", catalog.currency(record.currency ?? ownCurrency.code)),
      Result.filterOrFail(
        ({ code }) => code === account.currency,
        () => [line.problem("currency", { _tag: "Rule", rule: "accounts_currency_differs" })],
      ),
      Result.flatMap(({ decimals }) =>
        Result.map(
          all({ credit: priceIn(line, decimals)("credit", record.credit), filled: filledIn(record.id) }),
          ({ credit, filled }): Fit<Customer> => ({
            value: { owner: { ...account, decimals }, added: null, credit, notes: record.notes, filled },
            remarks: [{ _tag: "Joined" }],
          }),
        ),
      ),
    );
  };

  const judge = (record: RowOf<"customers">, candidate: Candidate<"customers">): Judged<Fit<Customer>> => {
    const { id, recordId, row } = candidate;
    const account = same.get(id);
    if (account !== undefined) return join(record, candidate, account);
    const line = judging("customers", row.line);
    const { email, ownerEmail = email } = record;
    const ownerId = idOf(ownerEmail);
    // Whose address it is and whose account then say the same of the same column.
    const isSaid = ownerId === undefined && record.ownerEmail === undefined;
    const password = passwordOf(ownerEmail, record.passwordHash);
    const address = addressOf(record);
    const phone = phoneOf(record);
    const gateway = gatewayOf(ground, record.gateway);
    return pipe(
      all({
        currency: line.must("currency", catalog.currency(record.currency ?? ownCurrency.code)),
        group: line.may("group", record.group, catalog.group),
        isFree: unless(met.has(id) && !isSaid, () => line.problem("email", { _tag: "Taken", value: email })),
        ownerId: Result.fromNullishOr(ownerId, () => [
          line.problem(record.ownerEmail === undefined ? "email" : "ownerEmail", { _tag: "Taken", value: ownerEmail }),
        ]),
        filled: filledIn(id),
      }),
      Result.flatMap(({ currency, filled, group, ownerId: owner }) =>
        Result.map(priceIn(line, currency.decimals)("credit", record.credit), (credit) => {
          const customer = {
            id: CustomerId.make(recordId),
            ...(numbers.has(id) ? { number: numbers.get(id) } : {}),
            ownerId: owner,
            groupId: group?.id ?? null,
            currency: currency.code,
            status: record.status ?? "active",
            // When an account closed there is not told, nor why.
            closing:
              record.status === "closed" ? { closesOn: today, erasesOn: null, cause: "other", isMailed: false } : null,
            email,
            name: record.name,
            reading: record.reading ?? "",
            company: record.company ?? "",
            address: address.value,
            phone: phone.value,
            taxId: record.taxId ?? "",
            language: record.language ?? settings.language,
            ...Record.map(Terms.fields, (_, term) => record[term] ?? false),
            marketing: record.marketing === true ? "all" : "none",
            gateway: gateway.value,
            createdAt: record.registeredOn === undefined ? now : noonOf(record.registeredOn),
          } satisfies NewCustomer;
          const user: SigningIn = {
            id: owner,
            email: ownerEmail,
            name: record.ownerName ?? record.name,
            language: customer.language,
            passwordHash: password.value,
            verifiedAt: record.verified === true ? now : null,
            createdAt: customer.createdAt,
          };
          return {
            value: {
              owner: { ...customer, decimals: currency.decimals },
              added: { customer, owner: user },
              credit,
              notes: record.notes,
              filled,
            },
            remarks: [...address.remarks, ...phone.remarks, ...gateway.remarks, ...password.remarks],
          } satisfies Fit<Customer>;
        }),
      ),
    );
  };

  const parts = [asked.parts.customers];
  const given = yield* candidates(ground, "customers", files.customers, ({ registeredOn = "" }) => registeredOn, parts);
  const passed = pass("customers", given, judge);
  const find = finder(
    ground,
    "customers",
    passed,
    ({ owner }): Owner => owner,
    ({ customerId }) => ownerIn(ground, customerId),
  );
  const lost = withoutWhole("customers", cameBefore(ground, "customers"), files.customers, parts);
  return { ...passed, entries: [...passed.entries, ...lost], find };
});
export type Customers = Effect.Success<ReturnType<typeof customersIn>>;

/** A customer that is here since an import before, unless the account was erased. */
const ownerIn = ({ catalog, customers: here }: Ground, id: CustomerId | null): Owner | undefined => {
  const customer = id === null ? undefined : here.get(id);
  const currency = customer === undefined ? undefined : Result.getOrUndefined(catalog.currency(customer.currency));
  return customer === undefined || customer.email === null || currency === undefined
    ? undefined
    : { ...customer, email: customer.email, decimals: currency.decimals };
};

/** What somebody may do for whom the files say that, one by one or all that goes together. */
const permissionsOf = ({ permissions = [] }: RowOf<"contacts">): ReadonlyArray<ContactPermission> =>
  completed(Array.flatMap(permissions, (name) => (isNamedSet(name) ? sets[name] : [name])));
const isNamedSet = Schema.is(NamedSet);

/** The contacts. They get copies of mails, and those who may do something in the account sign in to it. */
const contactsIn = Effect.fnUntraced(function* (
  ground: Ground,
  files: Tables,
  owners: Customers,
  { idOf, passwordOf }: Persons,
) {
  const { now } = yield* Office;
  const { contacts: taken } = ground.taken;
  const here = new Set(Array.map(taken, ({ customerId, email }) => pair(customerId, email)));
  const members = new Set(
    Array.flatMap(taken, ({ customerId, userId }) => (userId === null ? [] : [pair(customerId, userId)])),
  );
  const isRepeated = repeats(readIn(files.contacts), ({ customer, email }) => pair(customer, email));
  const given = yield* candidates(ground, "contacts", files.contacts, () => "");
  return pass("contacts", given, (record, { recordId, row }) => {
    const { must, problem } = judging("contacts", row.line);
    const { email } = record;
    const address = addressOf(record);
    const phone = phoneOf(record);
    const password = passwordOf(email, record.passwordHash);
    return Result.flatMap(must("customer", owners.find(record.customer)), (owner) => {
      const permissions = permissionsOf(record);
      const userId = idOf(email);
      // Whoever owns the account may do everything there.
      const isOwner = userId !== undefined && userId === owner.ownerId;
      const isMember = Array.isReadonlyArrayNonEmpty(permissions) && !isOwner;
      const isKnown = here.has(pair(owner.id, email)) || (userId !== undefined && members.has(pair(owner.id, userId)));
      const language = record.language ?? owner.language;
      return Result.map(
        all({
          isOnce: unless(isRepeated(record), () => problem("email", { _tag: "Twice", value: email })),
          isFree: unless(isKnown || (isMember && userId === undefined), () =>
            problem("email", { _tag: "Taken", value: email }),
          ),
        }),
        () => ({
          value: {
            contact: {
              id: ContactId.make(recordId),
              customerId: owner.id,
              email,
              name: record.name,
              company: record.company ?? "",
              address: address.value,
              phone: phone.value,
              language,
              copies: record.copies ?? [],
              createdAt: now,
              ...(isMember && userId !== undefined
                ? { rights: { ...allRights, permissions }, userId, joinedAt: now }
                : { rights: null }),
            } satisfies NewContact,
            person:
              isMember && userId !== undefined
                ? ({
                    id: userId,
                    email,
                    name: record.name,
                    language,
                    passwordHash: password.value,
                    verifiedAt: record.verified === true ? now : null,
                    createdAt: now,
                  } satisfies SigningIn)
                : null,
          },
          remarks: [
            ...address.remarks,
            ...phone.remarks,
            ...(isMember ? password.remarks : []),
            ...(isOwner && permissions.length > 0
              ? [{ _tag: "LeftOut", column: "permissions" } satisfies ImportRemark]
              : []),
          ],
        }),
      );
    });
  });
});
export type Contacts = Effect.Success<ReturnType<typeof contactsIn>>;

/** The customers of an import with their contacts, and those who sign in for the first time with them. */
export const people = Effect.fn("People.people")(function* (ground: Ground, files: Tables, brought: Brought) {
  const known = yield* persons(ground, files);
  const customers = yield* customersIn(ground, files, brought, known);
  const contacts = yield* contactsIn(ground, files, customers, known);
  const users = known.newAmong([
    ...Array.flatMap(customers.coming, ({ value: { added } }) => (added === null ? [] : [added.owner])),
    ...Array.flatMap(contacts.coming, ({ value: { person } }) => Array.fromNullishOr(person)),
  ]);
  return { customers, contacts, users };
});
export type Users = Effect.Success<ReturnType<typeof people>>["users"];
