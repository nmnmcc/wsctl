/** What panels write in texts that may also hold nothing, or something that people typed there by hand. */
import { Array, Number, Option, pipe, Predicate, Schema } from "effect";

import { CalendarDate } from "#domain/CalendarDate";
import { ServiceId } from "#domain/Ids";
import { Email, HostName } from "#domain/Text";

/** Reads a text as something, and gives nothing if it is none. */
const reading = <A>(schema: Schema.Codec<A, string>) => {
  const read = Schema.decodeOption(schema);
  return (text: string): A | null => Option.getOrNull(read(text));
};

export const hostIn = reading(HostName);
export const emailIn = reading(Email);
export const dayIn = reading(CalendarDate);
/** The service whose mark something has. */
export const serviceIn = reading(ServiceId);

const sizeIn = (megabytes: number): string =>
  megabytes < 1024 ? `${Math.round(megabytes)} MB` : `${Number.round(megabytes / 1024, 1)} GB`;

/**
 * What tells a machine without a plan from others, as staff take over those of one size together. What is not known, or
 * has no limit, is left out.
 */
export const sizeOf = ({
  cores,
  diskMegabytes,
  memoryMegabytes,
}: {
  readonly cores: number | null;
  readonly memoryMegabytes: number | null;
  readonly diskMegabytes: number | null;
}): string =>
  pipe(
    [
      cores === null ? null : `${cores} CPU`,
      memoryMegabytes === null ? null : `${sizeIn(memoryMegabytes)} RAM`,
      diskMegabytes === null ? null : sizeIn(diskMegabytes),
    ],
    Array.filter(Predicate.isNotNull),
    Array.join(", "),
  );
