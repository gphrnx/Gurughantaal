import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Cormorant_Garamond, Inter, Noto_Sans_Devanagari, Noto_Serif_Devanagari } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { getThemeInitScript } from "@/lib/theme";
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
    default: "Vasudhaiva | GURU GHANTAAL SUGANDHI & DHOOPBATTI",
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
    title: "Vasudhaiva | GURU GHANTAAL SUGANDHI & DHOOPBATTI",
    description:
      "Traditional Indian fragrances for everyday ritual, quiet contemplation and the spaces that hold us together.",
    url: "/",
    images: [{ url: "/assets/social/og-vasudhaiva.jpg", width: 1200, height: 630, alt: "Vasudhaiva — GURU GHANTAAL SUGANDHI & DHOOPBATTI" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Vasudhaiva | GURU GHANTAAL SUGANDHI & DHOOPBATTI",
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
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F8F1E3" },
    { media: "(prefers-color-scheme: dark)", color: "#061322" },
  ],
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Opt pages into dynamic rendering so Next.js injects the per-request CSP nonce.
  const requestHeaders = await headers();
  const nonce = requestHeaders.get("x-nonce") ?? undefined;
  return (
    <html
      lang="en-IN"
      suppressHydrationWarning
      className={`${cormorant.variable} ${inter.variable} ${notoSansDevanagari.variable} ${notoSerifDevanagari.variable}`}
    >
      <head>
        <meta name="color-scheme" content="light dark" />
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: getThemeInitScript() }}
        />
      </head>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
