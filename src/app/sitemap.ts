import type { MetadataRoute } from "next";
import { getFragranceCatalogue } from "@/lib/catalogue";
import { policies } from "@/lib/policies";
import { absoluteUrl } from "@/lib/utils";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticRoutes: MetadataRoute.Sitemap = [
    { url: absoluteUrl("/"), changeFrequency: "weekly", priority: 1 },
    { url: absoluteUrl("/fragrances"), changeFrequency: "weekly", priority: 0.9 },
    { url: absoluteUrl("/about"), changeFrequency: "monthly", priority: 0.7 },
    { url: absoluteUrl("/why-vasudhaiva"), changeFrequency: "monthly", priority: 0.7 },
    { url: absoluteUrl("/contact"), changeFrequency: "monthly", priority: 0.7 },
    { url: absoluteUrl("/bulk-orders"), changeFrequency: "monthly", priority: 0.6 },
    { url: absoluteUrl("/track-order"), changeFrequency: "monthly", priority: 0.5 },
    ...policies.map((policy) => ({
      url: absoluteUrl(`/policies/${policy.slug}`),
      changeFrequency: "yearly" as const,
      priority: 0.4,
    })),
  ];

  try {
    const catalogue = await getFragranceCatalogue();
    const productRoutes: MetadataRoute.Sitemap = catalogue
      .flatMap((fragrance) => fragrance.products)
      .filter((product) => !product.isPreview && product.variants.length > 0)
      .map((product) => ({
        url: absoluteUrl(`/products/${product.slug}`),
        changeFrequency: "weekly" as const,
        priority: 0.8,
      }));
    return [...staticRoutes, ...productRoutes];
  } catch {
    return staticRoutes;
  }
}
