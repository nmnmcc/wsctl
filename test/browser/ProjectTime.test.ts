/** The time that was worked on a project: some of it is ticked, billed and deleted at once. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Schema } from "effect";

import { ProjectView, stateOfTime, type TimeEntryView } from "#domain/Projects";

import { asked, cutOff, listenTo, narrow, obstacles, opened, wide } from "./person.ts";
import { at, firstOf, Office, services } from "./walk.ts";

const minutesOf = ({ span }: TimeEntryView) => (span._tag === "Day" ? span.minutes : null);

layer(services, { timeout: "2 minutes", excludeTestServices: true })("The time of a project", (it) => {
  it.effect("is billed and deleted as it is ticked, except for what was billed already", () =>
    Effect.gen(function* () {
      const office = yield* Office;
      const { id } = yield* firstOf(office, "projects?search=Umzug");
      const project = Effect.gen(function* () {
        const response = yield* asked(() => office.request.get(at(`/api/staff/projects/${id}`)));
        return yield* Schema.decodeUnknownEffect(Schema.toCodecJson(ProjectView))(yield* asked(() => response.json()));
      });
      const { tasks, time } = yield* project;
      const [first] = time;
      const day = first?.span._tag === "Day" ? first.span.day : null;
      const enter = (note: string, minutes: number, task: number) =>
        asked(() =>
          office.request.post(at(`/api/staff/projects/${id}/time`), {
            headers: { "sec-fetch-site": "same-origin" },
            data: {
              adminId: first?.admin?.id,
              taskId: tasks[task]?.id,
              span: { _tag: "Day", day, minutes },
              note,
              isCharged: true,
            },
          }),
        );
      yield* enter("Moved the mails", 60, 0);
      yield* enter("Moved the shop", 30, 0);
      yield* enter("Entered by mistake", 15, 1);

      const page = yield* opened(office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at(`/admin/projects/${id}/time`), { waitUntil: "networkidle" }));
      const main = page.locator("main");
      const line = (note: string) => main.getByRole("row").filter({ hasText: note });
      const box = (note: string) => line(note).getByRole("checkbox");
      const bar = main.locator(".chosen");
      const front = page.locator("dialog[open]");

      // Only what is ticked is billed, though more of the same task waits.
      yield* asked(() => box("Moved the mails").check());
      yield* asked(() => box("Moved the shop").check());
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => bar.getByRole("link", { name: "Bill" }).click());
      yield* asked(() => front.getByRole("row").filter({ hasText: "1:30" }).waitFor());
      yield* asked(() => front.getByRole("textbox", { name: /^Rate per hour/u }).fill("50"));
      yield* asked(() => front.getByRole("button", { name: /^Bill €/u }).click());
      yield* asked(() => front.waitFor({ state: "detached" }));
      yield* asked(() => bar.waitFor({ state: "detached" }));
      yield* asked(() => line("Moved the mails").getByText("Billed", { exact: true }).waitFor());
      assert.isTrue(yield* asked(() => box("Moved the mails").isDisabled()));

      yield* asked(() => page.setViewportSize(narrow));
      yield* asked(() => box("Entered by mistake").check());
      assert.deepStrictEqual(yield* cutOff(page), []);
      yield* asked(() => bar.getByRole("button", { name: "Delete" }).click());
      yield* asked(() => page.getByText("Delete 1 entry").waitFor());
      yield* asked(() => page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click());
      yield* asked(() => main.getByText("Entered by mistake").waitFor({ state: "detached" }));

      assert.sameDeepMembers(
        Array.map((yield* project).time, (entry) => [minutesOf(entry), stateOfTime(entry)]),
        [
          [105, "unbilled"],
          [60, "billed"],
          [30, "billed"],
        ],
      );
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );
});
