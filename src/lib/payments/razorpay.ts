import "server-only";
import Razorpay from "razorpay";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env, razorpayConfigured } from "@/lib/env";

let client: Razorpay | null = null;
const DEFAULT_PROVIDER_TIMEOUT_MS = 12_000;

function getClient() {
  if (!razorpayConfigured) {
    throw new Error("RAZORPAY_NOT_CONFIGURED");
  }
  if (!client) {
    client = new Razorpay({
      key_id: env.RAZORPAY_KEY_ID!,
      key_secret: env.RAZORPAY_KEY_SECRET!,
    });
  }
  return client;
}

export function withProviderTimeout<T>(
  promise: Promise<T>,
  timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error("RAZORPAY_TIMEOUT");
      err.name = "RazorpayTimeoutError";
      reject(err);
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function classifyRazorpayError(error: unknown): {
  outcome: "definite_failure" | "uncertain";
  code: string;
  description: string;
} {
  if (error instanceof Error && error.message === "RAZORPAY_TIMEOUT") {
    return {
      outcome: "uncertain",
      code: "RAZORPAY_TIMEOUT",
      description: "Razorpay API request timed out",
    };
  }

  const errObj = error as {
    statusCode?: number;
    error?: { code?: string; description?: string };
    message?: string;
  } | null;

  const statusCode = typeof errObj?.statusCode === "number" ? errObj.statusCode : null;
  const code = errObj?.error?.code || (statusCode ? `HTTP_${statusCode}` : "PROVIDER_ERROR");
  const description =
    errObj?.error?.description ||
    (error instanceof Error ? error.message : "Unknown provider error");

  // 4xx (excluding 408/429) means Razorpay rejected the request before creating an order.
  if (statusCode !== null && statusCode >= 400 && statusCode < 500 && statusCode !== 408 && statusCode !== 429) {
    return {
      outcome: "definite_failure",
      code: String(code).slice(0, 80),
      description: String(description).slice(0, 250),
    };
  }

  return {
    outcome: "uncertain",
    code: String(code).slice(0, 80),
    description: String(description).slice(0, 250),
  };
}

export function publicRazorpayKeyId() {
  return env.NEXT_PUBLIC_RAZORPAY_KEY_ID || env.RAZORPAY_KEY_ID || null;
}

export function isRazorpayTestMode() {
  const keyId = env.RAZORPAY_KEY_ID || env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "";
  return keyId.startsWith("rzp_test_");
}

export async function createRazorpayOrder({
  amountPaise,
  receipt,
  notes,
}: {
  amountPaise: number;
  receipt: string;
  notes?: Record<string, string>;
}) {
  if (amountPaise < 100) {
    throw new Error("RAZORPAY_AMOUNT_TOO_SMALL");
  }
  return withProviderTimeout(
    getClient().orders.create({
      amount: amountPaise,
      currency: "INR",
      receipt,
      notes: notes ?? {},
      payment_capture: true,
    }),
  );
}

export async function fetchRazorpayOrder(orderId: string) {
  return withProviderTimeout(getClient().orders.fetch(orderId));
}

export async function fetchRazorpayOrderPayments(orderId: string) {
  return withProviderTimeout(getClient().orders.fetchPayments(orderId));
}

export async function fetchRazorpayOrdersByReceipt(receipt: string) {
  return withProviderTimeout(getClient().orders.all({ receipt, count: 10 }));
}

export async function fetchRazorpayPayment(paymentId: string) {
  return withProviderTimeout(getClient().payments.fetch(paymentId));
}

export function verifyPaymentSignature({
  orderId,
  paymentId,
  signature,
}: {
  orderId: string;
  paymentId: string;
  signature: string;
}) {
  if (!env.RAZORPAY_KEY_SECRET) return false;
  const expected = createHmac("sha256", env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
  return safeCompare(expected, signature);
}

export function verifyWebhookSignature(rawBody: string, signature: string | null) {
  if (!signature || !env.RAZORPAY_WEBHOOK_SECRET) return false;
  const expected = createHmac("sha256", env.RAZORPAY_WEBHOOK_SECRET)
    .update(rawBody)
    .digest("hex");
  return safeCompare(expected, signature);
}

export async function refundRazorpayPayment({
  paymentId,
  amountPaise,
  receipt,
  notes,
}: {
  paymentId: string;
  amountPaise: number;
  receipt?: string;
  notes?: Record<string, string>;
}) {
  return withProviderTimeout(
    getClient().payments.refund(paymentId, {
      amount: amountPaise,
      ...(receipt ? { receipt: receipt.slice(0, 40) } : {}),
      notes: notes ?? {},
      speed: "normal",
    }),
  );
}

export async function fetchRazorpayPaymentRefunds(paymentId: string) {
  return withProviderTimeout(
    getClient().payments.fetchMultipleRefund(paymentId, { count: 50 }),
  );
}

function safeCompare(expected: string, received: string) {
  const left = Buffer.from(expected);
  const right = Buffer.from(received);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
