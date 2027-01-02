/**
 * A registry in memory. It reads the frames that it is sent, keeps domains, contacts and name servers, and answers as RFC 5730
 * to 5733 show, with other prefixes than they do. Its extensions are those of RFC 3915, 5910 and 8748.
 */
import { Failure, type Wires } from "@nmnmcc/wsctl/plugin";
import { converse } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Option, pipe, Record, Ref, Result, String } from "effect";
import { Xml } from "effect/encoding";

const objects = [
  "urn:ietf:params:xml:ns:domain-1.0",
  "urn:ietf:params:xml:ns:contact-1.0",
  "urn:ietf:params:xml:ns:host-1.0",
];
export const rgp = "urn:ietf:params:xml:ns:rgp-1.0";
export const secDNS = "urn:ietf:params:xml:ns:secDNS-1.1";
export const fee = "urn:ietf:params:xml:ns:epp:fee-1.0";

export const us = "ClientX";
export const them = "ClientY";
export const password = "a<b&c>\"d'";

export interface Domain {
  readonly owner: string;
  readonly statuses: ReadonlyArray<string>;
  readonly phases: ReadonlyArray<string>;
  readonly registrant: string | null;
  readonly contacts: ReadonlyArray<string>;
  /** As they stand in `ns`. */
  readonly nameservers: ReadonlyArray<string>;
  readonly expiresAt: string;
  readonly updatedAt: string | null;
  readonly code: string | null;
  readonly keys: ReadonlyArray<string>;
  readonly request: { readonly by: string; readonly status: string } | null;
}

export const someDomain: Domain = {
  owner: us,
  statuses: ["ok"],
  phases: [],
  registrant: null,
  contacts: [],
  nameservers: [],
  expiresAt: "2027-03-01T22:00:00.0Z",
  updatedAt: null,
  code: "2fooBAR",
  keys: [],
  request: null,
};

interface Contact {
  /** The registrar that has made it. One of `nobody` is shown to none but them. */
  readonly owner: string;
  /** All that it was made of, but its ID and its code. */
  readonly parts: string;
}

interface State {
  readonly domains: Readonly<Record<string, Domain>>;
  readonly contacts: Readonly<Record<string, Contact>>;
  readonly hosts: Readonly<Record<string, ReadonlyArray<string>>>;
}

/** What a registry is like, and what goes wrong there. */
export interface Nature {
  readonly domains?: Readonly<Record<string, Partial<Domain>>>;
  readonly contacts?: Readonly<Record<string, Contact>>;
  readonly hosts?: Readonly<Record<string, ReadonlyArray<string>>>;
  readonly objects?: ReadonlyArray<string>;
  readonly extensions?: ReadonlyArray<string>;
  readonly password?: string;
  /** Takes its time with whatever is registered. */
  readonly isSlow?: boolean;
  /** Wants to know how a domain came to be restored. */
  readonly wantsReport?: boolean;
  /** Gives contacts IDs of its own. */
  readonly numbersContacts?: boolean;
  /** What a year of a name costs that is not like the others. */
  readonly premium?: Readonly<Record<string, string>>;
  /** Does what it is asked with these commands, such as `create domain`, whose answers then get lost once. */
  readonly loses?: ReadonlyArray<string>;
  /** Answers commands with something else. */
  readonly says?: (command: string) => Uint8Array | null;
  readonly greets?: Uint8Array;
}

const encoder = new TextEncoder();

/** A document after a length, which is the right one unless the test says another. */
export const framed = (document: string, length = encoder.encode(document).length + 4): Uint8Array => {
  const bytes = encoder.encode(document);
  const frame = new Uint8Array(bytes.length + 4);
  new DataView(frame.buffer).setUint32(0, length);
  frame.set(bytes, 4);
  return frame;
};

const escaped = (text: string): string =>
  pipe(text, String.replaceAll("&", "&amp;"), String.replaceAll("<", "&lt;"), String.replaceAll(">", "&gt;"));

const texts = {
  1000: "Command completed successfully",
  1001: "Command completed successfully; action pending",
  1500: "Command completed successfully; ending session",
  2105: "Object is not eligible for renewal",
  2200: "Authentication error",
  2201: "Authorization error",
  2202: "Invalid authorization information",
  2300: "Object pending transfer",
  2301: "Object not pending transfer",
  2302: "Object exists",
  2303: "Object does not exist",
  2304: "Object status prohibits operation",
  2305: "Object association prohibits operation",
  2306: "Parameter value policy error",
  2307: "Unimplemented object service",
} as const;

