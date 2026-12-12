export type PolicyEntry = {
  slug: "shipping" | "returns" | "cancellation" | "privacy" | "terms";
  title: string;
  description: string;
  updated: string;
  sections: Array<{ heading: string; paragraphs?: string[]; bullets?: string[] }>;
};

export const policies: PolicyEntry[] = [
  {
    slug: "shipping",
    title: "Shipping Policy",
    description:
      "How Vasudhaiva processes, dispatches and delivers orders, and how shipping charges are calculated.",
    updated: "4 December 2026",
    sections: [
      {
        heading: "Order processing",
        paragraphs: [
          "Orders are reviewed and prepared after payment has been successfully verified. You will receive an order confirmation once payment is captured, and dispatch details will be shared when your parcel is handed to the courier.",
          "Orders placed on public holidays or during high-volume periods may take longer to prepare. If there is a material delay, we will contact you using the details provided at checkout.",
        ],
      },
      {
        heading: "Shipping charges",
        paragraphs: [
          "Shipping charges are calculated on the server and shown before payment. Any free-shipping threshold that applies to your order is displayed in the cart and at checkout.",
          "The final shipping charge is confirmed on the payment screen. We do not add undisclosed charges after payment.",
        ],
      },
      {
        heading: "Delivery",
        paragraphs: [
          "Delivery timelines depend on the destination PIN code and the courier's serviceability. Where live serviceability is not available, the checkout will say so rather than promise a delivery date.",
          "Please provide a complete address, landmark and a reachable phone number. Repeated failed delivery attempts may result in the parcel being returned to us.",
        ],
      },
      {
        heading: "Tracking",
        bullets: [
          "Use the Track My Order page with your order number and checkout email address.",
          "Tracking details appear once the courier has accepted the parcel.",
          "If tracking has not updated for an extended period, contact us with your order number.",
        ],
      },
      {
        heading: "Damaged or missing parcels",
        paragraphs: [
          "If a parcel arrives damaged, tampered with or incomplete, please retain the packaging and contact us promptly with photographs and your order number so we can investigate with the courier.",
        ],
      },
    ],
  },
  {
    slug: "returns",
    title: "Return & Refund Policy",
    description:
      "Eligibility, process and timelines for returns, replacements and refunds for Vasudhaiva orders.",
    updated: "4 December 2026",
    sections: [
      {
        heading: "Eligibility",
        bullets: [
          "Incorrect, damaged, defective or expired items reported promptly after delivery are eligible for review.",
          "For hygiene and safety reasons, opened or used incense products cannot normally be returned unless they are defective.",
          "Items marked as final sale or non-returnable at checkout are excluded.",
        ],
      },
      {
        heading: "Reporting a problem",
        paragraphs: [
          "Contact us with your order number, a description of the issue and clear photographs of the item and packaging. Please report transit damage or an incorrect item within 48 hours of delivery so we can raise it with the courier.",
        ],
      },
      {
        heading: "Resolution",
        paragraphs: [
          "Depending on the issue and stock availability, we may offer a replacement, a partial refund or a full refund. We will confirm the resolution before processing it.",
          "Approved refunds are returned to the original payment method through the payment provider. Bank or provider processing times are outside our control.",
        ],
      },
      {
        heading: "Cancellations",
        paragraphs: [
          "You may request cancellation before dispatch by contacting us with your order number. Once dispatched, the return process applies.",
          "Orders that are unpaid are automatically closed when their stock reservation expires.",
        ],
      },
      {
        heading: "Statutory rights",
        paragraphs: [
          "Nothing in this policy limits rights available to you under applicable Indian consumer law. This policy is a summary and may be updated as our operations are finalised. [Owner confirmation pending: final return window and return-pickup/shipping terms.]",
        ],
      },
    ],
  },
  {
    slug: "cancellation",
    title: "Cancellation Policy",
    description:
      "How to cancel an unpaid order or request cancellation of a paid Vasudhaiva order before dispatch.",
    updated: "12 December 2026",
    sections: [
      {
        heading: "Unpaid orders",
        paragraphs: [
          "If an order has not yet been paid, you can cancel it directly from your order page or account orders view. Stock reservations and any applied coupon reservation are released immediately.",
          "Unpaid orders are also automatically cancelled when their reservation window expires.",
        ],
      },
      {
        heading: "Paid orders before dispatch",
        paragraphs: [
          "For paid orders that have not yet been shipped, you may submit a cancellation request from your order status page (or via Track My Order / Contact Us) with an optional reason.",
          "Our operations team reviews cancellation requests before dispatch. If approved, the order is cancelled, reserved inventory is released, and a refund is initiated to your original payment method via Razorpay.",
        ],
      },
      {
        heading: "Orders already shipped",
        paragraphs: [
          "Once an order has been marked as shipped or delivered, direct cancellation is no longer available. Please refer to our Return & Refund Policy for post-delivery support.",
        ],
      },
      {
        heading: "Refund timeline & owner details",
        paragraphs: [
          "Approved refunds are initiated through Razorpay to the original payment method. Final settlement timing depends on your bank or payment provider.",
          "[Owner confirmation pending: cut-off hours and any exceptions for bulk or custom orders.]",
        ],
      },
    ],
  },
  {
    slug: "privacy",
    title: "Privacy Policy",
    description:
      "What personal information Vasudhaiva collects, why it is collected, how it is protected and the choices available to you.",
    updated: "4 December 2026",
    sections: [
      {
        heading: "Information we collect",
        bullets: [
          "Contact and delivery details you provide at checkout or through enquiry forms: name, email address, phone number and postal address.",
          "Order information, including the products purchased, amounts, payment status and fulfilment status.",
          "Limited technical information used for security and abuse prevention, such as a hashed IP address and browser user agent.",
        ],
      },
      {
        heading: "Payments",
        paragraphs: [
          "Payments are processed by Razorpay. Vasudhaiva does not receive or store your full card number, UPI PIN, CVV or banking credentials. We receive payment status and reference identifiers needed to reconcile your order.",
        ],
      },
      {
        heading: "How we use information",
        bullets: [
          "To process and deliver orders, provide support and handle returns or refunds.",
          "To send transactional messages such as order confirmations and dispatch updates.",
          "To prevent fraud, abuse and unauthorised access.",
          "To meet legal, tax and accounting obligations.",
        ],
      },
      {
        heading: "Sharing",
        paragraphs: [
          "We share only what is necessary with service providers that help us operate the store, such as our database, payment and email providers, and couriers. We do not sell personal information.",
        ],
      },
      {
        heading: "Retention and security",
        paragraphs: [
          "Order and payment records are retained for as long as needed for operational, accounting and legal purposes. Access to administrative systems is restricted and protected by authentication and database-level access controls.",
        ],
      },
      {
        heading: "Your choices",
        paragraphs: [
          "You may request access to, correction of, or deletion of your personal information, subject to legal retention requirements. Signed-in customers can update their profile and addresses from the account area.",
          "To make a privacy request, contact us using the details on the Contact page. We may need to verify your identity before acting on a request.",
        ],
      },
      {
        heading: "Cookies and local storage",
        paragraphs: [
          "The store uses cookies for authentication and security, and browser storage to remember your cart. We do not use advertising trackers in this storefront.",
        ],
      },
    ],
  },
  {
    slug: "terms",
    title: "Terms & Conditions",
    description:
      "The terms that apply to using the Vasudhaiva website and placing an order.",
    updated: "4 December 2026",
    sections: [
      {
        heading: "Using this website",
        paragraphs: [
          "By using this website you agree to use it lawfully and not to interfere with its security, availability or other users. Content, artwork, product names and branding belong to Vasudhaiva or its licensors and may not be reproduced without permission.",
        ],
      },
      {
        heading: "Products and information",
        paragraphs: [
          "We aim to describe products accurately. Illustrations, colours and packaging shown on the website may differ from the physical product. Product availability, pack sizes and prices are confirmed in the catalogue and at checkout.",
          "Where a product is shown as a concept or preview, it is not available for purchase.",
        ],
      },
      {
        heading: "Orders and payment",
        paragraphs: [
          "An order is confirmed only after the server verifies successful payment and records the order. Prices, taxes, discounts and shipping are calculated on the server and displayed before payment.",
          "We may refuse or cancel an order where there is an obvious pricing error, suspected fraud, stock unavailability or a legal requirement to do so. Any captured payment for a cancelled order will be refunded.",
        ],
      },
      {
        heading: "Incense safety",
        paragraphs: [
          "Incense involves fire and smoke. Always use a heat-resistant holder, keep burning incense away from flammable materials, children and pets, and never leave it unattended. Use in a ventilated space.",
        ],
      },
      {
        heading: "Liability",
        paragraphs: [
          "To the extent permitted by law, Vasudhaiva is not liable for indirect or consequential loss arising from misuse of the website or products. Nothing in these terms excludes liability that cannot lawfully be excluded.",
        ],
      },
      {
        heading: "Governing law",
        paragraphs: [
          "These terms are governed by the laws of India. Disputes are subject to the jurisdiction of competent Indian courts.",
        ],
      },
      {
        heading: "Changes",
        paragraphs: [
          "We may update these terms as the store develops. The version published on this page applies from its updated date. If you have a question, please contact us.",
        ],
      },
    ],
  },
];

export function getPolicy(slug: string) {
  return policies.find((policy) => policy.slug === slug) ?? null;
}
