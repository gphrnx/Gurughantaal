import { z } from "zod";

export const cartItemSchema = z.object({
  variantId: z.string().uuid(),
  quantity: z.number().int().min(1).max(99),
});

export const cartInputSchema = z.object({
  items: z.array(cartItemSchema).min(1).max(20),
  couponCode: z.string().trim().max(32).optional().nullable(),
  customerEmail: z.string().trim().toLowerCase().email().optional().nullable(),
  postalCode: z
    .string()
    .trim()
    .regex(/^[1-9][0-9]{5}$/, "Enter a valid six-digit Indian PIN code.")
    .optional()
    .nullable(),
  state: z.string().trim().max(80).optional().nullable(),
});

export const checkoutAddressSchema = z.object({
  fullName: z.string().trim().min(2, "Enter the recipient's full name.").max(120),
  phone: z
    .string()
    .trim()
    .refine(
      (value) => /^(?:\+91[\s-]?)?[6-9]\d{9}$/.test(value.replace(/[\s-]/g, "")),
      "Enter a valid Indian mobile number.",
    ),
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  line1: z.string().trim().min(5, "Enter the street address.").max(200),
  line2: z.string().trim().max(200).optional().default(""),
  landmark: z.string().trim().max(120).optional().default(""),
  city: z.string().trim().min(2, "Enter the city.").max(80),
  state: z.string().trim().min(2, "Enter the state.").max(80),
  postalCode: z.string().trim().regex(/^[1-9][0-9]{5}$/, "Enter a valid six-digit PIN code."),
});

export const checkoutSchema = z
  .object({
    items: z.array(cartItemSchema).min(1).max(20),
    couponCode: z.string().trim().max(32).optional().nullable(),
    customerName: z.string().trim().min(2, "Enter your full name.").max(120),
    customerEmail: z.string().trim().toLowerCase().email("Enter a valid email address."),
    customerPhone: z
      .string()
      .trim()
      .refine(
        (value) => /^(?:\+91[\s-]?)?[6-9]\d{9}$/.test(value.replace(/[\s-]/g, "")),
        "Enter a valid Indian mobile number.",
      ),
    note: z.string().trim().max(500).optional().default(""),
    address: checkoutAddressSchema,
    billingSameAsShipping: z.boolean().optional().default(true),
    billingAddress: checkoutAddressSchema.optional().nullable(),
    consent: z.literal(true, { message: "Please accept the terms and policies." }),
    idempotencyKey: z.string().min(16).max(100),
    guestSessionId: z.string().min(16).max(128).optional().nullable(),
    expectedTotalPaise: z.number().int().min(0).max(2147483647).optional().nullable(),
    paymentMethod: z.enum(["razorpay", "cod"]).optional().default("razorpay"),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.billingSameAsShipping === false && !data.billingAddress) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["billingAddress"],
        message: "Enter a billing address or select 'Same as delivery address'.",
      });
    }
  });

export type CheckoutInput = z.infer<typeof checkoutSchema>;
export type CartInput = z.infer<typeof cartInputSchema>;

export const paymentVerifySchema = z.object({
  razorpayOrderId: z.string().min(4).max(120),
  razorpayPaymentId: z.string().min(4).max(120),
  razorpaySignature: z.string().min(20).max(300),
  orderNumber: z.string().min(4).max(60),
  accessToken: z.string().max(200).optional(),
});

export const orderAccessSchema = z.object({
  token: z.string().max(200).optional(),
});

export const trackOrderSchema = z.object({
  orderNumber: z.string().trim().min(4).max(60),
  email: z.string().trim().toLowerCase().email("Enter the email used for the order."),
});

export const checkoutFormSchema = z
  .object({
    customerName: z.string().trim().min(2, "Enter your full name.").max(120),
    customerEmail: z.string().trim().toLowerCase().email("Enter a valid email address."),
    customerPhone: z
      .string()
      .trim()
      .refine(
        (value) => /^(?:\+91[\s-]?)?[6-9]\d{9}$/.test(value.replace(/[\s-]/g, "")),
        "Enter a valid Indian mobile number.",
      ),
    note: z.string().trim().max(500).optional().default(""),
    address: checkoutAddressSchema,
    billingSameAsShipping: z.boolean().default(true),
    billingAddress: checkoutAddressSchema.optional(),
    paymentMethod: z.enum(["razorpay", "cod"]).default("razorpay"),
    consent: z.literal(true, { message: "Please accept the terms and policies." }),
  })
  .superRefine((data, ctx) => {
    if (!data.billingSameAsShipping && !data.billingAddress) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["billingAddress"],
        message: "Enter a billing address.",
      });
    }
  });

export type CheckoutFormInput = z.output<typeof checkoutFormSchema>;
export type CheckoutFormValues = z.input<typeof checkoutFormSchema>;
