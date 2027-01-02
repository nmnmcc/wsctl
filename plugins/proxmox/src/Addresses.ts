/**
 * The addresses that the operator gives to a guest, as Proxmox writes them. A network card has one address of each version
 * at most, so each further one needs a card of its own.
 */
import type { Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Option, pipe, Record, String } from "effect";

/** A network card with what it has. */
export interface Seat {
  readonly card: number;
  readonly ipv4: Panel.GivenAddress | undefined;
  readonly ipv6: Panel.GivenAddress | undefined;
}

/** The cards for further addresses begin here, so that those that the template of a guest has stay what they are. */
const firstFurther = 16;

/** Proxmox knows cards up to this one. */
const last = 31;

/** How many addresses of a version a guest can have: one on its first card, and the others on cards of their own. */
export const most = last - firstFurther + 2;

/** Which card has which addresses. There is always the first one. */
export const seatsFor = (addresses: ReadonlyArray<Panel.GivenAddress>): Array.NonEmptyReadonlyArray<Seat> => {
  const of = (family: Panel.GivenAddress["family"]) => Array.filter(addresses, (address) => address.family === family);
  const [ipv4, ipv6] = [of("IPv4"), of("IPv6")];
  return Array.makeBy(Math.max(ipv4.length, ipv6.length, 1), (index) => ({
    card: index === 0 ? 0 : firstFurther + index - 1,
    ipv4: ipv4[index],
    ipv6: ipv6[index],
  }));
};

const written = (parts: Readonly<Record<string, string>>): string =>
  Array.join(
    Array.map(Record.toEntries(parts), ([name, value]) => `${name}=${value}`),
    ",",
  );

/** What a guest sends elsewhere goes by its first card. */
const partsOf = ({ card, ipv4, ipv6 }: Seat, isDynamic: boolean): Readonly<Record<string, string>> => ({
  ...(ipv4 === undefined ? (isDynamic && card === 0 ? { ip: "dhcp" } : {}) : { ip: `${ipv4.ip}/${ipv4.prefixLength}` }),
  ...(ipv4 === undefined || card > 0 ? {} : { gw: ipv4.gateway }),
  ...(ipv6 === undefined ? {} : { ip6: `${ipv6.ip}/${ipv6.prefixLength}` }),
  ...(ipv6 === undefined || card > 0 ? {} : { gw6: ipv6.gateway }),
});

/**
 * The addresses of a card, as cloud-init and the cards of containers have them. Where the product does not count those of
 * IPv4, the first card asks for one (`isDynamic`).
 */
export const networkOf = (seat: Seat, isDynamic: boolean): string => written(partsOf(seat, isDynamic));

const readParts = (text: string): ReadonlyArray<readonly [name: string, value: string]> =>
  pipe(
    String.split(text, ","),
    Array.map((part) => {
      const [name, ...value] = String.split(part, "=");
      return [name, Array.join(value, "=")] as const;
    }),
  );

const without = (names: ReadonlyArray<string>) => (parts: ReadonlyArray<readonly [name: string, value: string]>) =>
  Record.fromEntries(Array.filter(parts, ([name]) => !Array.contains(names, name)));

/** The card of a container with these addresses, which is otherwise as it was, or a further one that is like its first. */
export const containerCard = (seat: Seat, isDynamic: boolean, former: string | undefined, first: string): string =>
  written({
    ...(former === undefined
      ? { ...without(["hwaddr", "ip", "gw", "ip6", "gw6"])(readParts(first)), name: `eth${seat.card}` }
      : without(["ip", "gw", "ip6", "gw6"])(readParts(former))),
    ...partsOf(seat, isDynamic),
  });

/** A further card of a virtual machine, which is like its first but for its number in the network. */
export const machineCard = (first: string): string => String.replace(/^(\w+)=[^,]*/u, "$1")(first);

/** The further cards that a guest has and does not need any more, with what cloud-init was told about them. */
export const spareParts = (configured: Readonly<Record<string, unknown>>, seats: ReadonlyArray<Seat>) =>
  Array.filter(Record.keys(configured), (name) =>
    Option.match(String.match(/^(?:net|ipconfig)(\d+)$/u)(name), {
      onNone: () => false,
      onSome: ([, digits = ""]) => {
        const card = Number.parseInt(digits, 10);
        return card >= firstFurther && !Array.some(seats, (seat) => seat.card === card);
      },
    }),
  );

/** The name of the list of addresses from which a guest may send on a card. Proxmox lets it send from no other one. */
export const filterOf = ({ card }: Seat): string => `ipfilter-net${card}`;
