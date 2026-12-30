/** How an order goes for whoever placed it. */
import { Schema } from "effect";

import { waitsUntil } from "./ContractWithdrawals.ts";
import { OwnOrderStatus } from "./Vocabulary.ts";

export const OrderCourse = Schema.Struct({
  status: OwnOrderStatus,
  /** Whether it was accepted, but something in it is still to be set up or registered. */
  isUnderWay: Schema.Boolean,
  waitsUntil,
});
export type OrderCourse = typeof OrderCourse.Type;
