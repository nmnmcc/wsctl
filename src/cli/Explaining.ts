/** What the errors of wsctl mean to whoever runs a command: what to do about them, and the code for programs. */
import { Array, Cause, Config, Option, Schema, SchemaIssue, String, Struct } from "effect";
import { HttpServerError } from "effect/http";

import { Refused } from "#domain/Errors";
import { catalogs } from "#localization/Catalogs";
import { refusalText } from "#localization/Refusals";
import { complaintOf } from "#server/database/Database";
import { isModuleError, isRefusal } from "#server/modules/ModuleError";
import { NotEnrolled } from "#server/plugins/Enrolment";
import { NotInstalled } from "#server/plugins/Installed";
import { Unready } from "#server/Requirements";
import { Occupied, Unrestored } from "#server/Restoring";
import { NoWayBack, Unchanged } from "#server/Versions";

import { codeOf, codes, Ended } from "./Ending.ts";

const issuesOf = SchemaIssue.makeFormatterStandardSchemaV1();

/** What is wrong with a variable. Of several ways in which it could have been written, the one that it comes nearest to says so. */
const wrongIn = ({ cause, message }: Config.ConfigError): string => {
  if (!Schema.isSchemaError(cause)) return String.replaceAll(/\s*\n\s*/g, " ")(message);
  const { issues } = issuesOf(cause.issue);
  const nearest = Array.reduce(issues, issues[0], (best, one) =>
    (one.path?.length ?? 0) > (best?.path?.length ?? 0) ? one : best,
  );
  return `${globalThis.String(nearest?.path?.[0] ?? "")}: ${String.uncapitalize(nearest?.message ?? message)}.`;
};

/** What an error says, whatever it is. */
const messageOf = (error: unknown): string =>
  Option.match(Array.head(Cause.prettyErrors(Cause.fail(error))), {
    onNone: () => "",
    onSome: ({ message }) => message,
  });

/** Why a version could not be changed: in the words of PostgreSQL or of its programs, if it was them. */
const reasonOf = (cause: Cause.Cause<unknown>): string => {
  const error = Cause.squash(cause);
  const whole = isModuleError(error) ? error.detail : Option.getOrElse(complaintOf(error), () => messageOf(error));
  return String.trim(String.replaceAll(/\s*\n\s*/g, " ")(whole));
};

/** What somebody can do something about, or nothing if it is a mistake of wsctl. */
const knownEnd = (error: unknown): Option.Option<Ended> => {
  if (error instanceof Unready) {
    const { lacks } = error;
    return Option.some(
      new Ended({ code: codeOf(lacks), says: Array.join(Array.map(lacks, Struct.get("says")), "\n") }),
    );
  }
  if (Schema.is(Refused)(error)) {
    return Option.some(new Ended({ code: codes.refused, says: refusalText(error, catalogs.en) }));
  }
  if (isModuleError(error)) {
    return Option.some(new Ended({ code: isRefusal(error) ? codes.refused : codes.unavailable, says: error.detail }));
  }
  if (error instanceof HttpServerError.ServeError) {
    return Option.some(
      new Ended({
        code: codes.unavailable,
        says: `wsctl cannot listen (${messageOf(error.cause)}). Stop what listens there, or change WSCTL_HOST or WSCTL_PORT.`,
      }),
    );
  }
  if (error instanceof Unchanged) {
    const why = Cause.squash(error.cause);
    if (why instanceof NotEnrolled) {
      return Option.some(new Ended({ code: codes.configuration, says: `${why.message}\nEverything is as it was.` }));
    }
    return Option.some(
      new Ended({
        code: codes.mistake,
        says: `wsctl could not be brought to ${error.to}: ${reasonOf(error.cause)}\nEverything is as it was. The option --log-level debug shows more.`,
      }),
    );
  }
  if (error instanceof NoWayBack) {
    return Option.some(
      new Ended({
        code: codes.refused,
        says:
          error.backup === null
            ? "There was no version before this one, so there is no way back."
            : `The backup ${error.backup} is not in WSCTL_DATA_DIR any more, so there is no way back but another backup.`,
      }),
    );
  }
  if (error instanceof Occupied) {
    return Option.some(
      new Ended({
        code: codes.refused,
        says: "The database has something in it already. Nothing was changed. Make an empty one, and name it in WSCTL_DATABASE_URL.",
      }),
    );
  }
  if (error instanceof Unrestored) {
    const { cause, isBegun } = error;
    const why = Option.match(knownEnd(Cause.squash(cause)), {
      onNone: () => reasonOf(cause),
      onSome: ({ says = "" }) => says,
    });
    return Option.some(
      new Ended({
        code: codes.refused,
        says: `The backup could not be restored: ${why}\n${
          isBegun
            ? "Its database is there, but not all of its files. Run the command again once that is mended, and it begins anew."
            : "The database is as it was."
        }`,
      }),
    );
  }
  if (error instanceof NotInstalled) {
    return Option.some(
      new Ended({
        code: codes.refused,
        says: `pnpm could not install ${Array.join(error.packages, ", ")}. What it says stands above. Look whether WSCTL_PLUGINS names what you mean.`,
      }),
    );
  }
  if (error instanceof Config.ConfigError) {
    return Option.some(
      new Ended({
        code: codes.configuration,
        says: `A variable cannot be used as it is: ${wrongIn(error)}`,
      }),
    );
  }
  return Option.none();
};

const mistake = (error: unknown) =>
  new Ended({
    code: codes.mistake,
    says: `wsctl has made a mistake: ${Array.headNonEmpty(String.split(messageOf(error), "\n"))}. The option --log-level debug shows where.`,
  });

/** How a command ends with an error that it did not expect itself. */
export const endOf = (error: unknown): Ended => Option.getOrElse(knownEnd(error), () => mistake(error));

/** Whether something went wrong in wsctl itself, of which only a log can tell more. */
export const isMistake = (cause: Cause.Cause<unknown>): boolean => {
  const error = Cause.squash(cause);
  return !(error instanceof Ended) && Option.isNone(knownEnd(error));
};
