/**
 * What gets through to a machine and from it, as security groups say it. Every mix has one group, which all machines of the
 * project share for which that is so. A new machine gets one as well, as a cloud lets nothing in without.
 */
import { Failure, type Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Result, Schema, String } from "effect";
import { HttpClientRequest } from "effect/http";

import type { Cloud } from "./Cloud.ts";

/** The names of the groups that wsctl makes begin with this. */
const prefix = "wsctl lets through ";

const Group = Schema.Struct({ id: Schema.String });
const Groups = Schema.Struct({ security_groups: Schema.Array(Group) });
const NewGroup = Schema.Struct({
  security_group: Schema.Struct({
    ...Group.fields,
    security_group_rules: Schema.Array(Schema.Struct({ id: Schema.String, direction: Schema.String })),
  }),
});
const Ports = Schema.Struct({ ports: Schema.Array(Schema.Struct({ id: Schema.String })) });

const connections: ReadonlyArray<Panel.MachineConnection> = ["outgoing", "ssh", "incoming"];

const nameFor = (passes: Panel.MachineConnections): string =>
  `${prefix}${
    Array.join(
      Array.filter(connections, (connection) => passes[connection]),
      ", ",
    ) || "nothing"
  }`;

const { bodyJsonUnsafe, delete: del, get, post, put } = HttpClientRequest;

const incoming = (protocol: string | null, from?: number, to?: number) =>
  Array.map(["IPv4", "IPv6"], (ethertype) => ({
    direction: "ingress",
    ethertype,
    protocol,
    ...(from !== undefined && { port_range_min: from, port_range_max: to ?? from }),
  }));

/** What a group lets in, and where a machine gets to although nothing goes out. A new group lets everything out by itself. */
const rulesFor = (passes: Panel.MachineConnections) => [
  ...(passes.incoming && passes.ssh ? incoming(null) : []),
  ...(passes.ssh && !passes.incoming ? incoming("tcp", 22) : []),
  ...(passes.incoming && !passes.ssh
    ? [
        ...incoming("tcp", 1, 21),
        ...incoming("tcp", 23, 65_535),
        ...incoming("udp"),
        ...incoming("gre"),
        ...incoming("esp"),
        { direction: "ingress", ethertype: "IPv4", protocol: "icmp" },
        { direction: "ingress", ethertype: "IPv6", protocol: "ipv6-icmp" },
      ]
    : []),
  // There cloud-init asks the cloud how the machine is to begin.
  ...(passes.outgoing
    ? []
    : [
        {
          direction: "egress",
          ethertype: "IPv4",
          protocol: "tcp",
          port_range_min: 80,
          port_range_max: 80,
          remote_ip_prefix: "169.254.169.254/32",
        },
      ]),
];

/** Has a service do something, and does not look at what it says of it. */
const perform = (cloud: Cloud, request: HttpClientRequest.HttpClientRequest) =>
  Effect.asVoid(cloud.ask("network", request, Schema.Unknown));

/** The group that lets this through, which is made for the first machine that needs it. */
export const groupFor = Effect.fn("OpenStack.groupFor")(function* (cloud: Cloud, passes: Panel.MachineConnections) {
  const name = nameFor(passes);
  const { security_groups } = yield* cloud.ask("network", get("/security-groups", { urlParams: { name } }), Groups);
  const found = Array.head(security_groups);
  if (Option.isSome(found)) return found.value.id;
  const { id, security_group_rules } = (yield* cloud.ask(
    "network",
    post("/security-groups").pipe(bodyJsonUnsafe({ security_group: { name: "wsctl makes a group" } })),
    NewGroup,
  )).security_group;
  const surplus = passes.outgoing ? [] : Array.filter(security_group_rules, ({ direction }) => direction === "egress");
  yield* Effect.forEach(surplus, (rule) => cloud.reach("network", del(`/security-group-rules/${rule.id}`)), {
    discard: true,
  });
  yield* Effect.forEach(
    rulesFor(passes),
    (rule) =>
      perform(
        cloud,
        post("/security-group-rules").pipe(bodyJsonUnsafe({ security_group_rule: { ...rule, security_group_id: id } })),
      ),
    { discard: true },
  );
  // It gets its name once it is whole, so that no machine gets a group that is not.
  yield* perform(cloud, put(`/security-groups/${id}`).pipe(bodyJsonUnsafe({ security_group: { name } })));
  return id;
});

/** The names of the groups of a machine, of which a cloud tells one for each of its networks. */
type Named = ReadonlyArray<{ readonly name: string }> | undefined;

/** What gets through to a machine, unless it has groups of the operator, or its networks do without any. */
export const passesOf = (groups: Named): Panel.MachineConnections | null => {
  const names = Array.map(groups ?? [], ({ name }) => name);
  const said = Array.filterMap(names, (name) =>
    String.startsWith(prefix)(name)
      ? Result.succeed(String.split(", ")(String.slice(prefix.length)(name)))
      : Result.failVoid,
  );
  if (Array.isReadonlyArrayEmpty(said) || said.length < names.length) return null;
  const passes = (connection: Panel.MachineConnection) => Array.some(said, Array.contains<string>(connection));
  return { outgoing: passes("outgoing"), ssh: passes("ssh"), incoming: passes("incoming") };
};

/** The places at which a machine is connected to its networks. */
export const portsOf = (cloud: Cloud, machine: string) =>
  Effect.map(cloud.ask("network", get("/ports", { urlParams: { device_id: machine } }), Ports), ({ ports }) => ports);

/** Gives a machine the group that lets this through, in place of the one that it had. */
export const letThrough = Effect.fn("OpenStack.letThrough")(function* (
  cloud: Cloud,
  machine: { readonly id: string; readonly security_groups?: Named },
  passes: Panel.MachineConnections,
) {
  if (passesOf(machine.security_groups) === null) {
    return yield* Failure.refused(
      "The machine has no security group of wsctl, so what gets through is for the operator to say at the cloud.",
    );
  }
  const group = yield* groupFor(cloud, passes);
  return yield* Effect.forEach(
    yield* portsOf(cloud, machine.id),
    ({ id }) => perform(cloud, put(`/ports/${id}`).pipe(bodyJsonUnsafe({ port: { security_groups: [group] } }))),
    { discard: true },
  );
});
