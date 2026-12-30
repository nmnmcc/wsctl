import { Array, Option, Order, String } from "effect";
import { configDefaults, defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";

const shared = {
  sequence: { concurrent: false },
  // Small machines take their time. Only what hangs shall fail for it.
  testTimeout: 60_000,
  hookTimeout: 60_000,
};

/** One process for many files, and a look at what each leaves in it. */
const together = { isolate: false, setupFiles: ["test/support/unchanged.ts"] };

/** The files that take much longer than the others, with their seconds on a machine of CI. */
const long = [
  ["/test/browser/pages/StaffSetup.", 400],
  ["/test/browser/pages/StaffWork.", 350],
  // The other walks through all pages.
  ["/test/browser/pages/", 250],
  ["/test/browser/Desk.", 590],
  ["/test/browser/Services.", 330],
  ["/test/browser/Account.", 280],
  ["/test/browser/Demo.", 270],
  ["/test/browser/Store.", 260],
  ["/test/browser/Settings.", 190],
  ["/test/browser/Overview.", 175],
  ["/test/browser/Billing.", 155],
  ["/test/browser/Website.", 155],
  ["/test/browser/Products.", 135],
] as const;

/**
 * What a file takes, roughly, in seconds. Files without a browser run beside each other, so that each of them adds
 * about a second.
 */
const weightOf = ({ moduleId, project }: TestSpecification): number =>
  Option.match(
    Array.findFirst(long, ([name]) => String.includes(name)(moduleId)),
    { onNone: () => (project.name === "browser" ? 60 : 1), onSome: ([, seconds]) => seconds },
  );

/**
 * How CI spreads the files over its machines: the heaviest first, each to the machine that has the least to do. By chance
 * one machine would get several of the long ones, and all others would wait for it.
 */
class Spread extends BaseSequencer {
  override shard(files: TestSpecification[]) {
    const { index, count } = this.ctx.config.shard ?? { index: 1, count: 1 };
    const heaviestFirst = Array.sort(
      files,
      Order.combine(
        Order.mapInput(Order.flip(Order.Number), weightOf),
        Order.mapInput(Order.String, ({ moduleId }: TestSpecification) => moduleId),
      ),
    );
    const machines = Array.makeBy(count, (): { load: number; files: TestSpecification[] } => ({ load: 0, files: [] }));
    for (const file of heaviestFirst) {
      const least = Array.reduce(machines, machines[0], (best, next) => (next.load < best.load ? next : best));
      least.load += weightOf(file);
      least.files.push(file);
    }
    return Promise.resolve(machines[index - 1]?.files ?? []);
  }
}

export default defineConfig({
  test: {
    sequence: { sequencer: Spread },
    // Once, before the first test of any project.
    globalSetup: ["test/support/template.ts"],
    projects: [
      {
        test: {
          ...shared,
          ...together,
          name: "wsctl",
          include: ["src/**/*.test.ts", "test/**/*.test.ts"],
          exclude: [...configDefaults.exclude, "test/browser/**", "test/image/**"],
        },
      },
      // Plugins talk to nothing but their fakes, and have their tables in a database in memory.
      { test: { ...shared, ...together, name: "plugins", include: ["plugins/**/test/**/*.test.ts"] } },
      // The whole of wsctl in a browser wants a machine of its own: beside the other tests, a small one took
      // longer than its limits for it. So these come one after the other, once everything else is done. The same goes for
      // the image.
      {
        test: {
          ...shared,
          name: "browser",
          include: ["test/browser/**/*.test.ts", "test/image/**/*.test.ts"],
          maxWorkers: 1,
          sequence: { ...shared.sequence, groupOrder: 1 },
        },
      },
    ],
  },
});
