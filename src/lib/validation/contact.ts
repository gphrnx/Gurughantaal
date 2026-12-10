import { z } from "zod";

export const enquiryTypeSchema = z.enum([
  "product",
  "order",
  "bulk",
  "wholesale",
  "distributorship",
  "general",
]);

export const contactFormSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Please enter your full name.")
    .max(120, "Name must be 120 characters or fewer."),
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  phone: z
    .string()
    .trim()
    .refine(
      (value) => /^(?:\+91[\s-]?)?[6-9]\d{9}$/.test(value.replace(/\s/g, "")),
      "Enter a valid Indian mobile number.",
    ),
  enquiryType: enquiryTypeSchema,
  message: z
    .string()
    .trim()
    .min(20, "Please share at least 20 characters so we can help.")
    .max(4000, "Message must be 4,000 characters or fewer."),
  consent: z.literal(true, { message: "Please agree to the privacy policy." }),
  website: z.string().max(200),
}).strict();

export type ContactFormInput = z.infer<typeof contactFormSchema>;

export const contactFormDefaults: ContactFormInput = {
  fullName: "",
  email: "",
  phone: "",
  enquiryType: "product",
  message: "",
  consent: false as true,
  website: "",
};
