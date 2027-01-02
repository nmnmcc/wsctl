/**
 * How modules speak HTTP. Every request goes through `exchange`, so that all
 * of them end in time, no answer fills the memory, and no failure repeats an
 * address or a header, which may hold a secret.
 *
 * @since 0.1.0
 */
export { Access, authorized } from "#server/modules/Access";
export {
  agent,
  type Answer,
  exchange,
  Http,
  type Identity,
  isSuccess,
  json,
  Link,
  opened,
  patiently,
  unreadable,
} from "#server/modules/Http";
export { type Beginning, Sockets } from "#server/modules/Sockets";
