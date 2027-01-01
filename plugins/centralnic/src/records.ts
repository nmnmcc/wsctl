/** The records of a zone at CentralNic, which are lines as in the files of name servers. */
import { Failure, Registrar } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, pipe, Schema, String } from "effect";

const isLine = /^(\S+)\s+(?:(\d+)\s+)?(?:IN\s+)?([A-Z]+)\s+(.+)$/i;

/** How long a text in one record may be. A longer one is told in parts. */
const mostInPart = 255;

/** The name before the domain. It is written in full, or as it is here. */
const hostIn = (domain: Registrar.HostName, name: string): string => {
  const whole = pipe(String.toLowerCase(name), String.replace(/\.$/, ""));
  return whole === domain
    ? "@"
    : String.endsWith(`.${domain}`)(whole)
      ? String.slice(0, -domain.length - 1)(whole)
      : whole;
};

/** A text in quotes, or several parts of one. One with other quotes in it is not understood. */
const textIn = (data: string): string | undefined =>
  /^"[^"\\]*"(?:\s*"[^"\\]*")*$/.test(data)
    ? pipe(
        Array.fromIterable(String.matchAll(/"([^"]*)"/g)(data)),
        Array.map(([, part = ""]) => part),
        Array.join(""),
      )
    : undefined;

const certificateIn = (data: string) => {
  const [, flag = "", rule = "", value = ""] = /^(\d+)\s+(\S+)\s+"?(.*?)"?$/.exec(data) ?? [];
  return Registrar.certificateRule(flag, rule, value);
};

const numbersIn = (kind: string, data: string) => {
  const parts = String.split(/\s+/)(data);
  const [priority, weight, port] = Array.map(parts, Number);
  return kind === "SRV" ? { priority, weight, port } : kind === "MX" ? { priority } : {};
};

/** What wsctl makes of a line, if it knows its kind. */
export const recordIn =
  (domain: Registrar.HostName) =>
  (line: string): Option.Option<Registrar.ZoneRecord> =>
    Option.flatMap(Option.fromNullishOr(isLine.exec(line)), ([, name = "", ttl, type = "", data = ""]) => {
      const kind = String.toUpperCase(type);
      const target = pipe(
        String.split(/\s+/)(data),
        Array.last,
        Option.getOrElse(() => ""),
      );
      return Schema.decodeUnknownOption(Registrar.ZoneRecord)({
        _tag: kind,
        host: hostIn(domain, name),
        ttl: ttl === undefined ? undefined : Number(ttl),
        address: data,
        target: String.replace(/\.$/, "")(target),
        text: textIn(data),
        ...numbersIn(kind, data),
        ...(kind === "CAA" ? certificateIn(data) : {}),
      });
    });

const inParts = (text: string): string =>
  pipe(
    Array.chunksOf(Array.fromIterable(text), mostInPart),
    Array.map((part) => `"${Array.join(part, "")}"`),
    Array.join(" "),
  );

/** A record as a line. Those that lead on to the web are none. */
export const lineOf = (record: Registrar.ZoneRecord): Effect.Effect<Option.Option<string>, Failure.ModuleError> => {
  const line = (data: string) => Effect.succeedSome(`${record.host} ${record.ttl} IN ${record._tag} ${data}`);
  return Registrar.ZoneRecord.match(record, {
    A: ({ address }) => line(address),
    AAAA: ({ address }) => line(address),
    CNAME: ({ target }) => line(`${target}.`),
    MX: ({ priority, target }) => line(`${priority} ${target}.`),
    TXT: ({ text }) =>
      /["\\]/.test(text)
        ? Failure.unsupported("CentralNic cannot be told of a text with quotation marks or backslashes.")
        : line(inParts(text)),
    SRV: ({ port, priority, target, weight }) => line(`${priority} ${weight} ${port} ${target}.`),
    CAA: ({ isCritical, rule, value }) => line(`${Registrar.flagOf(isCritical)} ${rule} "${value}"`),
    NS: ({ target }) => line(`${target}.`),
    Redirect: () => Effect.succeedNone,
    Frame: () => Effect.succeedNone,
  });
};
