export const mainNavigation = [
  { href: "/", label: "Home" },
  { href: "/fragrances", label: "Our Fragrances" },
  { href: "/about", label: "About Us" },
  { href: "/why-vasudhaiva", label: "Why Vasudhaiva" },
  { href: "/contact", label: "Contact" },
] as const;

export const shopLinks = [
  { href: "/fragrances", label: "All Fragrances" },
  { href: "/fragrances?type=agarbatti", label: "Agarbatti" },
  { href: "/fragrances?type=dhupbatti", label: "Dhupbatti" },
  { href: "/fragrances?featured=true", label: "Featured Collection" },
  { href: "/wishlist", label: "Wishlist" },
] as const;

export const supportLinks = [
  { href: "/contact", label: "Contact Us" },
  { href: "/track-order", label: "Track My Order" },
  { href: "/policies/shipping", label: "Shipping Policy" },
  { href: "/policies/returns", label: "Return & Refund Policy" },
  { href: "/policies/cancellation", label: "Cancellation Policy" },
  { href: "/policies/privacy", label: "Privacy Policy" },
  { href: "/policies/terms", label: "Terms & Conditions" },
  { href: "/bulk-orders", label: "Business & Bulk Enquiries" },
] as const;

export const accountLinks = [
  { href: "/account", label: "My Account" },
  { href: "/account/orders", label: "My Orders" },
  { href: "/account/addresses", label: "Saved Addresses" },
  { href: "/account/wishlist", label: "Wishlist" },
  { href: "/account/profile", label: "Profile" },
] as const;

export const enquiryTypes = [
  { value: "product", label: "Product enquiry" },
  { value: "order", label: "Order support" },
  { value: "bulk", label: "Bulk order" },
  { value: "wholesale", label: "Wholesale" },
  { value: "distributorship", label: "Distributorship" },
  { value: "general", label: "General enquiry" },
] as const;

export const productTypeLabels = {
  agarbatti: "Agarbatti",
  dhupbatti: "Dhupbatti",
} as const;

export const fragranceProfileOptions = [
  "Floral",
  "Woody",
  "Herbal",
  "Spiritual",
  "Traditional",
  "Refreshing",
] as const;
