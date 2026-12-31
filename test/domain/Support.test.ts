import { assert, describe, it } from "@effect/vitest";
import { Effect, Option, Schema } from "effect";

import { mentionedIn } from "#domain/Mentions";
import {
  GuestLinksInput,
  MailFilterInput,
  NumberPattern,
  TicketNumber,
  taggedNumber,
  ticketTag,
  withoutTags,
} from "#domain/Support";

describe("The numbers of tickets", () => {
  it("are different each time, and short enough for a subject", () => {
    const isPattern = Schema.is(NumberPattern);
    for (const right of ["{{code}}", "{{year}}{{month}}{{day}}-{{number}}", "A{{number}}Z", "T-{{code}}"]) {
      assert.isTrue(isPattern(right), right);
    }
    for (const wrong of [
      "",
      "HELP",
      "{{year}}-{{month}}",
      "-{{number}}",
      "{{number}}-",
      "nr{{number}}",
      "{{number}",
      "{{week}}{{number}}",
      "{{year}}{{month}}{{day}}{{number}}{{code}}",
    ]) {
      assert.isFalse(isPattern(wrong), wrong);
    }
  });

  it("are found again in the subjects of mails", () => {
    const number = TicketNumber.make("HELP-2026-17");
    const subject = `Re: ${ticketTag(number)} No mail`;
    assert.deepStrictEqual(taggedNumber(subject), Option.some(number));
    assert.strictEqual(withoutTags(subject), "Re: No mail");
  });

  it.effect("may be typed in small letters by whoever asks for the link", () =>
    Effect.gen(function* () {
      const { number } = yield* Schema.decodeEffect(GuestLinksInput)({
        email: "grace@example.org",
        number: " help-17 ",
      });
      assert.strictEqual(number, TicketNumber.make("HELP-17"));
    }),
  );
});

describe("A note", () => {
  it("names people by their whole names, in any script and case", () => {
    const [ann, annLee, aoi] = [{ name: "Ann" }, { name: "Ann Lee" }, { name: "青木 葵" }];
    const people = [ann, annLee, aoi];
    assert.deepStrictEqual(mentionedIn("@Ann and @ann lee", people), [annLee, ann]);
    assert.deepStrictEqual(mentionedIn("確認お願いします。@青木 葵さん", people), [aoi]);
    assert.deepStrictEqual(mentionedIn("me@Ann.example, Ann", people), []);
  });
});

describe("A filter of mails", () => {
  it("compares each part of a mail only as it can be compared", () => {
    const isFilter = Schema.is(MailFilterInput);
    const is = (field: string, operator: string, value: string) =>
      isFilter({ field, operator, value, sparesCustomers: true });
    assert.isTrue(is("sender", "is", "spam@example.com"));
    assert.isFalse(is("sender", "is", "example.com"));
    assert.isTrue(is("sender", "domain", "example.com"));
    for (const wrong of ["@example.com", "spam@example.com", "example", "example..com"]) {
      assert.isFalse(is("sender", "domain", wrong), wrong);
    }
    assert.isTrue(is("sender", "begins", "noreply-"));
    assert.isTrue(is("subject", "is", "Winner"));
    assert.isFalse(is("subject", "domain", "example.com"));
    assert.isFalse(is("text", "is", "Winner"));
  });
});
