import { z } from "zod";

export const addressSchema = z.object({
  label: z.string().trim().max(40).optional().default(""),
  recipientName: z.string().trim().min(2, "Enter the recipient's name.").max(120),
  phone: z
    .string()
    .trim()
    .refine(
      (value) => /^(?:\+91[\s-]?)?[6-9]\d{9}$/.test(value.replace(/[\s-]/g, "")),
      "Enter a valid Indian mobile number.",
    ),
  line1: z.string().trim().min(5, "Enter the street address.").max(200),
  line2: z.string().trim().max(200).optional().default(""),
  landmark: z.string().trim().max(120).optional().default(""),
  city: z.string().trim().min(2, "Enter the city.").max(80),
  state: z.string().trim().min(2, "Enter the state.").max(80),
  postalCode: z.string().trim().regex(/^[1-9][0-9]{5}$/, "Enter a valid six-digit PIN code."),
  isDefault: z.boolean().optional().default(false),
});

export type AddressInput = z.infer<typeof addressSchema>;

export const profileSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name.").max(120),
  phone: z
    .string()
    .trim()
    .max(20)
    .refine(
      (value) => value === "" || /^(?:\+91[\s-]?)?[6-9]\d{9}$/.test(value.replace(/[\s-]/g, "")),
      "Enter a valid Indian mobile number.",
    ),
});
