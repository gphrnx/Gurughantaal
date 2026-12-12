import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

const defaultLogo = "/assets/brand/vasudhaiva-logo.png";

export function BrandLogo({
  className,
  imageClassName,
  priority = false,
  variant = "full",
  src,
  brandName = "Vasudhaiva",
}: {
  className?: string;
  imageClassName?: string;
  priority?: boolean;
  variant?: "full" | "mark";
  src?: string | null;
  brandName?: string;
}) {
  return (
    <Link
      href="/"
      aria-label={`${brandName} — Agarbatti & Dhupbatti, home`}
      className={cn("inline-flex shrink-0 items-center", className)}
    >
      <Image
        src={src || defaultLogo}
        alt={`${brandName} — Agarbatti & Dhupbatti`}
        width={1024}
        height={341}
        loading={priority ? "eager" : undefined}
        sizes="(max-width: 768px) 150px, 205px"
        className={cn(
          "h-auto w-auto object-contain",
          variant === "full" ? "max-h-16" : "max-h-10",
          imageClassName,
        )}
      />
    </Link>
  );
}
