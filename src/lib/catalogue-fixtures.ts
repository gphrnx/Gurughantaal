import type { FragranceView, ProductView } from "@/lib/types";

const kasturiAgarbatti: ProductView = {
  id: "fixture-prod-kasturi",
  slug: "kasturi",
  fragranceSlug: "kasturi",
  fragranceName: "Kasturi",
  hindiName: "कस्तूरी",
  englishName: "Kasturi",
  shortDescription: "A rich, warm aroma that soothes and grounds.",
  description:
    "Hand-rolled Kasturi agarbatti crafted with traditional resins and botanicals for daily ritual and calm focus.",
  productType: "agarbatti",
  categoryName: "Woody & Resin",
  categorySlug: "woody",
  image: "/assets/products/kasturi.webp",
  images: [
    {
      id: "fixture-img-kasturi-1",
      url: "/assets/products/kasturi.webp",
      alt: "Kasturi Agarbatti primary pack",
      width: 800,
      height: 1000,
    },
    {
      id: "fixture-img-kasturi-2",
      url: "/assets/art/hero-sage-earth.webp",
      alt: "Kasturi Agarbatti ritual atmosphere",
      width: 1024,
      height: 653,
    },
  ],
  variants: [
    {
      id: "fixture-var-kasturi-100g",
      sku: "VSD-KST-AG-100",
      packLabel: "100g Box",
      netQuantity: "100 g (approx. 60 sticks)",
      mrpPaise: 29900,
      pricePaise: 24900,
      taxRateBps: 500,
      availableStock: 8,
      active: true,
      weightGrams: 100,
    },
  ],
  featured: true,
  isPreview: false,
  ingredients: "Natural wood powders, aromatic resins, essential oils, bamboo core",
  fragranceProfile: "Warm musk, aged sandalwood, subtle resinous base",
  howToUse: "Light the coated tip, allow the flame to catch, then gently blow out and place in a holder.",
  safetyGuidance: "Burn in a well-ventilated area away from drafts and flammable items.",
  netQuantity: "100 g",
  mrpPaise: 29900,
  pricePaise: 24900,
  inStock: true,
  seoTitle: "Kasturi Agarbatti | Vasudhaiva",
  seoDescription: "Test fixture for single-variant purchasable Kasturi Agarbatti.",
  createdAt: "2026-12-01T00:00:00Z",
};

const kasturiDhupbatti: ProductView = {
  ...kasturiAgarbatti,
  id: "fixture-prod-kasturi-dhup",
  slug: "kasturi-dhupbatti",
  productType: "dhupbatti",
  shortDescription: "Rich, slow-burning Kasturi dhupbatti cones for deeper meditation.",
  variants: [
    {
      id: "fixture-var-kasturi-dhup-50g",
      sku: "VSD-KST-DH-50",
      packLabel: "50g Cones",
      netQuantity: "50 g (25 cones)",
      mrpPaise: 22000,
      pricePaise: 19900,
      taxRateBps: 500,
      availableStock: 12,
      active: true,
      weightGrams: 50,
    },
  ],
  featured: false,
  mrpPaise: 22000,
  pricePaise: 19900,
};

const rudrakshaMultiVariant: ProductView = {
  id: "fixture-prod-rudraksha",
  slug: "rudraksha-scented",
  fragranceSlug: "rudraksha-scented",
  fragranceName: "Rudraksha Scented",
  hindiName: "रुद्राक्ष सेंटेड",
  englishName: "Rudraksha Scented",
  shortDescription: "A divine fragrance for meditation and focus.",
  description: "Sacred temple-inspired incense formulated for stillness and contemplative practice.",
  productType: "agarbatti",
  categoryName: "Spiritual",
  categorySlug: "spiritual",
  image: "/assets/products/rudraksha-scented.webp",
  images: [
    {
      id: "fixture-img-rudraksha-1",
      url: "/assets/products/rudraksha-scented.webp",
      alt: "Rudraksha Scented Agarbatti",
      width: 800,
      height: 1000,
    },
  ],
  variants: [
    {
      id: "fixture-var-rudraksha-250g",
      sku: "VSD-RUD-250",
      packLabel: "250g Temple Pack",
      netQuantity: "250 g",
      mrpPaise: 64900,
      pricePaise: 59900,
      taxRateBps: 500,
      availableStock: 0,
      active: true,
      weightGrams: 250,
    },
    {
      id: "fixture-var-rudraksha-50g",
      sku: "VSD-RUD-50",
      packLabel: "50g Pack",
      netQuantity: "50 g",
      mrpPaise: 17900,
      pricePaise: 14900,
      taxRateBps: 500,
      availableStock: 15,
      active: true,
      weightGrams: 50,
    },
    {
      id: "fixture-var-rudraksha-120g",
      sku: "VSD-RUD-120",
      packLabel: "120g Jar",
      netQuantity: "120 g",
      mrpPaise: 39900,
      pricePaise: 34900,
      taxRateBps: 500,
      availableStock: 5,
      active: true,
      weightGrams: 120,
    },
  ],
  featured: true,
  isPreview: false,
  ingredients: "Herbal botanicals, sacred resins, essential oils",
  fragranceProfile: "Earthy rudraksha, cedarwood, sacred camphor",
  howToUse: "Light the tip and place in a heat-safe incense stand.",
  safetyGuidance: "Keep away from children and pets.",
  netQuantity: "50 g - 250 g",
  mrpPaise: 64900,
  pricePaise: 14900,
  inStock: true,
  seoTitle: "Rudraksha Scented Agarbatti | Vasudhaiva",
  seoDescription: "Test fixture for multi-variant Rudraksha Scented Agarbatti.",
  createdAt: "2026-12-02T00:00:00Z",
};

