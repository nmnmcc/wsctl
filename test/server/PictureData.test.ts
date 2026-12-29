import { assert, layer } from "@effect/vitest";
import { Array, Effect, Option, Stream, String } from "effect";

import type { FilePurpose } from "#domain/Files";
import { PictureType } from "#domain/Pictures";
import * as Attachments from "#server/Attachments";
import { measuresOf, plain, withoutTraces } from "#server/PictureData";
import { joined } from "#server/stores/Bytes";
import * as Stores from "#server/stores/Stores";

import * as World from "../support/world.ts";

const encoder = new TextEncoder();
const text = (letters: string) => encoder.encode(letters);
const bytes = (...values: ReadonlyArray<number>) => Uint8Array.from(values);

/** A number of so many bytes, the highest first. */
const number = (value: number, size: number) =>
  Uint8Array.from(Array.makeBy(size, (index) => (value >>> (8 * (size - 1 - index))) & 0xff));

/** A part of a JPEG. */
const part = (marker: number, ...content: ReadonlyArray<Uint8Array>) => {
  const inside = joined(content);
  return joined([bytes(0xff, marker), number(inside.length + 2, 2), inside]);
};

/** What a camera writes: how it was held, and where. */
const exif = (way: number) =>
  part(
    0xe1,
    text("Exif\0\0MM\0*"),
    number(8, 4),
    number(2, 2),
    joined([number(0x0112, 2), number(3, 2), number(1, 4), number(way, 2), number(0, 2)]),
    joined([number(0x8825, 2), number(4, 2), number(1, 4), number(38, 4)]),
    number(0, 4),
    text("52.5200 N 13.4050 E"),
  );

const start = bytes(0xff, 0xd8);
const end = bytes(0xff, 0xd9);
const jfif = part(0xe0, text("JFIF\0"), bytes(1, 1, 0, 0, 1, 0, 1, 0, 0));
const colours = part(0xe2, text("ICC_PROFILE\0"), bytes(1, 1, 7, 7, 7));
const tables = part(0xdb, bytes(0, 1, 2, 3));
/** Compressed data with an `FF` that is one, and a restart. */
const scan = joined([part(0xda, bytes(1, 1, 0, 0, 63, 0)), bytes(0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56)]);

const photo = (way: number) =>
  joined([
    start,
    jfif,
    exif(way),
    part(0xe1, text("http://ns.adobe.com/xap/1.0/\0<x>52.5200 N</x>")),
    colours,
    part(0xe2, text("MPF\0MM\0*")),
    part(0xed, text("Photoshop 3.0\0Ada Lovelace")),
    part(0xfe, text("taken by Ada")),
    tables,
    scan,
    tables,
    scan,
    end,
    // The picture for small screens, in which the camera writes all of it again.
    joined([start, exif(way), tables, scan, end]),
  ]);

/** A photo of so many megabytes that has nothing but the same again and again. */
const filled = (megabytes: number, one: Uint8Array) =>
  joined([start, jfif, ...Array.replicate(one, Math.ceil((megabytes * 1024 * 1024) / one.length))]);

const holds = (whole: Uint8Array, letters: string) => String.includes(letters)(new TextDecoder("latin1").decode(whole));

const chunk = (name: string, content: Uint8Array) =>
  joined([number(content.length, 4), text(name), content, bytes(1, 2, 3, 4)]);
const beginning = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

const little = (value: number) => number(value, 4).toReversed();
const webpPart = (name: string, content: Uint8Array) =>
  joined([text(name), little(content.length), content, new Uint8Array(content.length % 2)]);
const webp = (...parts: ReadonlyArray<Uint8Array>) => {
  const inside = joined(parts);
  return joined([text("RIFF"), little(inside.length + 4), text("WEBP"), inside]);
};

const box = (name: string, ...content: ReadonlyArray<Uint8Array>) => {
  const inside = joined(content);
  return joined([number(inside.length + 8, 4), text(name), inside]);
};
/** What says in an iPhone that there is nothing to say of a photo. */
const silence = joined([number(0, 4), text("MM\0*"), number(8, 4)]);
/**
 * A photo of an iPhone: the picture, what the camera knows, and what somebody has written about it. The last lies in two
 * pieces, or in a box beside the one that says where all of them are.
 */
