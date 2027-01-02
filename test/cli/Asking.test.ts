import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, type Cause, Effect, Option, Queue, Redacted, Ref, String, Terminal } from "effect";
import { TerminalCapabilities } from "effect/cli";

import * as Asking from "#cli/Asking";
import { NewPassword } from "#domain/Password";

const keyOf = (input: string, name = input): Terminal.UserInput => ({
  input: Option.some(input),
  key: { name, ctrl: false, meta: false, shift: false },
});

/** What a terminal shows once somebody has typed these lines into it, each with Enter, and what came of it. */
const typing = Effect.fnUntraced(function* <A, E, R>(lines: ReadonlyArray<string>, effect: Effect.Effect<A, E, R>) {
  const input = yield* Queue.unbounded<Terminal.UserInput, Cause.Done>();
  const shown = yield* Ref.make("");
  yield* Queue.offerAll(
    input,
    Array.flatMap(lines, (line) => [
      ...Array.map(Array.fromIterable(line), (sign) => keyOf(sign)),
      keyOf("\r", "enter"),
    ]),
  );
  // Whoever has nothing more to say leaves.
  yield* Queue.end(input);
  const show = (text: string) => Ref.update(shown, String.concat(text));
  const terminal = Terminal.make({
    columns: Effect.succeed(80),
    rows: Effect.succeed(24),
    size: Queue.unbounded<Terminal.Size, Cause.Done>(),
    readInput: Effect.succeed(input),
    readLine: Effect.never,
    display: show,
  });
  const result = yield* effect.pipe(
    Effect.provideService(Terminal.Terminal, terminal),
    Effect.provideService(TerminalCapabilities.TerminalCapabilities, {
      canColor: false,
      canAnimate: false,
      canPrompt: true,
    }),
  );
  return { result, shown: yield* Ref.get(shown) };
});

const password = Asking.secret(Option.none(), {
  message: "Password",
  schema: NewPassword,
  variable: "WSCTL_ADMIN_PASSWORD",
});

layer(NodeServices.layer)("A password that somebody types without seeing it", (test) => {
  test.effect("begins anew after one that was refused", () =>
    Effect.gen(function* () {
      const { result, shown } = yield* typing(["short", "correct horse battery", "correct horse battery"], password);
      assert.strictEqual(Redacted.value(result), "correct horse battery");
      assert.include(shown, "At least 12 characters");
      assert.notInclude(shown, "short");
    }),
  );

  test.effect("is asked for from the first again if the second differs", () =>
    Effect.gen(function* () {
      const { result, shown } = yield* typing(
        ["correct horse batter", "correct horse battery", "correct horse battery", "correct horse battery"],
        password,
      );
      assert.strictEqual(Redacted.value(result), "correct horse battery");
      assert.include(shown, "Not the same");
    }),
  );
});
