/** A preview of a page of which a part or a text is worked on: that has a frame, and another can be chosen by a press. */
import { Array, Effect, Number, Option, pipe, Queue, Schema, Stream } from "effect";
import { Mount, UiSchema } from "effect/ui";

import { PagePart } from "#domain/Front";
import { marksIn } from "#domain/OwnWords";

/** What is worked on: a part, with what stands at its frame, or a text, if one was chosen already. */
export const Marked = Schema.TaggedUnion({
  Part: { part: PagePart, name: Schema.String },
  Text: { id: Schema.NullOr(Schema.String) },
});
export type Marked = typeof Marked.Type;

export const Told = UiSchema.TaggedEnum({
  /** How high all of the page is, in pixels of its own. */
  Measured: { height: Schema.Finite },
  /** In how many places of the page the text stands that was chosen. */
  Counted: { places: Schema.Int },
  Pressed: { part: PagePart },
  ChoseText: { id: Schema.String },
});
type Told = typeof Told.Type;

const isPart = Schema.is(PagePart);

const elementsIn = ({ contentDocument }: HTMLIFrameElement, selector: string): ReadonlyArray<HTMLElement> =>
  Array.fromIterable(contentDocument?.querySelectorAll<HTMLElement>(selector) ?? []);

const partsIn = (node: HTMLIFrameElement) => elementsIn(node, "[data-part]");

/** Where a text can stand, but for what is between the tags. */
const attributes = ["placeholder", "aria-label", "title", "alt"];

/** The keys of the texts that an element has itself, and not only something in it. */
const textsOf = (element: HTMLElement): ReadonlyArray<string> => {
  const within = Array.filter(Array.fromIterable(element.childNodes), (node) => node.nodeType === Node.TEXT_NODE);
  return Array.flatMap(
    [
      ...Array.map(within, (node) => node.nodeValue ?? ""),
      ...Array.map(attributes, (name) => element.getAttribute(name) ?? ""),
    ],
    marksIn,
  );
};

const isSeen = (element: HTMLElement) => element.getBoundingClientRect().width > 1;

const markedIn = (node: HTMLIFrameElement, marked: Marked): ReadonlyArray<HTMLElement> =>
  Marked.match(marked, {
    Part: ({ part }) => Array.filter(partsIn(node), ({ dataset }) => dataset["part"] === part),
    Text: ({ id }) =>
      id === null
        ? []
        : Array.filter(elementsIn(node, "*"), (element) => Array.contains(textsOf(element), id) && isSeen(element)),
  });

/** Puts the frame where it belongs, and answers around how much. */
const mark = (node: HTMLIFrameElement, marked: Marked): number => {
  Array.forEach(elementsIn(node, "[data-marked]"), ({ dataset }) => delete dataset["marked"]);
  const found = markedIn(node, marked);
  Array.forEach(found, ({ dataset }) => {
    dataset["marked"] = marked._tag === "Part" ? marked.name : "";
  });
  return found.length;
};

/** The one of some elements at a place of the window. The last one is within the others. */
const pressedAt = (
  node: HTMLIFrameElement,
  { clientX, clientY }: MouseEvent,
  among: ReadonlyArray<HTMLElement>,
): Option.Option<HTMLElement> => {
  const { left, top, width } = node.getBoundingClientRect();
  const share = width / node.offsetWidth;
  return Array.findLast(among, (element) => {
    const place = element.getBoundingClientRect();
    return (
      Number.between((clientX - left) / share, { minimum: place.left, maximum: place.right }) &&
      Number.between((clientY - top) / share, { minimum: place.top, maximum: place.bottom })
    );
  });
};

/** What a press leads to. What is no text of wsctl is written where its part is. */
const chosenAt = (node: HTMLIFrameElement, event: MouseEvent, marked: Marked): Option.Option<Told> => {
  const text =
    marked._tag === "Part"
      ? Option.none()
      : pipe(
          pressedAt(
            node,
            event,
            Array.filter(elementsIn(node, "*"), (element) => Array.isReadonlyArrayNonEmpty(textsOf(element))),
          ),
          Option.flatMap((element) => Array.head(textsOf(element))),
          Option.map((id) => Told.ChoseText({ id })),
        );
  return Option.orElse(text, () =>
    pipe(
      pressedAt(node, event, partsIn(node)),
      Option.flatMap(({ dataset }) => Option.liftPredicate(dataset["part"], isPart)),
      Option.map((part) => Told.Pressed({ part })),
    ),
  );
};

/**
 * No script runs in the page, and nothing on it can be pressed. So the frame is put around from here, and where somebody
 * presses is looked up from here.
 */
export const MarkedPage = Mount.makeStream(
  "MarkedPage",
  { args: { marked: Marked } },
  (node: HTMLIFrameElement, first, changes) =>
    Stream.callback<Told>((queue) =>
      Effect.gen(function* () {
        let { marked } = first;

        // Letters and pictures that come later may make the page higher.
        const growing = yield* Effect.acquireRelease(
          Effect.sync(
            () =>
              new ResizeObserver(() => {
                const page = node.contentDocument?.documentElement;
                if (page === undefined) return;
                // It is at least as high as its window, so for a moment that has no height.
                node.style.blockSize = "0";
                const { scrollHeight: height } = page;
                node.style.blockSize = "";
                Queue.offerUnsafe(queue, Told.Measured({ height }));
              }),
          ),
          (observer) => Effect.sync(() => observer.disconnect()),
        );
        const put = () => {
          const places = mark(node, marked);
          if (marked._tag === "Text") Queue.offerUnsafe(queue, Told.Counted({ places }));
        };
        const show = () => {
          if (!Array.isReadonlyArrayNonEmpty(partsIn(node))) return;
          put();
          if (node.contentDocument !== null) growing.observe(node.contentDocument.documentElement);
        };
        const signal = yield* Effect.abortSignal;
        node.addEventListener("load", show, { signal });
        node.parentElement?.addEventListener(
          "click",
          (event) => {
            Option.map(chosenAt(node, event, marked), (told) => Queue.offerUnsafe(queue, told));
          },
          { signal },
        );
        show();
        yield* Stream.runForEach(changes, (now) =>
          Effect.sync(() => {
            ({ marked } = now);
            put();
          }),
        );
      }),
    ),
);
