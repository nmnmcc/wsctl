/** With what somebody new signs in from then on, in words. A service has a name of its own. */
import { FirstWay } from "#domain/Sessions";
import type { SignInWay } from "#domain/Vocabulary";

export const firstWay = (way: FirstWay, ways: Readonly<Record<SignInWay, string>>): string =>
  FirstWay.match(way, {
    Password: () => ways.password,
    Passkey: () => ways.passkey,
    Mail: () => ways.mail,
    Service: ({ name }) => name,
  });
