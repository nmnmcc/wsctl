/**
 * What pictures tell besides what they show. Cameras write down where a photo
 * was taken, when and with which device, and programs who has changed it and
 * what it was before. Whoever sends one seldom knows that. So a picture keeps
 * the parts that are needed to show it, and nothing else. It looks as before to
 * the last bit, as nothing is compressed again.
 */
import { Array, HashMap, Number, Option, Order, Predicate, Stream, String, Struct } from "effect";

import { type PictureType, pictureTypeOf } from "#domain/Pictures";

import { joined, sizeOf } from "./stores/Bytes.ts";

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

const latin = new TextDecoder("latin1");

/** Whether some bytes begin with these letters. */
const begins = (bytes: Uint8Array, letters: string): boolean =>
  latin.decode(bytes.subarray(0, letters.length)) === letters;

/** A part of a file and where the next one begins, if there is one. */
type Step = readonly [kept: ReadonlyArray<Uint8Array>, next: number];

/** No camera or program makes a picture of so many parts. What comes after them is left out, as it only keeps us busy. */
const mostParts = 50_000;

/**
 * What a file lists, one after the other. Every list in a file is read with this, so that none is longer than a picture
 * needs, whatever the file says of itself.
 */
const listed = <State, Part>(
  first: State,
  next: (state: State) => Option.Option<readonly [part: Part, then: State]>,
): Array<Part> =>
  Array.unfold({ state: first, count: 0 }, ({ count, state }) =>
    count === mostParts
      ? Option.none()
      : Option.map(next(state), ([part, then]): [Part, { state: State; count: number }] => [
          part,
          { state: then, count: count + 1 },
        ]),
  );

/** What is kept of a file whose parts stand one after the other. */
const walk = (from: number, to: number, step: (at: number) => Step): Uint8Array =>
  joined(Array.flatten(listed(from, (at) => (at >= to ? Option.none() : Option.some(step(at))))));

/** In which of eight ways a photo is held to be looked at, as Exif has it (TIFF 6.0, tag 274). */
const orientationOf = (exif: Uint8Array): Option.Option<number> => {
  const tiff = exif.subarray(6);
  if (tiff.length < 14) return Option.none();
  const view = viewOf(tiff);
  const isLittle = begins(tiff, "II");
  const directory = view.getUint32(4, isLittle);
  if (directory + 2 > tiff.length) return Option.none();
  const first = directory + 2;
  // It can say that there are more than it has.
  const count = Number.min(view.getUint16(directory, isLittle), Math.floor((tiff.length - first) / 12));
  const entries = Array.unfold(0, (index) =>
    index < count ? Option.some([first + index * 12, index + 1]) : Option.none(),
  );
  return Array.findFirst(entries, (entry) => view.getUint16(entry, isLittle) === 0x0112).pipe(
    Option.map((entry) => view.getUint16(entry + 8, isLittle)),
    Option.filter((way) => way > 1 && way <= 8),
  );
};

/** A part of a JPEG that says how the photo is held, and nothing else. */
const heldAs = (way: number): Uint8Array =>
  joined([
    Uint8Array.of(0xff, 0xe1, 0, 34),
    new TextEncoder().encode("Exif\0\0MM\0*"),
    // One entry, which is a number of 16 bits. No other list of entries follows.
    Uint8Array.of(0, 0, 0, 8, 0, 1),
    Uint8Array.of(0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, way, 0, 0),
    Uint8Array.of(0, 0, 0, 0),
  ]);

const isOf = (marker: number, from: number, to: number): boolean =>
  Number.between(marker, { minimum: from, maximum: to });

/** What is kept of a part of a JPEG: what shows it, its colours, and how it is held. */
const ofJpeg = (marker: number, part: Uint8Array): ReadonlyArray<Uint8Array> => {
  const content = part.subarray(4);
  // Another size than this has a small picture in it, which can show what was cut off.
  if (marker === 0xe0) return begins(content, "JFIF\0") && part.length === 18 ? [part] : [];
  if (marker === 0xe1 && begins(content, "Exif\0\0")) {
    return Option.match(orientationOf(content), { onNone: () => [], onSome: (way) => [heldAs(way)] });
  }
  if (marker === 0xe2) return begins(content, "ICC_PROFILE\0") ? [part] : [];
  if (marker === 0xee) return begins(content, "Adobe") ? [part] : [];
  return isOf(marker, 0xe1, 0xef) || marker === 0xfe ? [] : [part];
};

