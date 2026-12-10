-- Vasudhaiva catalogue seed
-- Names and short descriptions come from the supplied brand reference.
-- No price, pack size, stock, certification or review data is invented.
-- Products are created as drafts; publish them from /admin only after prices,
-- pack sizes and stock have been configured and verified.

insert into public.fragrances (slug, hindi_name, english_name, description, category, image_url, accent, sort_order)
values
  ('kasturi', 'कस्तूरी', 'Kasturi', 'A rich, warm aroma that soothes and grounds.', 'woody', '/assets/products/kasturi.webp', '#9B5D35', 1),
  ('rudraksha-scented', 'रुद्राक्ष सेंटेड', 'Rudraksha Scented', 'A divine fragrance for meditation and focus.', 'spiritual', '/assets/products/rudraksha-scented.webp', '#8B4F2C', 2),
  ('mallika-masala', 'मल्लिका मसाला', 'Mallika Masala', 'A classic floral blend with a soft, sweet finish.', 'floral', '/assets/products/mallika-masala.webp', '#A96B4A', 3),
  ('ved-masala', 'वेद मसाला', 'Ved Masala', 'A traditional masala fragrance with depth and warmth.', 'traditional', '/assets/products/ved-masala.webp', '#7C4A2D', 4),
  ('white-rose-scent', 'व्हाइट रोज़ सेंट', 'White Rose Scent', 'A delicate rose fragrance for calm, everyday moments.', 'floral', '/assets/products/white-rose-scent.webp', '#B07A63', 5),
  ('kashi-scented', 'काशी सेंटेड', 'Kashi Scented', 'An evocative fragrance inspired by the spirit of Kashi.', 'spiritual', '/assets/products/kashi-scented.webp', '#8A5A3B', 6),
  ('bel-patra', 'बेल पत्र', 'Bel Patra', 'A green, sacred aroma associated with traditional worship.', 'herbal', '/assets/products/bel-patra.webp', '#5E6B3C', 7),
  ('mango-scented', 'मैंगो सेंटेड', 'Mango Scented', 'A ripe, fruity fragrance with a warm sweetness.', 'refreshing', '/assets/products/mango-scented.webp', '#B8873F', 8),
  ('dry-flora-loban', 'ड्राई फ्लोरा लोबान', 'Dry Flora Loban', 'A resinous loban blend with a dry, meditative character.', 'woody', '/assets/products/dry-flora-loban.webp', '#7A5A45', 9),
  ('lavender-masala', 'लैवेंडर मसाला', 'Lavender Masala', 'A soothing lavender masala for quiet evenings.', 'floral', '/assets/products/lavender-masala.webp', '#7B6A8E', 10),
  ('pakeezah-masala', 'पाकीज़ा मसाला', 'Pakeezah Masala', 'A refined masala fragrance with a rich, lingering note.', 'traditional', '/assets/products/pakeezah-masala.webp', '#9A6A45', 11),
  ('vanilla-masala', 'वनीला मसाला', 'Vanilla Masala', 'A soft vanilla warmth for comforting spaces.', 'refreshing', '/assets/products/vanilla-masala.webp', '#B08A5A', 12),
  ('oud-scented', 'ऊद सेंटेड', 'Oud Scented', 'A deep, woody oud fragrance for contemplation.', 'woody', '/assets/products/oud-scented.webp', '#6E4A34', 13)
on conflict (slug) do update set
  hindi_name = excluded.hindi_name,
  english_name = excluded.english_name,
  description = excluded.description,
  category = excluded.category,
  image_url = excluded.image_url,
  accent = excluded.accent,
  sort_order = excluded.sort_order;

insert into public.products (fragrance_id, slug, short_description, product_type, status)
select id, slug, description, null, 'draft'
from public.fragrances
on conflict (slug) do nothing;
