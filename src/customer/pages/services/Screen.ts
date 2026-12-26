/**
 * The screen of a machine, on which people type and point as if they sat before it. The browser connects to the provider
 * of the machine, and wsctl has no part in what goes over that.
 */
import { Effect, Queue, Redacted, Schema, Stream } from "effect";
import { Mount } from "effect/ui";

import { ConsoleAccess } from "#domain/Machines";

/** What becomes of the connection. */
export const Report = Schema.Literals(["connected", "refused", "ended"]);
export type Report = typeof Report.Type;

/** What VNC calls the two keys. */
const shift = { left: 0xffe1, right: 0xffe2 };

/** Shows the screen in an element, and presses Ctrl, Alt and Delete each time that the page asks for it once more. */
export const Screen = Mount.makeStream(
  "Screen",
  {
    args: {
      url: Schema.toType(ConsoleAccess.fields.url),
      password: Schema.toType(ConsoleAccess.fields.password),
      label: Schema.String,
      presses: Schema.Int,
    },
  },
  (node: HTMLDivElement, first, changes) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const { default: RFB } = yield* Effect.tryPromise({
          try: () => import("@novnc/novnc"),
          catch: () => "ended" as const,
        });
        const screen = yield* Effect.acquireRelease(
          Effect.try({
            try: () =>
              new RFB(node, Redacted.value(first.url), { credentials: { password: Redacted.value(first.password) } }),
            catch: () => "ended" as const,
          }),
          (opened) => Effect.sync(() => opened.disconnect()),
        );
        screen.scaleViewport = true;
        screen.focusOnClick = true;
        const canvas = node.querySelector("canvas");
        canvas?.setAttribute("aria-label", first.label);
        canvas?.setAttribute("role", "application");
        // All keys go to the machine, so there has to be one that leads out again for whoever has no mouse.
        const leaving = (event: KeyboardEvent) => {
          if (event.key !== "Escape" || !event.shiftKey) return;
          event.stopPropagation();
          event.preventDefault();
          // Shift has reached the machine already, which would not hear that it is let go.
          screen.sendKey(shift.left, "ShiftLeft", false);
          screen.sendKey(shift.right, "ShiftRight", false);
          screen.blur();
        };
        yield* Effect.acquireRelease(
          Effect.sync(() => node.addEventListener("keydown", leaving, { capture: true })),
          () => Effect.sync(() => node.removeEventListener("keydown", leaving, { capture: true })),
        );
        const told = Stream.callback<Report>((queue) =>
          Effect.sync(() => {
            screen.addEventListener("connect", () => {
              Queue.offerUnsafe(queue, "connected");
              screen.focus();
            });
            screen.addEventListener("securityfailure", () => Queue.offerUnsafe(queue, "refused"));
            screen.addEventListener("disconnect", () => Queue.offerUnsafe(queue, "ended"));
          }),
        );
        const pressed = changes.pipe(
          Stream.map(({ presses }) => presses),
          Stream.changes,
          Stream.filter((presses) => presses !== first.presses),
          Stream.tap(() => Effect.sync(() => screen.sendCtrlAltDel())),
          Stream.drain,
        );
        return Stream.merge(told, pressed);
      }).pipe(Effect.orElseSucceed((): Stream.Stream<Report> => Stream.make("ended"))),
    ),
);
