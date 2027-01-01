/** Payments through Razorpay, in India. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { razorpay } from "./Razorpay.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "razorpay", texts, provides: { gateways: { razorpay } } });
