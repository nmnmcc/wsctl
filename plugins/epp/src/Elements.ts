/**
 * The documents of EPP. Each element belongs to the namespace of the protocol, of a kind of object or of an extension. Servers
 * choose the prefixes of their own answers, so what is read is known by its namespace, and never by how it is written.
 */
import { Failure, Xml } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, pipe, Result, String } from "effect";
import { Xml as Reading } from "effect/encoding";

export type Element = Reading.Element;

/** What the driver knows of EPP, by the names that the standards give in their examples. */
export const namespaces = {
  epp: "urn:ietf:params:xml:ns:epp-1.0",
  domain: "urn:ietf:params:xml:ns:domain-1.0",
  contact: "urn:ietf:params:xml:ns:contact-1.0",
  host: "urn:ietf:params:xml:ns:host-1.0",
  /** What becomes of a domain that was deleted (RFC 3915). */
  rgp: "urn:ietf:params:xml:ns:rgp-1.0",
  /** With which keys it is signed (RFC 5910). */
  secDNS: "urn:ietf:params:xml:ns:secDNS-1.1",
  /** What is charged (RFC 8748). */
  fee: "urn:ietf:params:xml:ns:epp:fee-1.0",
} as const;
export type Prefix = keyof typeof namespaces;

export const { element } = Xml;

export const having = (attributes: Readonly<Record<string, string>>, one: Element): Element => ({
  ...one,
  attributes: { ...one.attributes, ...attributes },
});

/** An element that says to which namespace it and all in it belong. */
export const rooted = (prefix: Prefix, name: string, ...children: Element["children"]): Element =>
  having({ [`xmlns:${prefix}`]: namespaces[prefix] }, element(`${prefix}:${name}`, ...children));

/** An element if there is anything to put into it. */
export const unlessEmpty = (name: string, children: Element["children"]): ReadonlyArray<Element> =>
  Array.isReadonlyArrayNonEmpty(children) ? [element(name, ...children)] : [];

const encoder = new TextEncoder();

/** A document in bytes. What somebody entered stays text in it, whatever it looks like. */
export const written = (child: Element): Effect.Effect<Uint8Array, Failure.ModuleError> =>
  Xml.write(having({ xmlns: namespaces.epp }, element("epp", child))).pipe(
    Effect.map((text) => encoder.encode(text)),
    Effect.catch(() => Failure.refused("Something of it has characters that cannot be told to a registry.")),
  );

/**
 * What a server says. No document of EPP declares anything of its own, so one that does is not read at all, whatever it
 * declares.
 */
export const read = (bytes: Uint8Array): Effect.Effect<Element, Failure.ModuleError> =>
  String.includes("<!DOCTYPE")(new TextDecoder().decode(bytes))
    ? Failure.undocumented
    : Result.match(Reading.parse(bytes, { namespaces: "strict" }), {
        onFailure: () => Failure.undocumented,
        onSuccess: (root) =>
          root.namespace === namespaces.epp && root.localName === "epp" ? Effect.succeed(root) : Failure.undocumented,
      });

const nameIn = (prefix: Prefix, name: string) => `{${namespaces[prefix]}}${name}`;

export const childrenOf = (parent: Element, prefix: Prefix, name: string): ReadonlyArray<Element> =>
  Reading.children(parent, nameIn(prefix, name));

/** The first element at the end of a path. */
export const within = (parent: Element, prefix: Prefix, ...path: ReadonlyArray<string>): Option.Option<Element> =>
  Array.reduce(path, Option.some(parent), (found, name) => Option.flatMap(found, Reading.child(nameIn(prefix, name))));

export const textOf = (one: Element): string => String.trim(Reading.text(one));

/** The text at the end of a path, if there is any. */
export const textIn = (parent: Element, prefix: Prefix, ...path: ReadonlyArray<string>): string | undefined =>
  pipe(within(parent, prefix, ...path), Option.map(textOf), Option.filter(String.isNonEmpty), Option.getOrUndefined);

export const textsIn = (parent: Element, prefix: Prefix, name: string): ReadonlyArray<string> =>
  Array.map(childrenOf(parent, prefix, name), textOf);