interface Said {
  readonly code: keyof typeof texts;
  readonly data?: string;
  readonly extension?: string;
}

export const response = (
  code: number,
  text: string,
  {
    data = "",
    extension = "",
    transaction = "",
  }: { readonly data?: string; readonly extension?: string; readonly transaction?: string } = {},
): string =>
  `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<e:epp xmlns:e="urn:ietf:params:xml:ns:epp-1.0"><e:response><e:result code="${code}"><e:msg lang="en">${text}</e:msg></e:result>${
    data === "" ? "" : `<e:resData>${data}</e:resData>`
  }${extension === "" ? "" : `<e:extension>${extension}</e:extension>`}<e:trID>${
    transaction === "" ? "" : `<e:clTRID>${transaction}</e:clTRID>`
  }<e:svTRID>54321-XYZ</e:svTRID></e:trID></e:response></e:epp>`;

export const greeting = (
  some: ReadonlyArray<string> = objects,
  extensions: ReadonlyArray<string> = [rgp, secDNS, fee],
): string =>
  `<?xml version="1.0" encoding="UTF-8"?>
<epp xmlns="urn:ietf:params:xml:ns:epp-1.0"><greeting><svID>Example EPP server</svID><svDate>2027-01-01T22:00:00.0Z</svDate>
<svcMenu><version>1.0</version><lang>en</lang><lang>fr</lang>${Array.join(
    Array.map(some, (uri) => `<objURI>${uri}</objURI>`),
    "",
  )}<svcExtension>${Array.join(
    Array.map(extensions, (uri) => `<extURI>${uri}</extURI>`),
    "",
  )}</svcExtension></svcMenu><dcp><access><all/></access></dcp></greeting></epp>`;

const childrenOf = (parent: Xml.Element, name: string) => Xml.children(parent, `{*}${name}`);
const child = (parent: Xml.Element, ...path: ReadonlyArray<string>): Option.Option<Xml.Element> =>
  Array.reduce(path, Option.some(parent), (found, name) => Option.flatMap(found, Xml.child(`{*}${name}`)));
const textAt = (parent: Xml.Element, ...path: ReadonlyArray<string>): string =>
  Option.match(child(parent, ...path), { onNone: () => "", onSome: Xml.text });

/** An element as text again, without prefixes, so that tests can compare it. */
export const shown = (one: Xml.Element | string): string => {
  if (String.isString(one)) return escaped(one);
  const name = one.localName ?? one.name;
  const attributes = pipe(
    Record.toEntries(one.attributes),
    Array.filter(([key]) => !String.startsWith("xmlns")(key)),
    Array.map(([key, value]) => ` ${key}="${value}"`),
    Array.join(""),
  );
  return `<${name}${attributes}>${Array.join(Array.map(one.children, shown), "")}</${name}>`;
};

const within = (one: Option.Option<Xml.Element>, name: string): ReadonlyArray<string> =>
  Option.match(one, { onNone: () => [], onSome: (parent) => Array.map(childrenOf(parent, name), shown) });

const statusesIn = (one: Option.Option<Xml.Element>): ReadonlyArray<string> =>
  Option.match(one, {
    onNone: () => [],
    onSome: (parent) => Array.map(childrenOf(parent, "status"), ({ attributes }) => attributes["s"] ?? ""),
  });

const without = <A>(all: ReadonlyArray<A>, some: ReadonlyArray<A>) => Array.difference(all, some);

/** What was asked in a document: the verb, the object, and the element of both. */
interface Asked {
  readonly command: string;
  readonly verb: Xml.Element;
  readonly object: Xml.Element;
  readonly extension: Option.Option<Xml.Element>;
  readonly transaction: string;
}

const askedIn = (document: Uint8Array): Asked => {
  const root = Result.getOrThrow(Xml.parse(document.slice(4), { namespaces: "strict" }));
  const command = Option.getOrThrow(child(root, "command"));
  const verb = Option.getOrThrow(Xml.child(command, "*"));
  const object = Option.getOrElse(Xml.child(verb, "*"), () => verb);
  const isPlain = verb.localName === "login" || verb.localName === "logout";
  const kind = /:(\w+)-1\.0$/.exec(object.namespace ?? "")?.[1] ?? "";
  const operation = verb.attributes["op"];
  return {
    command: isPlain ? verb.name : `${verb.name}${operation === undefined ? "" : ` ${operation}`} ${kind}`,
    verb,
    object,
    extension: child(command, "extension"),
    transaction: textAt(command, "clTRID"),
  };
};

