import "server-only";
import { supabasePublicConfigured } from "@/lib/env";
import {
  getTestFixtureCatalogue,
  getTestFixtureProductBySlug,
  shouldUseTestFixtures,
} from "@/lib/catalogue-fixtures";
import { fragranceCategories, fragranceSeed } from "@/lib/fragrances";
import { createPublicClient } from "@/lib/supabase/public";
import type {
  FragranceView,
  ProductImageView,
  ProductType,
  ProductVariantView,
  ProductView,
} from "@/lib/types";

type RawVariant = {
  id: string;
  sku: string;
  pack_label: string;
  net_quantity: string | null;
  mrp_paise: number;
  price_paise: number;
  tax_rate_bps: number;
  stock_available: number;
  stock_reserved: number;
  active: boolean;
  weight_grams: number | null;
  position?: number;
};

type RawImage = {
  id: string;
  url: string;
  alt_text: string | null;
  width: number | null;
  height: number | null;
  position: number;
};

type RawProduct = {
  id: string;
  fragrance_id: string;
  slug: string;
  description: string | null;
  short_description: string | null;
  product_type: ProductType | null;
  featured: boolean;
  status: string;
  seo_title: string | null;
  seo_description: string | null;
  fragrance_profile: string | null;
  how_to_use: string | null;
  safety_guidance: string | null;
  ingredients: string | null;
  net_quantity: string | null;
  created_at: string | null;
  categories: { name: string; slug: string } | null;
  product_variants: RawVariant[] | null;
  product_images: RawImage[] | null;
};

type RawFragrance = {
  id: string;
  slug: string;
  hindi_name: string;
  english_name: string;
  description: string;
  category: string;
  image_url: string | null;
  accent: string | null;
};

function availableStock(variant: RawVariant) {
  return Math.max(0, Number(variant.stock_available) - Number(variant.stock_reserved));
}

function mapVariant(variant: RawVariant): ProductVariantView {
  return {
    id: variant.id,
    sku: variant.sku,
    packLabel: variant.pack_label,
    netQuantity: variant.net_quantity,
    mrpPaise: Number(variant.mrp_paise),
    pricePaise: Number(variant.price_paise),
    taxRateBps: Number(variant.tax_rate_bps),
    availableStock: availableStock(variant),
    active: variant.active,
    weightGrams: variant.weight_grams,
  };
}

