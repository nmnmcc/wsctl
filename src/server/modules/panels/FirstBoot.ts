/** What cloud-init does on a machine that starts for the first time. */
import { Array, Effect, Schema } from "effect";

import type { Account } from "../Panel.ts";
import { hash } from "./ShadowPasswords.ts";

const Command = Schema.fromJsonString(Schema.Array(Schema.String));

/** Runs a script of the shell with an argument, which the shell does not read as a part of it. */
const running = (script: string, argument = "") =>
  Schema.encodeEffect(Command)(["sh", "-c", script, "wsctl", argument]);

/**
 * Has cloud-init give root its password and the key of the customer, for a provider who takes neither, and then run
 * scripts of the shell. Such a provider keeps what cloud-init is told, and tells it to every program on the machine that
 * asks. So this has only a hash of the password.
 */
export const firstBoot = (
  { password, sshKey }: Pick<Account, "password" | "sshKey">,
  scripts: ReadonlyArray<string> = [],
) =>
  Effect.gen(function* () {
    const commands = [
      yield* running(`printf 'root:%s\\n' "$1" | chpasswd -e`, yield* hash(password)),
      ...(sshKey === null
        ? []
        : [yield* running(`mkdir -p -m 700 /root/.ssh && printf '%s\\n' "$1" >> /root/.ssh/authorized_keys`, sshKey)]),
      ...(yield* Effect.forEach(scripts, (script) => running(script))),
    ];
    return `#cloud-config\nruncmd:\n${Array.join(
      Array.map(commands, (command) => `- ${command}\n`),
      "",
    )}`;
  }).pipe(Effect.orDie);
