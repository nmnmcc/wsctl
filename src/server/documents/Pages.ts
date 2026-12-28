/** Divides what is printed among pages. */
import { Array, Number, Struct } from "effect";

/** Something that stays on one page. */
export interface Block {
  readonly height: number;
  readonly draw: (top: number) => void;
}

/** Blocks that stay together if they fit on one page. */
export interface Group {
  /** The room between it and what stands above it on the page. */
  readonly apart?: number;
  readonly blocks: ReadonlyArray<Block>;
  /** Stands on top of every further page that the group is on, such as the head of a table. */
  readonly head?: Block;
  /** Whether the group begins with the head itself. */
  readonly isHeaded?: boolean;
  /** What it is divided into where all of it does not fit on the page, but the first of these does. */
  readonly parts?: ReadonlyArray<Group>;
}

export interface Place {
  readonly page: number;
  readonly top: number;
}
export interface Placed extends Place {
  readonly block: Block;
}

export const totalOf = (blocks: ReadonlyArray<Block>): number => Number.sumAll(Array.map(blocks, Struct.get("height")));

/** Makes one block of several. */
export const joined = (blocks: ReadonlyArray<Block>): Block => ({
  height: totalOf(blocks),
  draw: (top) => {
    Array.mapAccum(blocks, top, (at, block) => [at + block.height, block.draw(at)]);
  },
});

/** Puts blocks under each other. */
const stack = (at: Place, blocks: ReadonlyArray<Block>) =>
  Array.mapAccum(blocks, at, (place, block): [Place, Placed] => [
    { page: place.page, top: place.top + block.height },
    { ...place, block },
  ]);

/** Gives every block a page and a place on it. A block that is higher than a page has one to itself. */
export const paginate = (groups: ReadonlyArray<Group>, room: number): ReadonlyArray<Placed> => {
  const place = (
    end: Place,
    { apart = 0, blocks, head, isHeaded, parts: pieces = [] }: Group,
  ): [Place, Array<Placed>] => {
    const at = end.top === 0 ? end : { ...end, top: end.top + apart };
    const fits = (some: ReadonlyArray<Block>) => at.top + totalOf(some) <= room;
    if (fits(blocks)) return stack(at, blocks);
    if (Array.isReadonlyArrayNonEmpty(pieces) && fits(pieces[0].blocks)) return all(at, pieces);
    const heads = head === undefined ? [] : [head];
    const whole = isHeaded === true ? blocks : [...heads, ...blocks];
    if (totalOf(whole) <= room) return stack({ page: at.page + 1, top: 0 }, whole);
    const [last, parts] = Array.mapAccum(blocks, at, (next, block, index) =>
      next.top + block.height <= room
        ? stack(next, [block])
        : stack({ page: next.page + 1, top: 0 }, index === 0 && isHeaded === true ? [block] : [...heads, block]),
    );
    return [last, Array.flatten(parts)];
  };
  const all = (from: Place, some: ReadonlyArray<Group>): [Place, Array<Placed>] => {
    const [end, placed] = Array.mapAccum(some, from, place);
    return [end, Array.flatten(placed)];
  };
  return all({ page: 0, top: 0 }, groups)[1];
};
