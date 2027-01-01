/**
 * How modules speak to a system by mail: with one file in each letter, from a
 * mailbox that the operator has at a mail server, and with what the system
 * answers into it. Both servers speak TLS from the first byte, and are reached
 * only where wsctl lets the addresses go that someone typed in.
 *
 * Whoever knows the address of a mailbox can write to it. So a module has to
 * find out who has sent a mail before it believes it, compares the names of
 * files with those that it knows, and never makes a path of them.
 *
 * @since 0.1.0
 */
export {
  type Account,
  type Letter,
  type Mail,
  Mailbox,
  messageIdOf,
  type Server,
  type Wanted,
} from "#server/modules/Mailbox";