const heic = (brand: string, picture: Uint8Array, known: Uint8Array, written: Uint8Array, isBeside = false) => {
  const entry = (id: number, type: string, ...more: ReadonlyArray<Uint8Array>) =>
    box("infe", bytes(2, 0, 0, 0), number(id, 2), number(0, 2), text(`${type}\0`), ...more);
  const info = box(
    "iinf",
    number(0, 4),
    number(3, 2),
    entry(1, "hvc1"),
    entry(2, "Exif"),
    entry(3, "mime", text("application/rdf+xml\0")),
  );
  const half = Math.floor(written.length / 2);
  const places = (from: number) => {
    const place = (id: number, ways: number, ...pieces: ReadonlyArray<readonly [at: number, size: number]>) =>
      joined([
        number(id, 2),
        number(ways, 2),
        number(0, 2),
        number(pieces.length, 2),
        ...Array.map(pieces, ([at, size]) => joined([number(at, 4), number(size, 4)])),
      ]);
    const last = from + picture.length + known.length;
    return box(
      "iloc",
      bytes(1, 0, 0, 0, 0x44, 0),
      number(3, 2),
      place(1, 0, [from, picture.length]),
      place(2, 0, [from + picture.length, known.length]),
      isBeside ? place(3, 1, [0, written.length]) : place(3, 0, [last, half], [last + half, written.length - half]),
    );
  };
  const before = (from: number) =>
    joined([
      box("ftyp", text(`${brand}\0\0\0\0mif1${brand}`)),
      box("meta", number(0, 4), info, places(from), ...(isBeside ? [box("idat", written)] : [])),
    ]);
  const content = joined([picture, known, ...(isBeside ? [] : [written])]);
  // Its length does not depend on the numbers in it.
  return joined([before(before(0).length + 8), box("mdat", content)]);
};

const gps = "52.5200 N, Ada Lovelace";
/** That, or as much of nothing. */
const stray = (isTold: boolean) => (isTold ? text(gps) : new Uint8Array(gps.length));
/** A box that tells of a photo, or one that is free. */
const aside = (name: string, isTold: boolean) => box(isTold ? name : "free", stray(isTold));

const place = (id: number, from: number, size: number) =>
  joined([number(id, 2), number(0, 2), number(1, 2), number(from, 4), number(size, 4)]);

/** A photo that tells of itself wherever there is room for that, and the same without it. */
const strange = (kinds: string, isTold: boolean) => {
  const picture = text("the picture itself");
  const entry = (id: number, type: string) =>
    box(
      "infe",
      bytes(2, 0, 0, 0),
      number(id, 2),
      number(0, 2),
      text(`${type}${isTold ? gps : String.repeat(gps.length)(" ")}\0`),
    );
  const before = (from: number) =>
    joined([
      box("ftyp", text(`${String.takeLeft(4)(kinds)}\0\0\0\0${kinds}`)),
      box(
        "meta",
        number(0, 4),
        box("iinf", number(0, 4), number(2, 2), entry(1, "hvc1"), entry(2, "uri ")),
        box(
          "iloc",
          bytes(0, 0, 0, 0, 0x44, 0),
          number(2, 2),
          place(1, from + gps.length, picture.length),
          place(2, from + gps.length + picture.length, gps.length),
        ),
        box("iprp", box("ipco", box("ispe", number(0, 4), number(640, 4), number(480, 4)), aside("udes", isTold))),
        aside("xml ", isTold),
      ),
    ]);
  return joined([
    before(before(0).length + 8),
    // Some bytes belong to no part, and what is behind the last box is none.
    box("mdat", stray(isTold), picture, stray(isTold), stray(isTold)),
    aside("uuid", isTold),
    aside("mpvd", isTold),
    aside("free", isTold),
    isTold ? text(gps) : box("free", new Uint8Array(gps.length - 8)),
  ]);
};

/** Some pictures that move, whose boxes are those of a film. */
const sequence = (isTold: boolean) => {
  const times = isTold ? number(0xe000_0000, 4) : number(0, 4);
  const head = (name: string) => box(name, number(0, 4), times, times, number(1000, 4));
  const media = box("mdia", head("mdhd"), box("minf", box("stbl", box("stsd", number(0, 8)))));
  return joined([
    box("ftyp", text("avis\0\0\0\0avismsf1")),
    box("moov", head("mvhd"), box("trak", head("tkhd"), media, aside("meta", isTold)), aside("udta", isTold)),
    // Where in it each picture lies is not looked up.
    box("mdat", text("the pictures")),
  ]);
};

/** A GIF of one pixel. */
const gif = (...told: ReadonlyArray<Uint8Array>) =>
  joined([
    text("GIF89a"),
    bytes(1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 0xff, 0xff, 0xff),
    bytes(0x21, 0xff, 11),
    text("NETSCAPE2.0"),
    bytes(3, 1, 0, 0, 0),
    ...told,
    bytes(0x21, 0xf9, 4, 0, 0, 0, 0, 0),
    bytes(0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0),
    bytes(0x3b),
  ]);

