import "server-only";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { formatDate } from "@/lib/utils";

export type InvoiceOrderData = {
  orderNumber: string;
  invoiceNumber: string;
  issuedAt: string;
  placedAt: string;
  paidAt: string | null;
  paymentStatus: string;
  customerName: string;
  email: string;
  phone: string;
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  shippingPaise: number;
  totalPaise: number;
  couponCode: string | null;
  address: {
    fullName: string;
    line1: string;
    line2: string | null;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  } | null;
  billingAddress?: {
    fullName: string;
    line1: string;
    line2?: string | null;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  } | null;
  items: Array<{
    productName: string;
    variantLabel: string;
    sku: string;
    quantity: number;
    unitPricePaise: number;
    lineTotalPaise: number;
  }>;
};

function formatPdfINR(paise: number) {
  return `INR ${(paise / 100).toFixed(2)}`;
}

export async function generateOrderReceiptPdf(data: InvoiceOrderData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // A4
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const ink = rgb(0.024, 0.075, 0.133);
  const muted = rgb(0.42, 0.37, 0.3);
  const gold = rgb(0.545, 0.388, 0.122);
  const line = rgb(0.85, 0.78, 0.65);

  let y = 790;
  const left = 48;
  const right = 547;

  const drawText = (
    text: string,
    x: number,
    yPos: number,
    options: { size?: number; isBold?: boolean; color?: ReturnType<typeof rgb> } = {},
  ) => {
    page.drawText(text, {
      x,
      y: yPos,
      size: options.size ?? 10,
      font: options.isBold ? bold : font,
      color: options.color ?? ink,
    });
  };

  drawText("GURUGHANTAAL", left, y, { size: 18, isBold: true, color: ink });
  drawText("ORDER SUMMARY & PAYMENT RECEIPT", left, y - 18, {
    size: 10,
    isBold: true,
    color: gold,
  });

  drawText(`Receipt #: ${data.invoiceNumber}`, 360, y, { size: 10, isBold: true });
  drawText(`Order #: ${data.orderNumber}`, 360, y - 15, { size: 10 });
  drawText(`Issued: ${formatDate(data.issuedAt)}`, 360, y - 30, { size: 9, color: muted });
  drawText(`Status: ${data.paymentStatus.toUpperCase()}`, 360, y - 44, {
    size: 9,
    isBold: true,
    color: gold,
  });

  y -= 70;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 1, color: line });
  y -= 22;

  drawText("Shipped To:", left, y, { size: 9, isBold: true, color: muted });
  if (data.billingAddress) {
    drawText("Billed To:", 320, y, { size: 9, isBold: true, color: muted });
  }
  const startPartyY = y;
  y -= 14;
  drawText(data.address?.fullName || data.customerName, left, y, { size: 10, isBold: true });
  y -= 13;
  drawText(`${data.email} | ${data.phone}`, left, y, { size: 9, color: muted });
  if (data.address) {
    y -= 13;
    drawText(
      [data.address.line1, data.address.line2].filter(Boolean).join(", ").slice(0, 48),
      left,
      y,
      { size: 9 },
    );
    y -= 13;
    drawText(
      `${data.address.city}, ${data.address.state} - ${data.address.postalCode}, ${data.address.country}`.slice(0, 48),
      left,
      y,
      { size: 9 },
    );
  }

  if (data.billingAddress) {
    let by = startPartyY - 14;
    drawText(data.billingAddress.fullName, 320, by, { size: 10, isBold: true });
    by -= 13;
    drawText(
      [data.billingAddress.line1, data.billingAddress.line2].filter(Boolean).join(", ").slice(0, 44),
      320,
      by,
      { size: 9 },
    );
    by -= 13;
    drawText(
      `${data.billingAddress.city}, ${data.billingAddress.state} - ${data.billingAddress.postalCode}`.slice(0, 44),
      320,
      by,
      { size: 9 },
    );
    y = Math.min(y, by);
  }

  y -= 24;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 1, color: line });
  y -= 16;

  drawText("Item", left, y, { size: 9, isBold: true, color: muted });
  drawText("Qty", 345, y, { size: 9, isBold: true, color: muted });
  drawText("Unit", 400, y, { size: 9, isBold: true, color: muted });
  drawText("Total", 485, y, { size: 9, isBold: true, color: muted });
  y -= 10;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.5, color: line });
  y -= 16;

  for (const item of data.items) {
    if (y < 140) break;
    const title = `${item.productName} (${item.variantLabel})`.slice(0, 48);
    drawText(title, left, y, { size: 9.5, isBold: true });
    drawText(String(item.quantity), 348, y, { size: 9.5 });
    drawText(formatPdfINR(item.unitPricePaise), 400, y, { size: 9.5 });
    drawText(formatPdfINR(item.lineTotalPaise), 485, y, { size: 9.5 });
    y -= 12;
    drawText(`SKU: ${item.sku}`, left, y, { size: 8, color: muted });
    y -= 16;
  }

  y -= 8;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 1, color: line });
  y -= 18;

  const totalLabel =
    data.paymentStatus === "refunded"
      ? "Total (Refunded)"
      : data.paymentStatus === "partially_refunded"
        ? "Total (Partially Refunded)"
        : "Total Paid";

  const summaryRows: Array<[string, string, boolean?]> = [
    ["Subtotal (tax-inclusive)", formatPdfINR(data.subtotalPaise)],
    ...(data.discountPaise > 0
      ? [
          [
            `Discount${data.couponCode ? ` (${data.couponCode})` : ""}`,
            `- ${formatPdfINR(data.discountPaise)}`,
          ] as [string, string],
        ]
      : []),
    ["Shipping", data.shippingPaise === 0 ? "FREE" : formatPdfINR(data.shippingPaise)],
    ["Included GST (computed)", formatPdfINR(data.taxPaise)],
    [totalLabel, formatPdfINR(data.totalPaise), true],
  ];

  for (const [label, value, isTotal] of summaryRows) {
    drawText(label, 340, y, { size: isTotal ? 11 : 9.5, isBold: Boolean(isTotal) });
    drawText(value, 480, y, {
      size: isTotal ? 11 : 9.5,
      isBold: Boolean(isTotal),
      color: isTotal ? gold : ink,
    });
    y -= isTotal ? 20 : 15;
  }

  y -= 12;
  drawText(
    "Note: This document is an order summary and payment receipt based on persisted order totals.",
    left,
    y,
    { size: 8, color: muted },
  );
  drawText(
    "Statutory GSTIN / HSN tax invoice details are pending merchant tax registration configuration.",
    left,
    y - 11,
    { size: 8, color: muted },
  );

  return doc.save();
}
