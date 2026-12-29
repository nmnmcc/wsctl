/**
 * Open Exchange Rates, a service that puts together the rates of about 170 currencies.
 *
 * @see https://docs.openexchangerates.org/reference/latest-json
 */
import { Domain, Failure, Http, RateSource, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Effect, HashMap, Option, Record, Redacted, Schema } from "effect";
import { HttpClientRequest } from "effect/http";

const latest = "https://openexchangerates.org/api/latest.json?prettyprint=false";

/** What one dollar is in each currency. The moment is told in seconds. */
const Latest = Schema.Struct({
  timestamp: Schema.Int,
  rates: Schema.Record(Schema.String, Schema.Finite.check(Schema.isGreaterThan(0))),
});

const Problem = Schema.Struct({ message: Schema.String, description: Schema.optionalKey(Schema.String) });

const explained = Effect.fnUntraced(function* (answer: Http.Answer) {
  const { description, message } = yield* Http.json(Problem)(answer);
  const detail = description === undefined ? message : `${message}: ${description}`;
  // The requests of a month can be used up, and come again.
  return yield* answer.status === 429 || answer.status >= 500 ? Failure.unreachable(detail) : Failure.refused(detail);
});

export const openExchangeRates = RateSource.make({
  settings: Schema.Struct({ appId: Setting.Secret }),
  open: ({ appId }) =>
    Effect.map(Http.Http, ({ verifying: client }) => ({
      latest: Effect.gen(function* () {
        const request = HttpClientRequest.setHeader(
          HttpClientRequest.get(latest),
          "Authorization",
          `Token ${Redacted.value(appId)}`,
        );
        const answer = yield* Http.exchange(client, request);
        if (!Http.isSuccess(answer)) return yield* explained(answer);
        const { rates, timestamp } = yield* Http.json(Latest)(answer);
        return {
          day: Domain.CalendarDate.make(DateTime.formatIsoDateUtc(DateTime.makeUnsafe(timestamp * 1000))),
          rates: HashMap.fromIterable(
            Array.getSomes(
              Array.map(Record.toEntries(rates), ([code, rate]) =>
                Option.map(Schema.decodeOption(Domain.CurrencyCode)(code), (currency) => [currency, rate] as const),
              ),
            ),
          ),
        };
      }),
    })),
});