/** What is kept of a file that comes in two pieces. */
const plainer = (file: Uint8Array) =>
  Stream.mkUint8Array(withoutTraces(Stream.make(file.subarray(0, 5), file.subarray(5))));

const sizes = (type: PictureType, whole: Uint8Array) => Option.getOrNull(measuresOf(type, whole));

layer(World.layer, { buildPerTest: true })("What pictures tell", (test) => {
  test("a photo keeps what shows it and how it is held, and not where it was taken or by whom", () => {
    const kept = plain["image/jpeg"](photo(6));
    const held = joined([
      bytes(0xff, 0xe1, 0, 34),
      text("Exif\0\0MM\0*"),
      number(8, 4),
      number(1, 2),
      joined([number(0x0112, 2), number(3, 2), number(1, 4), number(6, 2), number(0, 2)]),
      number(0, 4),
    ]);
    assert.deepStrictEqual(kept, joined([start, jfif, held, colours, tables, scan, tables, scan, end]));
    // One that is held as usual says nothing of it, and nothing is taken from what is plain already.
    const usual = plain["image/jpeg"](photo(1));
    assert.deepStrictEqual(usual, joined([start, jfif, colours, tables, scan, tables, scan, end]));
    assert.deepStrictEqual(plain["image/jpeg"](usual), usual);
    assert.deepStrictEqual(plain["image/jpeg"](kept), kept);
  });

  test("a photo that breaks off, or is none at all, is not read beyond its end", () => {
    const whole = photo(6);
    Array.forEach(Array.range(0, whole.length), (length) => {
      assert.isFalse(holds(plain["image/jpeg"](whole.subarray(0, length)), "52.5"));
    });
    const noise = joined([start, bytes(0xff, 0xe1, 0xff, 0xff), text("52.5200 N")]);
    assert.isFalse(holds(plain["image/jpeg"](noise), "52.5"));
    assert.deepStrictEqual(plain["image/png"](beginning), beginning);
  });

  test("each kind says how large it is as it is looked at", () => {
    // 640 pixels wide and 480 high, as each of them writes it.
    const frame = part(0xc2, bytes(8), number(480, 2), number(640, 2), bytes(3));
    // A table begins with a marker from the same range, and says nothing of that.
    const lying = (way: number) =>
      joined([start, jfif, exif(way), part(0xc4, number(7, 4), number(7, 4)), frame, scan, end]);
    const wide = { width: 640, height: 480 };
    const tall = { width: 480, height: 640 };
    assert.deepStrictEqual(sizes("image/jpeg", lying(1)), wide);
    assert.deepStrictEqual(sizes("image/jpeg", lying(3)), wide);
    assert.deepStrictEqual(sizes("image/jpeg", lying(6)), tall);
    assert.deepStrictEqual(sizes("image/jpeg", plain["image/jpeg"](lying(6))), tall);

    const two = (value: number) => number(value, 2).toReversed();
    assert.deepStrictEqual(sizes("image/gif", joined([text("GIF89a"), two(640), two(480)])), wide);
    const head = chunk("IHDR", joined([number(640, 4), number(480, 4), bytes(8, 6, 0, 0, 0)]));
    assert.deepStrictEqual(sizes("image/png", joined([beginning, head])), wide);

    const three = (value: number) => number(value, 3).toReversed();
    const canvas = webpPart("VP8X", joined([new Uint8Array(4), three(639), three(479)]));
    assert.deepStrictEqual(sizes("image/webp", webp(canvas)), wide);
    const lossless = webpPart("VP8L", joined([bytes(0x2f), little(639 | (479 << 14)), new Uint8Array(8)]));
    assert.deepStrictEqual(sizes("image/webp", webp(lossless)), wide);
    const usual = webpPart("VP8 ", joined([new Uint8Array(6), two(640), two(480), new Uint8Array(4)]));
    assert.deepStrictEqual(sizes("image/webp", webp(usual)), wide);

    // One that breaks off says nothing, and neither does any noise.
    Array.forEach(PictureType.literals, (type) => {
      Array.forEach([bytes(), bytes(0xff, 0xd8, 0xff), new Uint8Array(40)], (broken) => {
        assert.isNull(sizes(type, broken));
      });
    });
  });

  test("a PNG and a WebP keep what shows them alone", () => {
    const shown = [chunk("IHDR", number(1, 4)), chunk("gAMA", number(1, 4)), chunk("IDAT", number(1, 4))];
    const last = chunk("IEND", bytes());
    const told = [chunk("tEXt", text("Author\0Ada")), chunk("eXIf", text("52.5200 N")), chunk("vpAg", bytes(1))];
    assert.deepStrictEqual(
      plain["image/png"](joined([beginning, ...shown, ...told, last, text("52.5200 N")])),
      joined([beginning, ...shown, last]),
    );
    const canvas = (flags: number) => webpPart("VP8X", joined([bytes(flags), new Uint8Array(9)]));
    const image = webpPart("VP8 ", bytes(1, 2, 3));
    assert.deepStrictEqual(
      plain["image/webp"](
        webp(canvas(0b0001_1100), image, webpPart("EXIF", text("52.5")), webpPart("XMP ", text("<x/>"))),
      ),
      webp(canvas(0b0001_0000), image),
    );
  });

  test.effect(
    "a photo of an iPhone keeps its picture where it was, and says nothing of where and by whom it was taken",
    () =>
      Effect.gen(function* () {
        const picture = text("the picture itself");
        const known = joined([number(6, 4), text("Exif\0\0MM\0*"), number(8, 4), text("52.5200 N 13.4050 E")]);
        const written = text("<x:xmpmeta>Ada Lovelace</x:xmpmeta>");
        const nothing = joined([silence, new Uint8Array(known.length - silence.length)]);
        const spaces = text(String.repeat(written.length)(" "));
        yield* Effect.forEach(["heic", "mif1", "avif"], (brand) =>
          Effect.forEach([false, true], (isBeside) =>
            Effect.gen(function* () {
              const once = yield* plainer(heic(brand, picture, known, written, isBeside));
              assert.deepStrictEqual(once, heic(brand, picture, nothing, spaces, isBeside));
              assert.deepStrictEqual(yield* plainer(once), once);
            }),
          ),
        );
        // A film has boxes too, and is left as it is.
        const film = joined([box("ftyp", text("isom")), box("mdat", known)]);
        assert.deepStrictEqual(yield* plainer(film), film);
      }),
  );

  test.effect(
    "a photo of a telephone tells nothing in any other place either, and what shows it stays where it was",
    () =>
      Effect.gen(function* () {
        yield* Effect.forEach(["heicmif1", "avifmif1miaf", "avcimif1", "heixmif2"], (kinds) =>
          Effect.gen(function* () {
            const once = yield* plainer(strange(kinds, true));
            assert.deepStrictEqual(once, strange(kinds, false));
            assert.deepStrictEqual(yield* plainer(once), once);
          }),
        );
        assert.deepStrictEqual(yield* plainer(sequence(true)), sequence(false));
        const whole = strange("heicmif1", true);
        yield* Effect.forEach(Array.range(12, whole.length), (length) =>
          Effect.map(plainer(whole.subarray(0, length)), (file) => {
            assert.strictEqual(file.length, length);
            assert.isFalse(holds(file, "52.5"), `after ${length} bytes`);
          }),
        );
      }),
  );

  test("a GIF keeps its pictures and how they move, and no comment", () => {
    const comment = joined([bytes(0x21, 0xfe, gps.length), text(gps), bytes(0)]);
    const xmp = joined([bytes(0x21, 0xff, 11), text("XMP DataXMP"), bytes(gps.length), text(gps), bytes(0)]);
    const whole = joined([gif(comment, xmp), text(gps)]);
    assert.deepStrictEqual(plain["image/gif"](whole), gif());
    Array.forEach(Array.range(0, whole.length), (length) => {
      assert.isFalse(holds(plain["image/gif"](whole.subarray(0, length)), "52.5"));
    });
  });

  test.effect("a photo of an iPhone that breaks off, or that lies, is read as far as it goes", () =>
    Effect.gen(function* () {
      const whole = heic("heic", text("the picture"), exif(6), text("<x>52.5200 N</x>"));
      yield* Effect.forEach(Array.range(0, whole.length), (length) =>
        Effect.map(plainer(whole.subarray(0, length)), (file) => {
          assert.strictEqual(file.length, length);
        }),
      );
      // Every number in it is as large as can be, one after the other.
      yield* Effect.forEach(Array.range(12, 200), (at) =>
        Effect.map(plainer(joined([whole.subarray(0, at), bytes(0xff, 0xff), whole.subarray(at + 2)])), (file) => {
          assert.strictEqual(file.length, whole.length);
        }),
      );
    }),
  );

  test.effect("what people send is written without it, however it arrives, and what staff put up stays as it is", () =>
    Effect.gen(function* () {
      const whole = photo(6);
      const content = Stream.map(Stream.fromIterable(whole), (byte) => bytes(byte));
      const written = (purpose: FilePurpose, name = "rack.jpg") =>
        Effect.gen(function* () {
          const files = yield* Attachments.withFiles([{ name, content }], Effect.succeed, "accounts", purpose);
          const read = yield* Effect.forEach(files, (file) => Stream.mkUint8Array(Stores.contentOf(file)));
          assert.deepStrictEqual(
            Array.map(files, ({ size }) => size),
            Array.map(read, ({ length }) => length),
          );
          return joined(read);
        });
      assert.deepStrictEqual(yield* written("messages"), plain["image/jpeg"](whole));
      assert.deepStrictEqual(yield* written("pictures"), plain["image/jpeg"](whole));
      // Whatever its name says, a picture is one.
      assert.deepStrictEqual(yield* written("messages", "rack.txt"), plain["image/jpeg"](whole));
      assert.deepStrictEqual(yield* written("downloads"), whole);
    }),
  );

  test("a file that is made to keep wsctl busy is read as fast as any other", () => {
    // It says that it has as many entries as there can be, and has none.
    const boasting = part(0xe1, text("Exif\0\0MM\0*"), number(8, 4), number(0xffff, 2), number(0, 4));
    const files = [filled(1, boasting), filled(16, bytes(0)), filled(16, bytes(0xff, 0x01)), filled(16, part(0xe2))];
    const times = Array.map(files, (file) => {
      const before = performance.now();
      plain["image/jpeg"](file);
      return performance.now() - before;
    });
    assert.deepStrictEqual(
      Array.filter(times, (time) => time > 1000),
      [],
    );
  });

  test("a photo of an iPhone that is made to keep wsctl busy is read as fast as any other", () => {
    const known = (id: number) => box("infe", bytes(2, 0, 0, 0), number(id, 2), number(0, 2), text("Exif\0"));
    const lying = (info: ReadonlyArray<Uint8Array>, places: ReadonlyArray<Uint8Array>, megabytes: number) =>
      joined([
        box("ftyp", text("heic\0\0\0\0mif1heic")),
        box("meta", number(0, 4), box("iinf", number(0, 4), number(info.length, 2), ...info), box("iloc", ...places)),
        box("mdat", new Uint8Array(megabytes * 1024 * 1024)),
      ]);
    // Each part says that it lies in as many pieces as there can be, which take no room in the list.
    const crowded = lying(
      Array.makeBy(2000, (index) => known(1000 + index)),
      [bytes(0, 0, 0, 0, 0, 0), number(20, 2), ...Array.makeBy(20, (id) => joined([number(id, 4), number(0xffff, 2)]))],
      0,
    );
    // Each of many pieces is the whole file.
    const everywhere = joined([number(0, 4), number(0xffff_ffff, 4)]);
    const overlapping = lying(
      [known(1)],
      [
        bytes(0, 0, 0, 0, 0x44, 0),
        number(1, 2),
        joined([number(1, 2), number(0, 2), number(40_000, 2)]),
        ...Array.replicate(everywhere, 40_000),
      ],
      4,
    );
    // Everything in it is a kind of picture that it is, or a box, or a part.
    const boxes = joined([box("ftyp", text("heic\0\0\0\0")), ...Array.replicate(box("uuid"), 200_000)]);
    const kinds = box("ftyp", new Uint8Array(16 * 1024 * 1024));
    const parts = lying(Array.replicate(known(1), 60_000), [new Uint8Array(8)], 1);
    const times = Array.map([crowded, overlapping, boxes, kinds, parts], (file) => {
      const before = performance.now();
      const kept = Effect.runSync(Stream.mkUint8Array(withoutTraces(Stream.make(file))));
      assert.strictEqual(kept.length, file.length);
      return performance.now() - before;
    });
    assert.deepStrictEqual(
      Array.filter(times, (time) => time > 1000),
      [],
    );
  });

  test.effect("a picture of any kind that breaks off is kept as far as it goes", () =>
    Effect.gen(function* () {
      const canvas = webpPart("VP8X", joined([bytes(0b0001_1100), new Uint8Array(9)]));
      const moving = webp(canvas, webpPart("VP8 ", bytes(1, 2, 3)), webpPart("EXIF", text("52.5200 N")));
      const still = joined([
        beginning,
        chunk("IHDR", number(1, 4)),
        chunk("tEXt", text("52.5200 N")),
        chunk("IEND", bytes()),
      ]);
      yield* Effect.forEach([moving, still], (whole) =>
        Effect.forEach(Array.range(0, whole.length), (length) =>
          Effect.map(plainer(whole.subarray(0, length)), (file) => {
            assert.isFalse(holds(file, "52.5"));
          }),
        ),
      );
    }),
  );
});