const nextYear = (moment: string, years: number): string =>
  `${Number(String.slice(0, 4)(moment)) + years}${String.slice(4)(moment)}`;

const domainData = (name: string, domain: Domain, hosts: State["hosts"]): string => `
<d:infData xmlns:d="urn:ietf:params:xml:ns:domain-1.0"><d:name>${name}</d:name><d:roid>EXAMPLE1-REP</d:roid>${Array.join(
  Array.map(domain.statuses, (status) => `<d:status s="${status}"/>`),
  "",
)}${domain.registrant === null ? "" : `<d:registrant>${domain.registrant}</d:registrant>`}${Array.join(
  Array.map(domain.contacts, inDomain),
  "",
)}${domain.nameservers.length === 0 ? "" : `<d:ns>${Array.join(Array.map(domain.nameservers, inDomain), "")}</d:ns>`}${Array.join(
  pipe(
    Record.keys(hosts),
    Array.filter(String.endsWith(`.${name}`)),
    Array.map((host) => `<d:host>${host}</d:host>`),
  ),
  "",
)}<d:clID>${domain.owner}</d:clID><d:crID>${domain.owner}</d:crID><d:crDate>2026-03-01T22:00:00.0Z</d:crDate>${
  domain.updatedAt === null ? "" : `<d:upDate>${domain.updatedAt}</d:upDate>`
}<d:exDate>${domain.expiresAt}</d:exDate>${
  domain.owner === us && domain.code !== null ? `<d:authInfo><d:pw>${escaped(domain.code)}</d:pw></d:authInfo>` : ""
}</d:infData>`;

/** What `shown` has made of an element, in the namespace of domains again. */
function inDomain(element: string): string {
  return String.replaceAll(/<(\/?)(\w)/g, "<$1d:$2")(element);
}

const transferData = (name: string, { expiresAt, owner, request }: Domain): string =>
  `<d:trnData xmlns:d="urn:ietf:params:xml:ns:domain-1.0"><d:name>${name}</d:name><d:trStatus>${request?.status}</d:trStatus><d:reID>${request?.by}</d:reID><d:reDate>2026-12-30T22:00:00.0Z</d:reDate><d:acID>${owner}</d:acID><d:acDate>2027-01-04T22:00:00.0Z</d:acDate><d:exDate>${expiresAt}</d:exDate></d:trnData>`;

const extensionData = ({ keys, phases }: Domain): string =>
  `${
    phases.length === 0
      ? ""
      : `<r:infData xmlns:r="${rgp}">${Array.join(
          Array.map(phases, (phase) => `<r:rgpStatus s="${phase}"/>`),
          "",
        )}</r:infData>`
  }${keys.length === 0 ? "" : `<s:infData xmlns:s="${secDNS}">${String.replaceAll(/<(\/?)(\w)/g, "<$1s:$2")(Array.join(keys, ""))}</s:infData>`}`;

/** What a name server was called, as an object or as a part of the domain. */
const nameOfServer = (server: string): string => /<host(?:Obj|Name)>([^<]+)</.exec(server)?.[1] ?? "";

