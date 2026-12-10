export type ProductType = "agarbatti" | "dhupbatti";

export type PaymentStatus =
  | "pending"
  | "paid"
  | "failed"
  | "partially_refunded"
  | "refunded";

export type FulfilmentStatus =
  | "pending_confirmation"
  | "confirmed"
  | "processing"
  | "packed"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "returned";

export type ProductVariantView = {
  id: string;
  sku: string;
  packLabel: string;
  netQuantity: string | null;
  mrpPaise: number;
  pricePaise: number;
  taxRateBps: number;
  availableStock: number;
  active: boolean;
  weightGrams: number | null;
};

export type ProductImageView = {
  id: string;
  url: string;
  alt: string;
  width: number | null;
  height: number | null;
};

export type ProductView = {
  id: string;
  slug: string;
  fragranceSlug: string;
  fragranceName: string;
  hindiName: string;
  englishName: string;
  shortDescription: string;
  description: string | null;
  productType: ProductType | null;
  categoryName: string | null;
  categorySlug: string | null;
  image: string;
  images: ProductImageView[];
  variants: ProductVariantView[];
  featured: boolean;
  isPreview: boolean;
  ingredients: string | null;
  fragranceProfile: string | null;
  howToUse: string | null;
  safetyGuidance: string | null;
  netQuantity: string | null;
  mrpPaise: number | null;
  pricePaise: number | null;
  inStock: boolean;
  seoTitle: string | null;
  seoDescription: string | null;
  createdAt: string | null;
};

export type FragranceView = {
  id: string;
  slug: string;
  hindiName: string;
  englishName: string;
  description: string;
  category: string;
  categoryLabel: string;
  image: string;
  accent: string;
  products: ProductView[];
  isPreview: boolean;
};

export type CartLineInput = {
  variantId: string;
  quantity: number;
};

export type PricedCartLine = {
  variantId: string;
  productId: string;
  productSlug: string;
  productName: string;
  hindiName: string;
  variantLabel: string;
  sku: string;
  image: string;
  quantity: number;
  unitPricePaise: number;
  mrpPaise: number;
  taxRateBps: number;
  discountPaise: number;
  lineSubtotalPaise: number;
  lineTaxPaise: number;
  availableStock: number;
  productType: ProductType;
};

export type CartQuote = {
  lines: PricedCartLine[];
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  shippingPaise: number;
  totalPaise: number;
  couponCode: string | null;
  couponId: string | null;
  freeShippingThresholdPaise: number;
  codAvailable: boolean;
  warnings: string[];
};

export type OrderSummary = {
  id: string;
  orderNumber: string;
  createdAt: string;
  paymentStatus: PaymentStatus;
  fulfilmentStatus: FulfilmentStatus;
  totalPaise: number;
  itemCount: number;
  customerName: string;
  email: string;
};

export type AdminMetric = {
  label: string;
  value: string;
  detail?: string;
  trend?: string;
};