const mallikaOutOfStock: ProductView = {
  id: "fixture-prod-mallika",
  slug: "mallika-masala",
  fragranceSlug: "mallika-masala",
  fragranceName: "Mallika Masala",
  hindiName: "मल्लिका मसाला",
  englishName: "Mallika Masala",
  shortDescription: "A sweet floral aroma that brings peace and joy.",
  description: "Delicate jasmine and white blossom masala incense.",
  productType: "dhupbatti",
  categoryName: "Floral",
  categorySlug: "floral",
  image: "/assets/products/mallika-masala.webp",
  images: [
    {
      id: "fixture-img-mallika-1",
      url: "/assets/products/mallika-masala.webp",
      alt: "Mallika Masala Dhupbatti",
      width: 800,
      height: 1000,
    },
  ],
  variants: [
    {
      id: "fixture-var-mallika-100g",
      sku: "VSD-MAL-100",
      packLabel: "100g Box",
      netQuantity: "100 g",
      mrpPaise: 27500,
      pricePaise: 24500,
      taxRateBps: 500,
      availableStock: 0,
      active: true,
      weightGrams: 100,
    },
  ],
  featured: false,
  isPreview: false,
  ingredients: null,
  fragranceProfile: "Night-blooming jasmine, sweet floral spice",
  howToUse: null,
  safetyGuidance: null,
  netQuantity: "100 g",
  mrpPaise: 27500,
  pricePaise: 24500,
  inStock: false,
  seoTitle: null,
  seoDescription: null,
  createdAt: "2026-12-03T00:00:00Z",
};

const vedPreviewOnly: ProductView = {
  id: "preview-ved-masala",
  slug: "ved-masala",
  fragranceSlug: "ved-masala",
  fragranceName: "Ved Masala",
  hindiName: "वेद मसाला",
  englishName: "Ved Masala",
  shortDescription: "A traditional blend for a pure and spiritual vibe.",
  description: null,
  productType: null,
  categoryName: "Traditional",
  categorySlug: "traditional",
  image: "/assets/products/ved-masala.webp",
  images: [
    {
      id: "preview-ved-masala",
      url: "/assets/products/ved-masala.webp",
      alt: "Ved Masala (वेद मसाला) incense",
      width: null,
      height: null,
    },
  ],
  variants: [],
  featured: false,
  isPreview: true,
  ingredients: null,
  fragranceProfile: null,
  howToUse: null,
  safetyGuidance: null,
  netQuantity: null,
  mrpPaise: null,
  pricePaise: null,
  inStock: false,
  seoTitle: null,
  seoDescription: null,
  createdAt: null,
};