function previewProduct(seedIndex: number): ProductView {
  const fragrance = fragranceSeed[seedIndex];
  return {
    id: `preview-${fragrance.slug}`,
    slug: fragrance.slug,
    fragranceSlug: fragrance.slug,
    fragranceName: fragrance.englishName,
    hindiName: fragrance.hindiName,
    englishName: fragrance.englishName,
    shortDescription: fragrance.shortDescription,
    description: null,
    productType: null,
    categoryName: fragranceCategories.find((item) => item.value === fragrance.category)?.label ?? null,
    categorySlug: fragrance.category,
    image: fragrance.image,
    images: [
      {
        id: `preview-${fragrance.slug}`,
        url: fragrance.image,
        alt: `${fragrance.englishName} (${fragrance.hindiName}) incense`,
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
}

function mapProduct(product: RawProduct, fragrance: RawFragrance): ProductView {
  const images: ProductImageView[] = [...(product.product_images ?? [])]
    .sort((a, b) => a.position - b.position)
    .map((image) => ({
      id: image.id,
      url: image.url,
      alt: image.alt_text || `${fragrance.english_name} incense`,
      width: image.width,
      height: image.height,
    }));

  const variants = [...(product.product_variants ?? [])]
    .filter((variant) => variant.active)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map(mapVariant)
    .filter((variant) => variant.pricePaise > 0);

  const primary = images[0]?.url || fragrance.image_url || `/assets/products/${fragrance.slug}.webp`;
  const prices = variants.map((variant) => variant.pricePaise);

  return {
    id: product.id,
    slug: product.slug,
    fragranceSlug: fragrance.slug,
    fragranceName: fragrance.english_name,
    hindiName: fragrance.hindi_name,
    englishName: fragrance.english_name,
    shortDescription: product.short_description || fragrance.description,
    description: product.description,
    productType: product.product_type,
    categoryName: product.categories?.name ?? null,
    categorySlug: product.categories?.slug ?? null,
    image: primary,
    images: images.length ? images : [{ id: "primary", url: primary, alt: fragrance.english_name, width: null, height: null }],
    variants,
    featured: product.featured,
    isPreview: false,
    ingredients: product.ingredients,
    fragranceProfile: product.fragrance_profile,
    howToUse: product.how_to_use,
    safetyGuidance: product.safety_guidance,
    netQuantity: product.net_quantity,
    mrpPaise: variants.length ? Math.max(...variants.map((variant) => variant.mrpPaise)) : null,
    pricePaise: prices.length ? Math.min(...prices) : null,
    inStock: variants.some((variant) => variant.availableStock > 0),
    seoTitle: product.seo_title,
    seoDescription: product.seo_description,
    createdAt: product.created_at,
  };
}

async function getDatabaseCatalogue(): Promise<FragranceView[]> {
  const supabase = createPublicClient();
  const [{ data: fragrances, error: fragranceError }, { data: products, error: productError }] =
    await Promise.all([
      supabase
        .from("fragrances")
        .select("id, slug, hindi_name, english_name, description, category, image_url, accent")
        .eq("active", true)
        .order("sort_order", { ascending: true }),
      supabase
        .from("products")
        .select(
          `id, fragrance_id, slug, description, short_description, product_type, featured, status,
           seo_title, seo_description, fragrance_profile, how_to_use, safety_guidance, ingredients,
           net_quantity, created_at,
           categories(name, slug),
           product_variants(id, sku, pack_label, net_quantity, mrp_paise, price_paise, tax_rate_bps,
             stock_available, stock_reserved, active, weight_grams, position),
           product_images(id, url, alt_text, width, height, position)`,
        )
        .eq("status", "published"),
    ]);

  if (fragranceError) throw new Error(`Unable to load fragrances: ${fragranceError.message}`);
  if (productError) throw new Error(`Unable to load products: ${productError.message}`);

  const typedProducts = (products ?? []) as unknown as RawProduct[];

  return ((fragrances ?? []) as RawFragrance[]).map((fragrance) => {
    const related = typedProducts
      .filter((product) => product.fragrance_id === fragrance.id)
      .sort((a, b) => Number(b.featured) - Number(a.featured));
    const first = related[0];
    return {
      id: fragrance.id,
      slug: fragrance.slug,
      hindiName: fragrance.hindi_name,
      englishName: fragrance.english_name,
      description: fragrance.description,
      category: fragrance.category,
      categoryLabel:
        fragranceCategories.find((item) => item.value === fragrance.category)?.label || "Fragrance",
      image:
        first?.product_images?.sort((a, b) => a.position - b.position)[0]?.url ||
        fragrance.image_url ||
        `/assets/products/${fragrance.slug}.webp`,
      accent: fragrance.accent || "#9B5D35",
      products: related.map((product) => mapProduct(product, fragrance)),
      isPreview: false,
    };
  });
}

function previewCatalogue(): FragranceView[] {
  return fragranceSeed.map((fragrance, index) => {
    const product = previewProduct(index);
    return {
      id: fragrance.slug,
      slug: fragrance.slug,
      hindiName: fragrance.hindiName,
      englishName: fragrance.englishName,
      description: fragrance.shortDescription,
      category: fragrance.category,
      categoryLabel:
        fragranceCategories.find((item) => item.value === fragrance.category)?.label || "Fragrance",
      image: fragrance.image,
      accent: fragrance.accent,
      products: [product],
      isPreview: true,
    };
  });
}

export async function getFragranceCatalogue(): Promise<FragranceView[]> {
  if (shouldUseTestFixtures()) return getTestFixtureCatalogue();
  if (!supabasePublicConfigured) return previewCatalogue();
  const dbCatalogue = await getDatabaseCatalogue();
  return dbCatalogue.length > 0 ? dbCatalogue : previewCatalogue();
}

export async function getFragranceBySlug(slug: string): Promise<FragranceView | null> {
  const catalogue = await getFragranceCatalogue();
  return catalogue.find((fragrance) => fragrance.slug === slug) ?? null;
}

export async function getProductBySlug(slug: string): Promise<ProductView | null> {
  if (shouldUseTestFixtures()) return getTestFixtureProductBySlug(slug);
  if (!supabasePublicConfigured) {
    const fragrance = fragranceSeed.find((entry) => entry.slug === slug);
    if (!fragrance) return null;
    return previewProduct(fragranceSeed.indexOf(fragrance));
  }

  const supabase = createPublicClient();
  const { data, error } = await supabase
    .from("products")
    .select(
      `id, fragrance_id, slug, description, short_description, product_type, featured, status,
       seo_title, seo_description, fragrance_profile, how_to_use, safety_guidance, ingredients,
       net_quantity, created_at,
       categories(name, slug),
       product_variants(id, sku, pack_label, net_quantity, mrp_paise, price_paise, tax_rate_bps,
         stock_available, stock_reserved, active, weight_grams, position),
       product_images(id, url, alt_text, width, height, position),
       fragrances(id, slug, hindi_name, english_name, description, category, image_url, accent)`,
    )
    .eq("status", "published")
    .eq("slug", slug)
    .maybeSingle();

  if (error) throw new Error(`Unable to load product: ${error.message}`);
  if (!data) {
    const { count } = await supabase
      .from("fragrances")
      .select("id", { count: "exact", head: true })
      .eq("active", true);
    if (!count) {
      const fragrance = fragranceSeed.find((entry) => entry.slug === slug);
      if (fragrance) return previewProduct(fragranceSeed.indexOf(fragrance));
    }
    return null;
  }

  const product = data as unknown as RawProduct & { fragrances: RawFragrance };
  const fragrance = product.fragrances;
  return mapProduct(product, fragrance);
}

export async function getFeaturedProducts(): Promise<ProductView[]> {
  const catalogue = await getFragranceCatalogue();
  return catalogue
    .flatMap((fragrance) => fragrance.products)
    .filter((product) => product.featured && product.variants.length > 0)
    .slice(0, 4);
}

export async function getAllPricedProducts(): Promise<ProductView[]> {
  const catalogue = await getFragranceCatalogue();
  return catalogue.flatMap((fragrance) => fragrance.products).filter((product) => product.variants.length > 0);
}

export function isPreviewMode() {
  return !supabasePublicConfigured;
}
