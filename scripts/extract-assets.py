#!/usr/bin/env python3
"""Extract usable artwork from the supplied Vasudhaiva design references.

The source references are intentionally used directly. No stock or generated
artwork is introduced. Extracted product illustrations are temporary concept
art until the business supplies product photography.
"""
from pathlib import Path
from PIL import Image, ImageEnhance, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
REF = ROOT / "docs" / "references"
OUT = ROOT / "public" / "assets"

BRAND = OUT / "brand"
ART = OUT / "art"
PRODUCTS = OUT / "products"
RITUAL = OUT / "ritual"

for directory in (BRAND, ART, PRODUCTS, RITUAL):
    directory.mkdir(parents=True, exist_ok=True)


def save_webp(image: Image.Image, path: Path, quality: int = 90) -> None:
    image.save(path, "WEBP", quality=quality, method=6)


def upscale(image: Image.Image, scale: float = 2.0) -> Image.Image:
    resized = image.resize(
        (round(image.width * scale), round(image.height * scale)),
        Image.Resampling.LANCZOS,
    )
    return resized.filter(ImageFilter.UnsharpMask(radius=1.2, percent=70, threshold=3))


# Brand emblem: the supplied PNG already has a transparent canvas.
logo = Image.open(REF / "Vasudhaiv Luxury Incense Emblem.png").convert("RGBA")
logo = logo.crop(logo.getbbox())
logo.thumbnail((1200, 500), Image.Resampling.LANCZOS)
logo.save(BRAND / "vasudhaiva-logo.png", optimize=True)
save_webp(logo, BRAND / "vasudhaiva-logo.webp", 94)

# Hero artwork: cropped from the supplied contact-page composition, excluding
# all reference copy and navigation so it can be composed as a responsive asset.
contact = Image.open(REF / "Vasudhaiva Contact Us Cosmic Landing Page.png").convert("RGB")
hero = contact.crop((470, 70, 1199, 535))
save_webp(hero, ART / "hero-sage-earth.webp", 94)
save_webp(upscale(hero, 1.5), ART / "hero-sage-earth@2x.webp", 92)

# Earth horizon strip (arc, sun glow and stars only; reference copy excluded).
why = Image.open(REF / "Vasudhaiva_ One World, One Fragrance.png").convert("RGB")
earth = why.crop((0, 995, 1199, 1220))
save_webp(earth, ART / "earth-horizon.webp", 92)

# Ritual photography, cropped inside the ornamental frames.
about = Image.open(REF / "Vasudhaiva_ The Essence of India.png").convert("RGB")
journey = about.crop((75, 515, 505, 724))
save_webp(journey, RITUAL / "journey-incense.webp", 92)

commitment = about.crop((430, 1030, 955, 1260))
save_webp(commitment, RITUAL / "commitment-resins.webp", 92)

inspiration = why.crop((55, 725, 615, 995))
save_webp(inspiration, RITUAL / "inspiration-lotus.webp", 92)

# Space / incense atmosphere crops used for detail page and editorial panels.
gallery_incense = why.crop((55, 725, 360, 995))
save_webp(gallery_incense, RITUAL / "incense-burning.webp", 92)

flowers = why.crop((245, 725, 615, 915))
save_webp(flowers, RITUAL / "lotus-flowers.webp", 92)

# The 13 supplied fragrance illustrations. Card artwork is cropped above its
# copy, gently upscaled and kept on the original parchment field.
fragrances = Image.open(REF / "Vasudhaiva Fragrances Collection.png").convert("RGB")

cards = [
    # slug, x, y, width, height, crop top, crop bottom
    ("kasturi", 31, 568, 222, 218, 72, 188),
    ("rudraksha-scented", 273, 568, 222, 218, 72, 188),
    ("mallika-masala", 516, 568, 222, 218, 72, 188),
    ("ved-masala", 758, 568, 222, 218, 72, 188),
    ("white-rose-scent", 31, 803, 222, 218, 72, 188),
    ("kashi-scented", 273, 803, 222, 218, 72, 188),
    ("bel-patra", 516, 803, 222, 218, 72, 188),
    ("mango-scented", 758, 803, 222, 218, 72, 188),
    ("dry-flora-loban", 26, 1044, 196, 220, 58, 182),
    ("lavender-masala", 227, 1044, 196, 220, 58, 182),
    ("pakeezah-masala", 424, 1044, 196, 220, 58, 182),
    ("vanilla-masala", 617, 1044, 196, 220, 58, 182),
    ("oud-scented", 808, 1044, 196, 220, 58, 182),
]

for slug, x, y, width, height, top, bottom in cards:
    left = x + 6
    right = x + width - 6
    crop = fragrances.crop((left, y + top, right, y + bottom))
    crop = upscale(crop, 2.4)
    crop = ImageEnhance.Contrast(crop).enhance(1.03)
    save_webp(crop, PRODUCTS / f"{slug}.webp", 92)

print("Extracted Vasudhaiva assets into", OUT)
