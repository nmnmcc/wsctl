import { assert, describe, it } from "@effect/vitest";
import { DateTime } from "effect";

import { Activity } from "#domain/Activity";
import { CalendarDate } from "#domain/CalendarDate";
import { hearing } from "#domain/Hearing";
import { ServiceId, TicketId, TodoId } from "#domain/Ids";
import type { OwnLanguage } from "#domain/Language";
import { LoggedValue } from "#domain/Logged";
import { ModuleName } from "#domain/Modules";
import { HostName } from "#domain/Text";
import { activityText } from "#localization/ActivityText";
import { catalogs } from "#localization/Catalogs";
import type { Naming } from "#localization/Cells";
import * as Words from "#localization/Words";

/** What a reader of a language is told of it. The operator speaks English. */
const toldIn = (language: OwnLanguage, activity: Activity, modules: Naming["modules"] = {}) => {
  const { find, format, messages, translate } = Words.make(
    { language, region: null, timeZone: null },
    { language: "en", timeZone: DateTime.zoneMakeOffset(0) },
    catalogs[language],
  );
  return activityText({ find, format, messages, naming: { modules, translate } }, activity);
};

const crm = { crm: { kind: "connector", label: { en: "CRM", ja: "顧客管理" } } } as const;

const { Day, Language: Spoken, Name, Priority, TicketStatus } = LoggedValue.cases;

describe("An entry of the log about a change", () => {
  it("says what was there before and is there now in the language of whoever reads it", () => {
    const profile = Activity.make({
      _tag: "ProfileChanged",
      changes: [{ field: "language", from: Spoken.make({ language: "en" }), to: Spoken.make({ language: "de" }) }],
    });
    assert.include(toldIn("en", profile), "English → German");
    assert.include(toldIn("ja", profile), "英語 → ドイツ語");
    assert.include(toldIn("pt-BR", profile), "inglês → alemão");
  });

  it("keeps the names that the operator has given, each in the languages that it has", () => {
    const { status, urgent } = {
      status: TicketStatus.make({ status: "open", name: {} }),
      urgent: Priority.make({ priority: "high" }),
    };
    const ticket = Activity.make({
      _tag: "TicketEdited",
      ticketId: TicketId.make("0192f0c1-2b3c-7d4e-8f5a-6b7c8d9e0f1a"),
      ticket: "ABCD2345",
      departmentId: null,
      changes: [
        { field: "department", from: null, to: Name.make({ name: { en: "Technical help", de: "Technik" } }) },
        { field: "status", from: null, to: status },
        { field: "priority", from: null, to: urgent },
      ],
    });
    const inGerman = toldIn("de", ticket);
    assert.include(inGerman, "Technik");
    assert.include(inGerman, "Hoch");
    // Nobody has written it in French, so it is said as the operator says it.
    assert.include(toldIn("fr", ticket), "Technical help");
    assert.include(toldIn("fr", ticket), catalogs.fr.vocabulary.ticketStatus.open);
  });

  it("names whoever could not be told of an event as staff know them", () => {
    const subject = hearing(ModuleName.make("crm"), "InvoicePaid");
    const retried = Activity.make({ _tag: "JobRetried", task: "hear", subject, matter: null });
    assert.include(toldIn("en", retried, crm), "(CRM)");
    assert.include(toldIn("ja", retried, crm), "顧客管理");
    // It may be gone since.
    assert.include(toldIn("en", retried), "(crm)");
    // What another job is about can have such a name as well.
    const charged = Activity.make({ _tag: "JobRetried", task: "charge", subject, matter: null });
    assert.include(toldIn("en", charged, crm), "crm InvoicePaid");
  });

  it("names what wsctl left to the staff as its reader does", () => {
    const left = Activity.make({
      _tag: "TodoAdded",
      todoId: TodoId.make("0192f0c1-2b3c-7d4e-8f5a-6b7c8d9e0f1a"),
      todo: "xn--tchter-wxa.de",
      left: { work: "register", domain: HostName.make("xn--tchter-wxa.de") },
      about: null,
    });
    assert.include(toldIn("en", left), "Register töchter.de");
    assert.include(toldIn("de", left), "töchter.de registrieren");
    assert.include(toldIn("zh-Hans", left), "注册 töchter.de");
    const ofService = Activity.make({
      _tag: "TodoDone",
      todoId: TodoId.make("0192f0c1-2b3c-7d4e-8f5a-6b7c8d9e0f1a"),
      todo: "Server 1",
      left: { work: "suspend", service: "Server 1" },
      about: null,
    });
    assert.include(toldIn("en", ofService), "Suspend Server 1");
    assert.include(toldIn("fr", ofService), "À suspendre\u202f: Server 1");
  });

  it("writes days as its reader does", () => {
    const service = Activity.make({
      _tag: "ServiceEdited",
      serviceId: ServiceId.make("0192f0c1-2b3c-7d4e-8f5a-6b7c8d9e0f1a"),
      service: "aoi.example",
      changes: [{ field: "nextDue", from: null, to: Day.make({ day: CalendarDate.make("2026-03-01") }) }],
    });
    assert.include(toldIn("de", service), "01.03.2026");
  });
});
