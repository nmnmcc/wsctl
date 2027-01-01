/**
 * How modules speak to a system that has a protocol of its own over TLS, such
 * as the one of a registry. The server comes from the settings, where its name
 * is a `Setting.Host`. Its certificate always has to be valid, and it is
 * reached only where wsctl lets the addresses go that someone typed in.
 *
 * A wire gives as many bytes as it is asked for, and no more than 8 MiB at
 * once. What they mean is for the module to find out, which believes nothing
 * of it before it has read it with a schema. What was sent when a wire breaks
 * may have been done, as with every other system.
 *
 * @since 0.1.0
 */
export { type Listener, type Wire, Wires } from "#server/modules/Wires";
