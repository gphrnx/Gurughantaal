export type FragranceCategory =
  | "floral"
  | "woody"
  | "herbal"
  | "spiritual"
  | "traditional"
  | "refreshing";

export type FragranceSeed = {
  slug: string;
  hindiName: string;
  englishName: string;
  shortDescription: string;
  category: FragranceCategory;
  image: string;
  accent: string;
};

/**
 * Copy and names are taken from the supplied Vasudhaiva fragrance reference.
 * No price, pack size, stock or ingredient data is inferred.
 */
export const fragranceSeed: FragranceSeed[] = [
  {
    slug: "kasturi",
    hindiName: "कस्तूरी",
    englishName: "Kasturi",
    shortDescription: "A rich, warm aroma that soothes and grounds.",
    category: "woody",
    image: "/assets/products/kasturi.webp",
    accent: "#9B5D35",
  },
  {
    slug: "rudraksha-scented",
    hindiName: "रुद्राक्ष सेंटेड",
    englishName: "Rudraksha Scented",
    shortDescription: "A divine fragrance for meditation and focus.",
    category: "spiritual",
    image: "/assets/products/rudraksha-scented.webp",
    accent: "#8B4F2C",
  },
  {
    slug: "mallika-masala",
    hindiName: "मल्लिका मसाला",
    englishName: "Mallika Masala",
    shortDescription: "A sweet floral aroma that brings peace and joy.",
    category: "floral",
    image: "/assets/products/mallika-masala.webp",
    accent: "#B38B43",
  },
  {
    slug: "ved-masala",
    hindiName: "वेद मसाला",
    englishName: "Ved Masala",
    shortDescription: "A traditional blend for a pure and spiritual vibe.",
    category: "traditional",
    image: "/assets/products/ved-masala.webp",
    accent: "#925B32",
  },
  {
    slug: "white-rose-scent",
    hindiName: "व्हाइट रोज़ सेंट",
    englishName: "White Rose Scent",
    shortDescription: "A soft, elegant fragrance for a serene space.",
    category: "floral",
    image: "/assets/products/white-rose-scent.webp",
    accent: "#A88A52",
  },
  {
    slug: "kashi-scented",
    hindiName: "काशी सेंटेड",
    englishName: "Kashi Scented",
    shortDescription: "A sacred aroma inspired by the divinity of Kashi.",
    category: "spiritual",
    image: "/assets/products/kashi-scented.webp",
    accent: "#A46A2D",
  },
  {
    slug: "bel-patra",
    hindiName: "बेल पत्र",
    englishName: "Bel Patra",
    shortDescription: "A fresh, earthy fragrance for purity and devotion.",
    category: "herbal",
    image: "/assets/products/bel-patra.webp",
    accent: "#56723E",
  },
  {
    slug: "mango-scented",
    hindiName: "मैंगो सेंटेड",
    englishName: "Mango Scented",
    shortDescription: "A lively, fruity aroma that uplifts your mood.",
    category: "refreshing",
    image: "/assets/products/mango-scented.webp",
    accent: "#C48724",
  },
  {
    slug: "dry-flora-loban",
    hindiName: "ड्राई फ्लोरा लोबान",
    englishName: "Dry Flora Loban",
    shortDescription: "A classic loban fragrance for cleansing and positivity.",
    category: "traditional",
    image: "/assets/products/dry-flora-loban.webp",
    accent: "#A8793A",
  },
  {
    slug: "lavender-masala",
    hindiName: "लैवेंडर मसाला",
    englishName: "Lavender Masala",
    shortDescription: "A calming aroma that relaxes the mind.",
    category: "floral",
    image: "/assets/products/lavender-masala.webp",
    accent: "#75658A",
  },
  {
    slug: "pakeezah-masala",
    hindiName: "पाकीज़ा मसाला",
    englishName: "Pakeezah Masala",
    shortDescription: "A rich, premium blend for a lasting impression.",
    category: "floral",
    image: "/assets/products/pakeezah-masala.webp",
    accent: "#B74A72",
  },
  {
    slug: "vanilla-masala",
    hindiName: "वनीला मसाला",
    englishName: "Vanilla Masala",
    shortDescription: "A sweet and soothing fragrance that feels like home.",
    category: "refreshing",
    image: "/assets/products/vanilla-masala.webp",
    accent: "#B08C42",
  },
  {
    slug: "oud-scented",
    hindiName: "ऊद सेंटेड",
    englishName: "Oud Scented",
    shortDescription: "A luxurious, woody aroma for a royal and meditative feel.",
    category: "woody",
    image: "/assets/products/oud-scented.webp",
    accent: "#7B5435",
  },
];

export const fragranceCategories: {
  value: "all" | FragranceCategory;
  label: string;
  hindi?: string;
}[] = [
  { value: "all", label: "All Fragrances", hindi: "सभी सुगंध" },
  { value: "floral", label: "Floral", hindi: "पुष्प" },
  { value: "woody", label: "Woody", hindi: "काष्ठ" },
  { value: "herbal", label: "Herbal", hindi: "औषधीय" },
  { value: "spiritual", label: "Spiritual", hindi: "आध्यात्मिक" },
  { value: "traditional", label: "Traditional", hindi: "पारंपरिक" },
  { value: "refreshing", label: "Refreshing", hindi: "ताज़गी" },
];

export function getFragranceSeed(slug: string) {
  return fragranceSeed.find((fragrance) => fragrance.slug === slug);
}