const kashiBrokenImage: ProductView = {
  id: "fixture-prod-kashi",
  slug: "kashi-scented",
  fragranceSlug: "kashi-scented",
  fragranceName: "Kashi Scented",
  hindiName: "काशी सेंटेड",
  englishName: "Kashi Scented",
  shortDescription: "A sacred aroma inspired by the divinity of Kashi.",
  description: "Sacred Kashi blend.",
  productType: "agarbatti",
  categoryName: "Spiritual",
  categorySlug: "spiritual",
  image: "/assets/products/does-not-exist.webp",
  images: [
    {
      id: "fixture-img-kashi-broken",
      url: "/assets/products/does-not-exist.webp",
      alt: "Kashi Scented missing artwork test",
      width: 800,
      height: 1000,
    },
  ],
  variants: [
    {
      id: "fixture-var-kashi-100g",
      sku: "VSD-KAS-100",
      packLabel: "100g Box",
      netQuantity: "100 g",
      mrpPaise: 24900,
      pricePaise: 21900,
      taxRateBps: 500,
      availableStock: 6,
      active: true,
      weightGrams: 100,
    },
  ],
  featured: false,
  isPreview: false,
  ingredients: null,
  fragranceProfile: null,
  howToUse: null,
  safetyGuidance: null,
  netQuantity: "100 g",
  mrpPaise: 24900,
  pricePaise: 21900,
  inStock: true,
  seoTitle: null,
  seoDescription: null,
  createdAt: "2026-12-04T00:00:00Z",
};

const fixtureCatalogue: FragranceView[] = [
  {
    id: "fixture-frag-kasturi",
    slug: "kasturi",
    hindiName: "कस्तूरी",
    englishName: "Kasturi",
    description: "A rich, warm aroma that soothes and grounds.",
    category: "woody",
    categoryLabel: "Woody & Resin",
    image: "/assets/products/kasturi.webp",
    accent: "#9B5D35",
    products: [kasturiAgarbatti, kasturiDhupbatti],
    isPreview: false,
  },
  {
    id: "fixture-frag-rudraksha",
    slug: "rudraksha-scented",
    hindiName: "रुद्राक्ष सेंटेड",
    englishName: "Rudraksha Scented",
    description: "A divine fragrance for meditation and focus.",
    category: "spiritual",
    categoryLabel: "Spiritual",
    image: "/assets/products/rudraksha-scented.webp",
    accent: "#8B4F2C",
    products: [rudrakshaMultiVariant],
    isPreview: false,
  },
  {
    id: "fixture-frag-mallika",
    slug: "mallika-masala",
    hindiName: "मल्लिका मसाला",
    englishName: "Mallika Masala",
    description: "A sweet floral aroma that brings peace and joy.",
    category: "floral",
    categoryLabel: "Floral",
    image: "/assets/products/mallika-masala.webp",
    accent: "#B38B43",
    products: [mallikaOutOfStock],
    isPreview: false,
  },
  {
    id: "fixture-frag-ved",
    slug: "ved-masala",
    hindiName: "वेद मसाला",
    englishName: "Ved Masala",
    description: "A traditional blend for a pure and spiritual vibe.",
    category: "traditional",
    categoryLabel: "Traditional",
    image: "/assets/products/ved-masala.webp",
    accent: "#925B32",
    products: [vedPreviewOnly],
    isPreview: true,
  },
  {
    id: "fixture-frag-kashi",
    slug: "kashi-scented",
    hindiName: "काशी सेंटेड",
    englishName: "Kashi Scented",
    description: "A sacred aroma inspired by the divinity of Kashi.",
    category: "spiritual",
    categoryLabel: "Spiritual",
    image: "/assets/products/does-not-exist.webp",
    accent: "#A46A2D",
    products: [kashiBrokenImage],
    isPreview: false,
  },
];

export function shouldUseTestFixtures(
  envVars: Record<string, string | undefined> = process.env,
) {
  return (
    envVars.NODE_ENV !== "production" &&
    envVars.VASUDHAIVA_TEST_FIXTURES === "1" &&
    envVars.VERCEL !== "1" &&
    envVars.VERCEL_ENV !== "production" &&
    !envVars.SUPABASE_SERVICE_ROLE_KEY &&
    Boolean(
      envVars.NEXT_PUBLIC_APP_URL?.includes("localhost") ||
        envVars.NEXT_PUBLIC_APP_URL?.includes("127.0.0.1"),
    )
  );
}

export function getTestFixtureCatalogue(): FragranceView[] {
  if (!shouldUseTestFixtures()) {
    throw new Error("Test fixtures are disabled outside isolated non-production test runs.");
  }
  return fixtureCatalogue;
}

export function getTestFixtureProductBySlug(slug: string): ProductView | null {
  if (!shouldUseTestFixtures()) {
    throw new Error("Test fixtures are disabled outside isolated non-production test runs.");
  }
  for (const fragrance of fixtureCatalogue) {
    const match = fragrance.products.find((product) => product.slug === slug);
    if (match) return match;
  }
  return null;
}