/** Where the next marker is after compressed data, in which `FF` is followed by a zero or counts restarts. */
const nextMarker = (bytes: Uint8Array, from: number): number => {
  for (let at = bytes.indexOf(0xff, from); at !== -1; at = bytes.indexOf(0xff, at + 1)) {
    const next = bytes[at + 1] ?? 0;
    if (next !== 0 && !isOf(next, 0xd0, 0xd7)) return at;
  }
  return bytes.length;
};

/** A JPEG up to its end. What stands behind that is another picture, with all that the camera knows. */
const plainJpeg = (bytes: Uint8Array): Uint8Array =>
  walk(0, bytes.length, (at): Step => {
    const marker = bytes[at + 1];
    // A marker can have more than one `FF` before it, and what is no marker shows nothing.
    if (bytes[at] !== 0xff || marker === undefined || marker === 0xff) return [[], nextMarker(bytes, at + 1)];
    if (marker === 0xd9) return [[bytes.subarray(at, at + 2)], bytes.length];
    if (marker === 0xd8 || marker === 0x01 || isOf(marker, 0xd0, 0xd7)) return [[bytes.subarray(at, at + 2)], at + 2];
    const [high = 0, low = 0] = bytes.subarray(at + 2, at + 4);
    const end = at + 2 + high * 256 + low;
    if (marker !== 0xda) return [ofJpeg(marker, bytes.subarray(at, end)), end];
    const next = nextMarker(bytes, end);
    return [[bytes.subarray(at, next)], next];
  });

/**
 * The parts of a PNG beside those without which it cannot be shown, whose names begin with a capital letter. The last
 * three are the frames of one that moves.
 */
const ofPng = String.split("tRNS gAMA cHRM sRGB iCCP cICP mDCV cLLI sBIT bKGD hIST pHYs sPLT acTL fcTL fdAT", " ");

const plainPng = (bytes: Uint8Array): Uint8Array => {
  const view = viewOf(bytes);
  const parts = walk(8, bytes.length, (at): Step => {
    // A part has its length, its name and a checksum around what it holds.
    if (at + 12 > bytes.length) return [[], bytes.length];
    const end = at + 12 + view.getUint32(at);
    const name = latin.decode(bytes.subarray(at + 4, at + 8));
    const isShown = /^[A-Z]/.test(name) || Array.contains(ofPng, name);
    return [isShown ? [bytes.subarray(at, end)] : [], name === "IEND" ? bytes.length : end];
  });
  return joined([bytes.subarray(0, 8), parts]);
};

