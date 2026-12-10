"use client";

import Image, { type ImageProps } from "next/image";
import { useState } from "react";
import { LotusMark } from "@/components/brand/ornaments";
import { cn } from "@/lib/utils";

type CatalogueImageProps = Omit<ImageProps, "onError"> & {
  fallbackTitle?: string;
  placeholderClassName?: string;
};

export function CatalogueImage({
  src,
  alt,
  fallbackTitle,
  placeholderClassName,
  className,
  ...props
}: CatalogueImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        role="img"
        aria-label={alt || fallbackTitle || "Vasudhaiva incense"}
        className={cn(
          "flex h-full w-full flex-col items-center justify-center bg-[#f3e4c7] p-4 text-center text-[#8b631f]",
          placeholderClassName,
        )}
      >
        <LotusMark className="h-9 w-9 opacity-75" />
        {fallbackTitle && (
          <span className="mt-2 font-display text-sm font-medium text-[#373127]">
            {fallbackTitle}
          </span>
        )}
      </div>
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      className={className}
      onError={() => setFailed(true)}
      {...props}
    />
  );
}
