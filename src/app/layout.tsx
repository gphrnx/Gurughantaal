import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Cormorant_Garamond, Inter, Noto_Sans_Devanagari, Noto_Serif_Devanagari } from "next/font/google";
import "./globals.css";
import { absoluteUrl } from "@/lib/utils";

const cormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-cormorant",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const notoSansDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  weight: ["400", "600"],
  variable: "--font-hindi",
  display: "swap",
  preload: false,
});

const notoSerifDevanagari = Noto_Serif_Devanagari({
  subsets: ["devanagari"],
  weight: ["400", "600"],
  variable: "--font-hindi-display",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  metadataBase: new URL(absoluteUrl("/")),
  title: {
    default: "Vasudhaiva | Agarbatti & Dhupbatti",
    template: "%s | Vasudhaiva",
  },
  description:
    "Explore Vasudhaiva agarbatti and dhupbatti — traditional Indian fragrances created for everyday ritual, quiet contemplation and a sense of home.",
  applicationName: "Vasudhaiva",
  keywords: [
    "Vasudhaiva",
    "agarbatti",
    "dhupbatti",
    "Indian incense",
    "incense sticks",
    "fragrance",
  ],
  authors: [{ name: "Vasudhaiva" }],
  creator: "Vasudhaiva",
  openGraph: {
    type: "website",
    locale: "en_IN",
    siteName: "Vasudhaiva",
    title: "Vasudhaiva | Agarbatti & Dhupbatti",
    description:
      "Traditional Indian fragrances for everyday ritual, quiet contemplation and the spaces that hold us together.",
    url: "/",
    images: [{ url: "/assets/social/og-vasudhaiva.jpg", width: 1200, height: 630, alt: "Vasudhaiva — Agarbatti & Dhupbatti" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Vasudhaiva | Agarbatti & Dhupbatti",
    description:
      "Traditional Indian fragrances for everyday ritual, quiet contemplation and togetherness.",
    images: ["/assets/social/og-vasudhaiva.jpg"],
  },
  robots: {
    index: true,
    follow: true,
  },
  icons: {
    icon: "/favicon.png",
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#061322",
  colorScheme: "light",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Opt pages into dynamic rendering so Next.js injects the per-request CSP nonce.
  await headers();
  return (
    <html
      lang="en-IN"
      className={`${cormorant.variable} ${inter.variable} ${notoSansDevanagari.variable} ${notoSerifDevanagari.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