export const registry = Effect.fnUntraced(function* (nature: Nature = {}) {
  const extensions = nature.extensions ?? [rgp, secDNS, fee];
  const state = yield* Ref.make<State>({
    domains: Record.map(nature.domains ?? {}, (domain) => ({ ...someDomain, ...domain })),
    contacts: nature.contacts ?? {},
    hosts: nature.hosts ?? {},
  });
  const asked = yield* Ref.make<ReadonlyArray<Asked>>([]);
  const told = yield* Ref.make(0);
  const listeners = yield* Ref.make<ReadonlyArray<Wires.Listener>>([]);
  const lost = yield* Ref.make(nature.loses ?? []);

  const kept = (name: string, domain: Domain) =>
    Ref.update(state, (before) => ({ ...before, domains: { ...before.domains, [name]: domain } }));

  const ofDomain = Effect.fnUntraced(function* ({ extension, object, verb }: Asked): Effect.fn.Return<Said> {
    const name = textAt(object, "name");
    const { contacts, domains, hosts } = yield* Ref.get(state);
    const prices = nature.premium ?? {};
    const charged = pipe(
      Array.fromOption(extension),
      Array.flatMap(({ children }) => children),
      Array.findFirst((one): one is Xml.Element => !String.isString(one) && one.namespace === fee),
    );
    /** Whoever does not say what they pay does not get a name that costs more. */
    const isPaid =
      prices[name] === undefined ||
      Number(
        textAt(
          Option.getOrElse(charged, () => object),
          "fee",
        ),
      ) === Number(prices[name]);
    const domain = domains[name];
    if (verb.name === "check") {
      const names = Array.map(childrenOf(object, "name"), Xml.text);
      const isPriced = Option.isSome(Option.flatMap(extension, (one) => child(one, "check")));
      return {
        code: 1000,
        data: `<d:chkData xmlns:d="urn:ietf:params:xml:ns:domain-1.0">${Array.join(
          Array.map(names, (one) => {
            const isFree = domains[one] === undefined && (isPriced || prices[one] === undefined);
            return `<d:cd><d:name avail="${isFree ? 1 : 0}">${String.toUpperCase(one)}</d:name>${isFree ? "" : "<d:reason>In use</d:reason>"}</d:cd>`;
          }),
          "",
        )}</d:chkData>`,
        extension: isPriced
          ? `<f:chkData xmlns:f="${fee}"><f:currency>USD</f:currency>${Array.join(
              Array.map(names, (one) => {
                const price = prices[one];
                const amount = `<f:period unit="y">1</f:period><f:fee>${price ?? "5.00"}</f:fee>`;
                return `<f:cd avail="1"><f:objID>${one}</f:objID><f:class>${price === undefined ? "standard" : "premium"}</f:class>${Array.join(
                  Array.map(
                    ["create", "renew", "restore"],
                    (command) => `<f:command name="${command}">${amount}</f:command>`,
                  ),
                  "",
                )}</f:cd>`;
              }),
              "",
            )}</f:chkData>`
          : "",
      };
    }
    if (verb.name === "create") {
      if (domain !== undefined) return { code: 2302 };
      if (!isPaid) return { code: 2306 };
      const registrant = textAt(object, "registrant") || null;
      const others = within(Option.some(object), "contact");
      const ids = [...Array.fromNullishOr(registrant), ...Array.map(others, String.replaceAll(/<[^>]*>/g, ""))];
      const ns = child(object, "ns");
      const servers = [...within(ns, "hostObj"), ...within(ns, "hostAttr")];
      const isKnown =
        Array.every(ids, (id) => contacts[id] !== undefined) &&
        Array.every(within(ns, "hostObj"), (server) => hosts[nameOfServer(server)] !== undefined);
      if (!isKnown) return { code: 2303 };
      yield* kept(name, {
        ...someDomain,
        statuses: [nature.isSlow === true ? "pendingCreate" : "ok"],
        registrant,
        contacts: others,
        nameservers: servers,
        expiresAt: nextYear("2027-01-01T22:00:00.0Z", Number(textAt(object, "period"))),
        code: textAt(object, "authInfo", "pw"),
      });
      return { code: nature.isSlow === true ? 1001 : 1000 };
    }
    if (domain === undefined) return { code: 2303 };
    if (verb.name === "info") {
      return { code: 1000, data: domainData(name, domain, hosts), extension: extensionData(domain) };
    }
    const operation = verb.attributes["op"];
    if (operation === "query") {
      return domain.request === null ? { code: 2301 } : { code: 1000, data: transferData(name, domain) };
    }
    if (operation === "cancel") {
      if (domain.request?.by !== us || domain.request.status !== "pending") return { code: 2301 };
      const request = { by: us, status: "clientCancelled" };
      yield* kept(name, { ...domain, statuses: ["ok"], request });
      return { code: 1000, data: transferData(name, { ...domain, request }) };
    }
    if (operation === "request") {
      if (domain.request?.status === "pending") return { code: 2300 };
      if (textAt(object, "authInfo", "pw") !== domain.code) return { code: 2202 };
      const request = { by: us, status: "pending" };
      yield* kept(name, { ...domain, statuses: ["pendingTransfer"], request });
      return { code: 1001, data: transferData(name, { ...domain, request }) };
    }
    if (domain.owner !== us) return { code: 2201 };
    if (verb.name === "delete") {
      yield* kept(name, { ...domain, statuses: ["pendingDelete"], phases: ["redemptionPeriod"] });
      return { code: 1001 };
    }
    if (verb.name === "renew") {
      if (textAt(object, "curExpDate") !== String.slice(0, 10)(domain.expiresAt)) return { code: 2306 };
      if (!isPaid) return { code: 2306 };
      yield* kept(name, { ...domain, expiresAt: nextYear(domain.expiresAt, Number(textAt(object, "period"))) });
      return { code: 1000 };
    }
    const restore = Option.flatMap(extension, (one) => child(one, "update", "restore"));
    if (Option.isSome(restore)) {
      if (!isPaid && restore.value.attributes["op"] === "request") return { code: 2306 };
      const isWaiting = nature.wantsReport === true && restore.value.attributes["op"] === "request";
      yield* kept(name, {
        ...domain,
        statuses: [isWaiting ? "pendingDelete" : "ok"],
        phases: isWaiting ? ["pendingRestore"] : [],
      });
      return { code: 1000 };
    }
    const added = child(object, "add");
    const removed = child(object, "rem");
    const serversIn = (one: Option.Option<Xml.Element>) => {
      const ns = Option.flatMap(one, (parent) => child(parent, "ns"));
      return [...within(ns, "hostObj"), ...within(ns, "hostAttr")];
    };
    if (Array.some(serversIn(added), (one) => /Obj/.test(one) && hosts[nameOfServer(one)] === undefined)) {
      return { code: 2303 };
    }
    const secured = Option.flatMap(extension, (one) => child(one, "update"));
    yield* kept(name, {
      ...domain,
      statuses: [...without(domain.statuses, statusesIn(removed)), ...statusesIn(added)],
      registrant: textAt(object, "chg", "registrant") || domain.registrant,
      contacts: [...without(domain.contacts, within(removed, "contact")), ...within(added, "contact")],
      nameservers: [...without(domain.nameservers, serversIn(removed)), ...serversIn(added)],
      code: textAt(object, "chg", "authInfo", "pw") || domain.code,
      keys: [
        ...without(
          domain.keys,
          within(
            Option.flatMap(secured, (one) => child(one, "rem")),
            "dsData",
          ),
        ),
        ...within(
          Option.flatMap(secured, (one) => child(one, "add")),
          "dsData",
        ),
      ],
    });
    return { code: 1000 };
  });

  const ofContact = Effect.fnUntraced(function* ({ object, verb }: Asked): Effect.fn.Return<Said> {
    const { contacts, domains } = yield* Ref.get(state);
    const id =
      nature.numbersContacts === true && verb.name === "create" ? `C${Record.size(contacts)}-EX` : textAt(object, "id");
    const contact = contacts[id];
    if (verb.name === "create") {
      if (contact !== undefined) return { code: 2302 };
      const parts = pipe(
        Array.filter(object.children, (one): one is Xml.Element => !String.isString(one)),
        Array.filter(({ localName }) => localName !== "id" && localName !== "authInfo"),
        Array.map(shown),
        Array.join(""),
      );
      yield* Ref.update(state, (before) => ({
        ...before,
        contacts: { ...before.contacts, [id]: { owner: us, parts } },
      }));
      return {
        code: 1000,
        data: `<c:creData xmlns:c="urn:ietf:params:xml:ns:contact-1.0"><c:id>${id}</c:id><c:crDate>2027-01-01T22:00:00.0Z</c:crDate></c:creData>`,
      };
    }
    if (contact === undefined) return { code: 2303 };
    if (contact.owner === "nobody") return { code: 2201 };
    if (verb.name === "info") {
      return {
        code: 1000,
        data: `<c:infData xmlns:c="urn:ietf:params:xml:ns:contact-1.0"><c:id>${id}</c:id><c:roid>SH8013-REP</c:roid><c:status s="linked"/>${String.replaceAll(/<(\/?)(\w)/g, "<$1c:$2")(contact.parts)}<c:clID>${contact.owner}</c:clID></c:infData>`,
      };
    }
    const isLinked = Array.some(
      Record.values(domains),
      (one) => one.registrant === id || Array.some(one.contacts, String.includes(`>${id}<`)),
    );
    if (isLinked) return { code: 2305 };
    yield* Ref.update(state, (before) => ({ ...before, contacts: Record.remove(before.contacts, id) }));
    return { code: 1000 };
  });

  const ofHost = Effect.fnUntraced(function* ({ object, verb }: Asked): Effect.fn.Return<Said> {
    const name = textAt(object, "name");
    const { domains, hosts } = yield* Ref.get(state);
    const addresses = hosts[name];
    const keep = (some: ReadonlyArray<string>) =>
      Ref.update(state, (before) => ({ ...before, hosts: { ...before.hosts, [name]: some } }));
    if (verb.name === "check") {
      return {
        code: 1000,
        data: `<h:chkData xmlns:h="urn:ietf:params:xml:ns:host-1.0">${Array.join(
          Array.map(
            childrenOf(object, "name"),
            (one) =>
              `<h:cd><h:name avail="${hosts[Xml.text(one)] === undefined ? "true" : "false"}">${Xml.text(one)}</h:name></h:cd>`,
          ),
          "",
        )}</h:chkData>`,
      };
    }
    if (verb.name === "create") {
      if (addresses !== undefined) return { code: 2302 };
      yield* keep(within(Option.some(object), "addr"));
      return { code: 1000 };
    }
    if (addresses === undefined) return { code: 2303 };
    if (verb.name === "info") {
      return {
        code: 1000,
        data: `<h:infData xmlns:h="urn:ietf:params:xml:ns:host-1.0"><h:name>${name}</h:name><h:status s="ok"/>${String.replaceAll("200c:417a", "200C:417A")(String.replaceAll(/<(\/?)(\w)/g, "<$1h:$2")(Array.join(addresses, "")))}<h:clID>${us}</h:clID></h:infData>`,
      };
    }
    if (verb.name === "update") {
      yield* keep([
        ...without(addresses, within(child(object, "rem"), "addr")),
        ...within(child(object, "add"), "addr"),
      ]);
      return { code: 1000 };
    }
    if (
      Array.some(Record.values(domains), (one) =>
        Array.some(one.nameservers, (server) => nameOfServer(server) === name),
      )
    ) {
      return { code: 2305 };
    }
    yield* Ref.update(state, (before) => ({ ...before, hosts: Record.remove(before.hosts, name) }));
    return { code: 1000 };
  });

  const loggedIn = ({ verb }: Asked): Said => {
    const services = Option.getOrThrow(child(verb, "svcs"));
    const spoken = [
      ...Array.map(childrenOf(services, "objURI"), Xml.text),
      ...Option.match(child(services, "svcExtension"), {
        onNone: () => [],
        onSome: (one) => Array.map(childrenOf(one, "extURI"), Xml.text),
      }),
    ];
    if (without(spoken, [...(nature.objects ?? objects), ...extensions]).length > 0) return { code: 2307 };
    const isRight = textAt(verb, "clID") === us && textAt(verb, "pw") === (nature.password ?? password);
    return { code: isRight ? 1000 : 2200 };
  };

  const answerTo = (one: Asked): Effect.Effect<Said> => {
    if (one.command === "login") return Effect.succeed(loggedIn(one));
    if (one.command === "logout") return Effect.succeed({ code: 1500 });
    if (String.endsWith(" domain")(one.command)) return ofDomain(one);
    return String.endsWith(" contact")(one.command) ? ofContact(one) : ofHost(one);
  };

  const wires = converse((listener) =>
    Effect.as(Ref.update(listeners, Array.append(listener)), {
      greeting: nature.greets ?? framed(greeting(nature.objects ?? objects, extensions)),
      answer: Effect.fnUntraced(function* (sent: Uint8Array) {
        // Whoever counts wrong would be cut off by a real one.
        if (new DataView(sent.buffer, sent.byteOffset).getUint32(0) !== sent.length) {
          return yield* Failure.unreachable("The length is wrong.");
        }
        const one = askedIn(sent);
        yield* Ref.update(asked, Array.append(one));
        const instead = nature.says?.(one.command) ?? null;
        if (instead !== null) return instead;
        const { code, ...said } = yield* answerTo(one);
        const isLost = Array.contains(yield* Ref.get(lost), one.command);
        yield* Ref.update(
          lost,
          Array.filter((command) => command !== one.command),
        );
        return isLost
          ? new Uint8Array()
          : framed(response(code, texts[code], { ...said, transaction: one.transaction }));
      }),
    }),
  );

  return {
    wires,
    /** Everything that it was asked since the last time, without coming and going. */
    commands: Effect.gen(function* () {
      const all = yield* Ref.get(asked);
      const before = yield* Ref.getAndSet(told, all.length);
      return pipe(
        Array.map(Array.drop(all, before), ({ command }) => command),
        Array.filter((command) => command !== "login" && command !== "logout"),
      );
    }),
    asked: Ref.get(asked),
    listeners: Ref.get(listeners),
    state: Ref.get(state),
    change: (name: string, changes: Partial<Domain>) =>
      Ref.update(state, (before) => ({
        ...before,
        domains: { ...before.domains, [name]: { ...someDomain, ...before.domains[name], ...changes } },
      })),
  };
});
