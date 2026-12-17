"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { ChevronLeft, ChevronRight, Expand, X } from "lucide-react";
import { CatalogueImage } from "@/components/catalogue/catalogue-image";
import type { ProductImageView } from "@/lib/types";
import { cn } from "@/lib/utils";

export function ProductGallery({
  images,
  productName,
  isPreview,
}: {
  images: ProductImageView[];
  productName: string;
  isPreview: boolean;
}) {
  const [active, setActive] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const activeImage = images[active] ?? images[0];
  const hasMultiple = images.length > 1;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (zoomed) {
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
      closeRef.current?.focus();
    } else if (dialog.open) {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    }
  }, [zoomed]);

  useEffect(() => {
    if (!zoomed || !hasMultiple) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "ArrowLeft") setActive((index) => (index - 1 + images.length) % images.length);
      if (event.key === "ArrowRight") setActive((index) => (index + 1) % images.length);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [zoomed, hasMultiple, images.length]);

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    const dialog = dialogRef.current;
    if (!dialog || event.target !== dialog || event.detail === 0) return;
    const rect = dialog.getBoundingClientRect();
    const clickedOutside =
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom;
    if (clickedOutside) {
      setZoomed(false);
    }
  }

  if (!activeImage) return null;

  return (
    <div>
      <div className="relative overflow-hidden rounded-2xl border border-[#c99a42]/45 bg-[#f3e2c1]">
        <button
          type="button"
          onClick={() => setZoomed(true)}
          className="group relative block aspect-[16/10] w-full cursor-zoom-in bg-[#f7ecd5] p-3 sm:p-5"
          aria-label={`Zoom image of ${activeImage.alt || productName}`}
        >
          <CatalogueImage
            src={activeImage.url}
            alt={activeImage.alt || `${productName} product image`}
            fallbackTitle={productName}
            fill
            preload
            fetchPriority="high"
            sizes="(max-width: 768px) 100vw, 50vw"
            className="object-contain"
          />
          <span className="absolute bottom-3 right-3 grid h-10 w-10 place-items-center rounded-full border border-[#c99a42]/60 bg-[#fff9ec]/90 text-[#061322] shadow-sm transition group-hover:bg-white">
            <Expand size={16} />
          </span>
        </button>
        {isPreview && (
          <span className="absolute left-3 top-3 badge badge-gold bg-[#fff9ec]/92">
            Illustrated concept
          </span>
        )}
      </div>

      {hasMultiple && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Product images">
          {images.map((image, index) => (
            <button
              key={image.id}
              type="button"
              onClick={() => setActive(index)}
              aria-label={`View image ${index + 1}: ${image.alt}`}
              aria-pressed={index === active}
              className={cn(
                "relative h-20 w-20 shrink-0 overflow-hidden rounded-lg border bg-[#f3e2c1] transition",
                index === active
                  ? "border-[#8b631f] ring-2 ring-[#c99a42]/25"
                  : "border-[#c99a42]/30 opacity-75 hover:opacity-100",
              )}
            >
              <CatalogueImage src={image.url} alt="" fallbackTitle="" fill sizes="80px" className="object-cover" />
            </button>
          ))}
        </div>
      )}

      {zoomed && (
        <dialog
          ref={dialogRef}
          aria-label="Product image viewer"
          {...({ closedby: "any" } as Record<string, string>)}
          onCancel={(event) => {
            event.preventDefault();
            setZoomed(false);
          }}
          onClick={handleBackdropClick}
          className="lightbox-dialog fixed inset-0 m-auto flex h-[85vh] max-h-none w-[min(94vw,960px)] max-w-none items-center justify-center overflow-visible border-0 bg-transparent p-0 text-[#f7dfa4] shadow-none"
        >
          <button
            ref={closeRef}
            type="button"
            onClick={() => setZoomed(false)}
            className="absolute right-2 top-2 z-10 grid h-11 w-11 place-items-center rounded-full border border-[#c99a42]/45 bg-[#061322] text-[#f7dfa4]"
            aria-label="Close image viewer"
          >
            <X size={20} />
          </button>
          <div className="relative h-[80vh] w-[min(92vw,900px)]">
            <CatalogueImage
              src={activeImage.url}
              alt={activeImage.alt}
              fallbackTitle={productName}
              fill
              sizes="90vw"
              className="object-contain"
            />
          </div>
          {hasMultiple && (
            <>
              <button
                type="button"
                onClick={() => setActive((index) => (index - 1 + images.length) % images.length)}
                className="absolute left-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-[#c99a42]/45 bg-[#061322] text-[#f7dfa4]"
                aria-label="Previous image"
              >
                <ChevronLeft size={22} />
              </button>
              <button
                type="button"
                onClick={() => setActive((index) => (index + 1) % images.length)}
                className="absolute right-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-[#c99a42]/45 bg-[#061322] text-[#f7dfa4]"
                aria-label="Next image"
              >
                <ChevronRight size={22} />
              </button>
            </>
          )}
        </dialog>
      )}
    </div>
  );
}
