import "server-only";
import { z } from "zod";

const serverEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional().or(z.literal("")),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional(),
  NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET: z.string().default("product-images"),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  NEXT_PUBLIC_RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  EMAIL_REPLY_TO: z.string().optional(),
  BUSINESS_NOTIFICATION_EMAIL: z.string().email().optional().or(z.literal("")),
  CRON_SECRET: z.string().optional(),
  CONTACT_RATE_LIMIT_SECRET: z.string().optional(),
  NEXT_PUBLIC_CONTACT_PHONE: z.string().optional(),
  NEXT_PUBLIC_CONTACT_EMAIL: z.string().optional(),
  NEXT_PUBLIC_BULK_EMAIL: z.string().optional(),
  NEXT_PUBLIC_BUSINESS_ADDRESS: z.string().optional(),
  NEXT_PUBLIC_BUSINESS_HOURS: z.string().optional(),
  NEXT_PUBLIC_INSTAGRAM_URL: z.string().url().optional().or(z.literal("")),
  NEXT_PUBLIC_FACEBOOK_URL: z.string().url().optional().or(z.literal("")),
  NEXT_PUBLIC_YOUTUBE_URL: z.string().url().optional().or(z.literal("")),
  NEXT_PUBLIC_X_URL: z.string().url().optional().or(z.literal("")),
});

const parsed = serverEnvSchema.safeParse({
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET: process.env.NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  NEXT_PUBLIC_RAZORPAY_KEY_ID: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
  RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
  RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET,
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  EMAIL_FROM: process.env.EMAIL_FROM,
  EMAIL_REPLY_TO: process.env.EMAIL_REPLY_TO,
  BUSINESS_NOTIFICATION_EMAIL: process.env.BUSINESS_NOTIFICATION_EMAIL,
  CRON_SECRET: process.env.CRON_SECRET,
  CONTACT_RATE_LIMIT_SECRET: process.env.CONTACT_RATE_LIMIT_SECRET,
  NEXT_PUBLIC_CONTACT_PHONE: process.env.NEXT_PUBLIC_CONTACT_PHONE,
  NEXT_PUBLIC_CONTACT_EMAIL: process.env.NEXT_PUBLIC_CONTACT_EMAIL,
  NEXT_PUBLIC_BULK_EMAIL: process.env.NEXT_PUBLIC_BULK_EMAIL,
  NEXT_PUBLIC_BUSINESS_ADDRESS: process.env.NEXT_PUBLIC_BUSINESS_ADDRESS,
  NEXT_PUBLIC_BUSINESS_HOURS: process.env.NEXT_PUBLIC_BUSINESS_HOURS,
  NEXT_PUBLIC_INSTAGRAM_URL: process.env.NEXT_PUBLIC_INSTAGRAM_URL,
  NEXT_PUBLIC_FACEBOOK_URL: process.env.NEXT_PUBLIC_FACEBOOK_URL,
  NEXT_PUBLIC_YOUTUBE_URL: process.env.NEXT_PUBLIC_YOUTUBE_URL,
  NEXT_PUBLIC_X_URL: process.env.NEXT_PUBLIC_X_URL,
});

if (!parsed.success) {
  console.error("[env] Invalid environment configuration", parsed.error.flatten().fieldErrors);
}

export const env = parsed.success
  ? parsed.data
  : serverEnvSchema.parse({
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET: "product-images",
    });

export const supabasePublicConfigured = Boolean(
  env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

export const supabaseConfigured = Boolean(
  supabasePublicConfigured && env.SUPABASE_SERVICE_ROLE_KEY,
);

export const razorpayConfigured = Boolean(
  env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET,
);

export const emailConfigured = Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);

export const business = {
  name: "Vasudhaiva",
  legalName: "Vasudhaiva",
  tagline: "GURU GHANTAAL SUGANDHI & DHOOPBATTI",
  philosophy: "Vasudhaiva Kutumbakam",
  philosophyTranslation: "The World Is One Family",
  phone: env.NEXT_PUBLIC_CONTACT_PHONE?.trim() || null,
  email: env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || null,
  bulkEmail: env.NEXT_PUBLIC_BULK_EMAIL?.trim() || null,
  address: env.NEXT_PUBLIC_BUSINESS_ADDRESS?.trim() || null,
  hours: env.NEXT_PUBLIC_BUSINESS_HOURS?.trim() || null,
  social: {
    instagram: env.NEXT_PUBLIC_INSTAGRAM_URL?.trim() || null,
    facebook: env.NEXT_PUBLIC_FACEBOOK_URL?.trim() || null,
    youtube: env.NEXT_PUBLIC_YOUTUBE_URL?.trim() || null,
    x: env.NEXT_PUBLIC_X_URL?.trim() || null,
  },
} as const;