const ofWebp = ["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "ICCP"];

const plainWebp = (bytes: Uint8Array): Uint8Array => {
  const view = viewOf(bytes);
  const parts = walk(12, bytes.length, (at): Step => {
    if (at + 8 > bytes.length) return [[], bytes.length];
    const size = view.getUint32(at + 4, true);
    const end = at + 8 + size + (size % 2);
    const part = bytes.slice(at, end);
    const name = latin.decode(part.subarray(0, 4));
    // It says which parts there are: Exif and XMP are not there any more. One that breaks off may not say it at all.
    if (name === "VP8X") part.fill((part[8] ?? 0) & 0b1111_0011, 8, 9);
    return [Array.contains(ofWebp, name) ? [part] : [], end];
  });
  const whole = joined([bytes.subarray(0, 12), parts]);
  viewOf(whole).setUint32(4, whole.length - 8, true);
  return whole;
};

/** What programs may add to a GIF that is seen: how often it moves, and its colours. */
const ofGif = ["NETSCAPE2.0", "ANIMEXTS1.0", "ICCRGBG1012"];

const plainGif = (bytes: Uint8Array): Uint8Array => {
  /** How many bytes a table of colours has, as some flags say. */
  const coloursAt = (at: number): number => {
    const flags = bytes[at] ?? 0;
    return flags < 0x80 ? 0 : 3 * 2 ** ((flags & 7) + 1);
  };
  /** Where some blocks end. Each says how long it is, and the last one is empty. */
  const behind = (from: number): number => {
    let at = from;
    for (let size = bytes[at] ?? 0; size > 0; size = bytes[at] ?? 0) at += size + 1;
    return at + 1;
  };
  const first = 13 + coloursAt(10);
  const parts = walk(first, bytes.length, (at): Step => {
    const [mark, kind = 0] = bytes.subarray(at, at + 2);
    if (mark === 0x3b) return [[bytes.subarray(at, at + 1)], bytes.length];
    if (mark !== 0x21 && mark !== 0x2c) return [[], at + 1];
    const end = behind(mark === 0x2c ? at + 11 + coloursAt(at + 9) : at + 2);
    // A picture, a text that is drawn, or how long the next one is seen.
    const isShown = mark === 0x2c || kind === 0x01 || kind === 0xf9;
    const isKept = isShown || (kind === 0xff && Array.some(ofGif, (name) => begins(bytes.subarray(at + 3), name)));
    return [isKept ? [bytes.subarray(at, end)] : [], end];
  });
  return joined([bytes.subarray(0, first), parts]);
};

/** A picture without what it does not show. */
export const plain: Readonly<Record<PictureType, (bytes: Uint8Array) => Uint8Array>> = {
  "image/gif": plainGif,
  "image/jpeg": plainJpeg,
  "image/png": plainPng,
  "image/webp": plainWebp,
};

// The photos of phones: HEIC, HEIF and AVIF. They are kept in boxes (ISO/IEC 14496-12), one of which says where each part of
// the picture is, by its place in the file. So nothing moves: what does not show the picture is written over.

const wordsOf = String.split(" ");

/** What a file says that it can be read as. One of them comes first, and its others behind that. */
const brands = wordsOf("avci avcs avif avis heic heim heis heix hevc hevm hevs hevx miaf mif1 mif2 msf1");

/** A whole number of some bytes, the highest first. What is not there any more counts as nothing. */
const wholeAt = (bytes: Uint8Array, at: number, size: number): number =>
  Array.reduce([...bytes.subarray(at, at + size)], 0, (sum, byte) => sum * 256 + byte);

const wordAt = (bytes: Uint8Array, at: number): string => latin.decode(bytes.subarray(at, at + 4));

/** Some bytes of a file. */
interface Span {
  readonly from: number;
  readonly to: number;
}

interface Box extends Span {
  readonly name: string;
  /** Where it begins. Between that and its content are its size and its name. */
  readonly at: number;
}

/**
 * The boxes that stand one after the other. One that says that it is larger than what it stands in is none, except for
 * the data of a picture, in which a file can break off.
 */
const boxesIn = (bytes: Uint8Array, from: number, to: number): ReadonlyArray<Box> =>
  listed(from, (at) => {
    if (at + 8 > to) return Option.none();
    const name = wordAt(bytes, at + 4);
    const size = wholeAt(bytes, at, 4);
    const begin = at + (size === 1 ? 16 : 8);
    const says = size === 0 ? to : at + (size === 1 ? wholeAt(bytes, at + 8, 8) : size);
    const end = name === "mdat" ? Number.min(says, to) : says;
    if (!Number.between(end, { minimum: begin, maximum: to })) return Option.none();
    const box: Box = { name, at, from: begin, to: end };
    return Option.some([box, end]);
  });

const named = (boxes: ReadonlyArray<Box>, name: string) => Array.findFirst(boxes, (box) => box.name === name);

const among = (words: string) => {
  const names = wordsOf(words);
  return (name: string): boolean => Array.contains(names, name);
};

/** Which boxes of a file show a picture, or say how: `mini` is a whole picture in the fewest bytes, `moov` some that move. */
const isOfPicture = among("ftyp meta mdat moov moof mini");

/** The same for the boxes in some of them. Everything can be in one, so only those in which something else was found. */
const isOfBox: Readonly<Record<string, (name: string) => boolean>> = {
  meta: among("hdlr pitm iinf iloc iref iprp idat dinf grpl ipro"),
  iprp: among("ipco ipma"),
  // What is true of a part is listed here, as a codec needs it. These are what people have written about it, and when.
  ipco: Predicate.not(among("udes altt crtt mdft taic itai uuid free skip")),
  moov: among("mvhd mvex trak"),
  trak: among("tkhd edts tref mdia"),
  mdia: among("mdhd hdlr minf"),
};

/** These begin with when something was made and when it was changed. */
const isDated = among("mvhd tkhd mdhd");

/** A box in which there is nothing. */
const free = (bytes: Uint8Array, { at, from, to }: Omit<Box, "name">): void => {
  bytes.set(new TextEncoder().encode("free"), at + 4);
  bytes.fill(0, from, to);
};

/** Empties the boxes that show nothing. Each stays as large as it was, as others are counted or lie behind it. */
const emptyOthers = (bytes: Uint8Array, { from, to }: Span, isNeeded: (name: string) => boolean): void => {
  const boxes = boxesIn(bytes, from, to);
  Array.forEach(boxes, (box) => {
    if (!isNeeded(box.name)) {
      free(bytes, box);
      return;
    }
    const isDeeperNeeded = isOfBox[box.name];
    const begin = box.from + (box.name === "meta" ? 4 : 0);
    if (isDeeperNeeded !== undefined) emptyOthers(bytes, { from: begin, to: box.to }, isDeeperNeeded);
    if (isDated(box.name))
      bytes.fill(0, box.from + 4, Number.min(box.to, box.from + (bytes[box.from] === 1 ? 20 : 12)));
  });
  // What is behind the last box is none, and becomes one if it has room for that.
  const end = Option.match(Array.last(boxes), { onNone: () => from, onSome: Struct.get("to") });
  bytes.fill(0, end, to);
  if (to - end < 8) return;
  viewOf(bytes).setUint32(end, to - end);
  free(bytes, { at: end, from: end + 8, to });
};

/** What a part of the file is, and where its name stands. */
interface Item {
  readonly id: number;
  readonly type: string;
  readonly name: Span;
}

const itemsIn = (bytes: Uint8Array, info: Box): ReadonlyArray<Item> => {
  // The number of entries has more room since the second version.
  const entries = info.from + (wholeAt(bytes, info.from, 1) === 0 ? 6 : 8);
  return Array.map(boxesIn(bytes, entries, info.to), ({ from, to }) => {
    const version = wholeAt(bytes, from, 1);
    const size = version < 3 ? 2 : 4;
    // Before the third version nothing had a type, and nothing was a picture.
    const type = version < 2 ? "" : wordAt(bytes, from + 6 + size);
    const begin = Number.min(to, from + 6 + size + type.length);
    const length = bytes.subarray(begin, to).indexOf(0);
    return { id: wholeAt(bytes, from + 4, size), type, name: { from: begin, to: length < 0 ? to : begin + length } };
  });
};

/** Parts of a file that are no picture and no part of one: what a camera or a program knows, as Exif, XMP or anything else. */
const isTold = (type: string): boolean => Array.contains(["Exif", "mime", "uri ", ""], type);

/** Some bytes of a part, by where they lie. */
interface Piece {
  readonly id: number;
  /** In the file, in a box beside this one, or in another part. */
  readonly way: number;
  readonly from: number;
  /** Nothing means up to the end. */
  readonly size: number;
}

/** Where the list of the pieces is read: at which part, and at which of its pieces. */
interface Place {
  readonly at: number;
  readonly index: number;
  readonly piece: number;
}

/** Where each part lies: a part can be in pieces, and the pieces in the file or in a box beside this one. */
const piecesIn = (bytes: Uint8Array, places: Box, beside: number): ReadonlyArray<Piece> => {
  const version = wholeAt(bytes, places.from, 1);
  const [sizes = 0, bases = 0] = bytes.subarray(places.from + 4, places.from + 6);
  const [ofOffset, ofLength, ofBase] = [sizes >> 4, sizes & 15, bases >> 4];
  const ofIndex = version === 0 ? 0 : bases & 15;
  const ofId = version < 2 ? 2 : 4;
  const each = ofIndex + ofOffset + ofLength;
  const count = wholeAt(bytes, places.from + 6, ofId);
  return Array.flatten(
    // The pieces of all parts are one list: a step is one piece, or leads on to the next part.
    listed({ at: places.from + 6 + ofId, index: 0, piece: 0 }, ({ at, index, piece }: Place) => {
      if (index >= count || at >= places.to) return Option.none<readonly [ReadonlyArray<Piece>, Place]>();
      const base = at + ofId + (version === 0 ? 2 : 4);
      const first = base + ofBase + 2;
      const pieces = wholeAt(bytes, base + ofBase, 2);
      const place = first + piece * each + ofIndex;
      if (piece >= pieces || place >= places.to) {
        return Option.some([[], { at: first + pieces * each, index: index + 1, piece: 0 }]);
      }
      const way = version === 0 ? 0 : wholeAt(bytes, at + ofId, 2) & 15;
      const from = wholeAt(bytes, base, ofBase) + (way === 1 ? beside : 0) + wholeAt(bytes, place, ofOffset);
      const found = { id: wholeAt(bytes, at, ofId), way, from, size: wholeAt(bytes, place + ofOffset, ofLength) };
      return Option.some([[found], { at, index, piece: piece + 1 }]);
    }),
  );
};

const byBeginning = Order.mapInput(Order.Number, ({ from }: Span) => from);

/** A file can name the same bytes as often as it likes. These are the same spans with each byte once, in the first of them. */
const once = <A extends Span>(spans: ReadonlyArray<A>, end: number): ReadonlyArray<A> => {
  const [, apart] = Array.mapAccum(Array.sort(spans, byBeginning), 0, (reach, span) => {
    const to = Number.min(span.to, end);
    return [Number.max(reach, to), { ...span, from: Number.min(Number.max(span.from, reach), end), to }];
  });
  return Array.filter(apart, ({ from, to }) => from < to);
};

/** What says of a photo that there is nothing to say: where the Exif begins, and that it has no entries. */
const nothingKnown = joined([Uint8Array.of(0, 0, 0, 0), new TextEncoder().encode("MM\0*"), Uint8Array.of(0, 0, 0, 8)]);

/** The same photo, with nothing where something else stands than what shows it. */
const plainHeif = (bytes: Uint8Array): Uint8Array => {
  const plainer = bytes.slice();
  const boxes = boxesIn(bytes, 0, bytes.length);
  const inside = Option.match(named(boxes, "meta"), {
    onNone: () => [],
    onSome: ({ from, to }) => boxesIn(bytes, from + 4, to),
  });
  const beside = Array.filter(inside, ({ name }) => name === "idat");
  const start = Option.match(Array.head(beside), { onNone: () => 0, onSome: Struct.get("from") });
  const items = Array.flatMap(Option.toArray(named(inside, "iinf")), (info) => itemsIn(bytes, info));
  const pieces = Array.flatMap(Option.toArray(named(inside, "iloc")), (places) => piecesIn(bytes, places, start));
  const told = HashMap.fromIterable(
    Array.flatMap(items, ({ id, type }): ReadonlyArray<[number, string]> => (isTold(type) ? [[id, type]] : [])),
  );
  const shown = Array.filter(pieces, ({ id }) => !HashMap.has(told, id));

  // Of pictures that move it is another list that says where they lie, and of a part of a part it is that one.
  const isListed = Option.isNone(named(boxes, "moov")) && Array.every(shown, ({ way }) => way < 2);
  if (isListed) {
    const data = Array.filter(boxes, ({ name }) => name === "mdat");
    Array.forEach([...data, ...beside], ({ from, to }) => plainer.fill(0, from, to));
    const spans = Array.map(shown, ({ from, size }) => ({ from, to: size === 0 ? bytes.length : from + size }));
    Array.forEach(once(spans, bytes.length), ({ from, to }) => plainer.set(bytes.subarray(from, to), from));
  }
  const known = Array.flatMap(pieces, ({ from, id, size, way }) =>
    way > 1 ? [] : Array.map(Option.toArray(HashMap.get(told, id)), (type) => ({ type, from, to: from + size })),
  );
  Array.forEach(once(known, bytes.length), ({ from, to, type }) => {
    const place = plainer.subarray(from, to);
    // A text of nothing but spaces is one that says nothing.
    place.fill(type === "mime" ? 0x20 : 0);
    if (type === "Exif" && place.length >= nothingKnown.length) place.set(nothingKnown);
  });
  Array.forEach(items, ({ name }) => plainer.fill(0x20, name.from, name.to));
  emptyOthers(plainer, { from: 0, to: bytes.length }, isOfPicture);
  return plainer;
};

/** As many bytes say what kind of picture a file is, if it is one, and as what else it can be read. */
const enough = 128;

/** Whether a file says that it is such a picture. The second of its words is a version. */
const isHeif = (bytes: Uint8Array): boolean => {
  if (wordAt(bytes, 4) !== "ftyp") return false;
  const words = Math.floor((Number.min(wholeAt(bytes, 0, 4), enough) - 8) / 4);
  return Array.some(
    Array.makeBy(Number.max(words, 1), (index) => 8 + index * 4),
    (at) => at !== 12 && Array.contains(brands, wordAt(bytes, at)),
  );
};

/** What takes from a file what a camera has written into it, if it is a picture, as its first bytes say. */
const plainerFor = (bytes: Uint8Array): Option.Option<(bytes: Uint8Array) => Uint8Array> =>
  isHeif(bytes) ? Option.some(plainHeif) : Option.map(pictureTypeOf(bytes), (type) => plain[type]);

/** How large a picture is, in pixels. */
export interface Measures {
  readonly width: number;
  readonly height: number;
}

/** The parts of a JPEG between its beginning and its compressed data, each with its marker. */
const headOf = (bytes: Uint8Array): ReadonlyArray<readonly [marker: number, part: Uint8Array]> =>
  listed(2, (at) => {
    const [mark, marker = 0xda, high = 0, low = 0] = bytes.subarray(at, at + 4);
    if (mark !== 0xff || marker === 0xda) return Option.none();
    const end = at + 2 + high * 256 + low;
    return Option.some([[marker, bytes.subarray(at, end)], end]);
  });

/** Whether a part of a JPEG says how large it is. Three of the numbers between are of something else. */
const isFrame = (marker: number): boolean => isOf(marker, 0xc0, 0xcf) && !Array.contains([0xc4, 0xc8, 0xcc], marker);

const ofJpegHead = (bytes: Uint8Array): Option.Option<Measures> => {
  const parts = headOf(bytes);
  // Whoever took a photo upright has it lying in the file, with a note to turn it.
  const isTurned = Array.some(
    parts,
    ([marker, part]) => marker === 0xe1 && Option.exists(orientationOf(part.subarray(4)), (way) => way >= 5),
  );
  return Array.findFirst(parts, ([marker, part]) => isFrame(marker) && part.length >= 9).pipe(
    Option.map(([, part]) => {
      const [height, width] = [viewOf(part).getUint16(5), viewOf(part).getUint16(7)];
      return isTurned ? { width: height, height: width } : { width, height };
    }),
  );
};

/** Each of the three kinds of WebP says it in its own way: one with several parts, one without loss, and the first one. */
const ofWebpHead = (bytes: Uint8Array): Option.Option<Measures> => {
  if (bytes.length < 30) return Option.none();
  const view = viewOf(bytes);
  const name = latin.decode(bytes.subarray(12, 16));
  if (name === "VP8X") {
    // Each is a number of 24 bits, and one less than what it means.
    const at = (place: number) => view.getUint16(place, true) + (bytes[place + 2] ?? 0) * 0x1_0000 + 1;
    return Option.some({ width: at(24), height: at(27) });
  }
  if (name === "VP8L") {
    const both = view.getUint32(21, true);
    return Option.some({ width: (both & 0x3fff) + 1, height: ((both >>> 14) & 0x3fff) + 1 });
  }
  return name === "VP8 "
    ? Option.some({ width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff })
    : Option.none();
};

const heads: Readonly<Record<PictureType, (bytes: Uint8Array) => Option.Option<Measures>>> = {
  "image/gif": (bytes) =>
    bytes.length < 10
      ? Option.none()
      : Option.some({ width: viewOf(bytes).getUint16(6, true), height: viewOf(bytes).getUint16(8, true) }),
  "image/jpeg": ofJpegHead,
  "image/png": (bytes) =>
    bytes.length < 24
      ? Option.none()
      : Option.some({ width: viewOf(bytes).getUint32(16), height: viewOf(bytes).getUint32(20) }),
  "image/webp": ofWebpHead,
};

/** How large a picture is as it is looked at. Of a file that breaks off before it says so nothing is known. */
export const measuresOf = (type: PictureType, bytes: Uint8Array): Option.Option<Measures> =>
  Option.filter(heads[type](bytes), ({ height, width }) => width > 0 && height > 0);

/** What is known of a file after its first pieces. What is held was not passed on yet. */
type Reading =
  | { readonly is: "unknown" | "picture"; readonly held: ReadonlyArray<Uint8Array> }
  | { readonly is: "other" };

const begun = (): Reading => ({ is: "unknown", held: [] });

/** The content of a file. A picture is read as a whole, and goes on without what it does not show. */
export const withoutTraces = <E, R>(content: Stream.Stream<Uint8Array, E, R>): Stream.Stream<Uint8Array, E, R> =>
  Stream.mapAccum(
    content,
    begun,
    (reading, piece): readonly [Reading, ReadonlyArray<Uint8Array>] => {
      if (reading.is === "other") return [reading, [piece]];
      const held = [...reading.held, piece];
      if (reading.is === "picture" || sizeOf(held) < enough) return [{ ...reading, held }, []];
      return Option.isSome(plainerFor(joined(held))) ? [{ is: "picture", held }, []] : [{ is: "other" }, held];
    },
    {
      onHalt: (reading) => {
        if (reading.is === "other") return [];
        const whole = joined(reading.held);
        return [Option.match(plainerFor(whole), { onNone: () => whole, onSome: (plainer) => plainer(whole) })];
      },
    },
  );
