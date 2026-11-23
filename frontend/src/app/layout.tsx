import { PRODUCT_NAME } from "@shared/index";
import { type Metadata, type Viewport } from "next";
import { Geist_Mono, Instrument_Sans, Source_Serif_4 } from "next/font/google";
import { type FC, type PropsWithChildren } from "react";
import { ServiceWorkerRegistration } from "~/libs/components/service-worker-registration/service-worker-registration";
import { Toaster } from "~/libs/components/ui/ui";
import { getThemeScript } from "~/libs/helpers/get-theme-script.helper";

import "./globals.css";

const instrumentSans = Instrument_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
});

// With the optical-size axis, as the design requests it (opsz 8..60): the
// browser picks the cut drawn for each size, so the 36px title and the 17px
// body text do not share one design.
const sourceSerif = Source_Serif_4({
  variable: "--font-serif",
  subsets: ["latin"],
  axes: ["opsz"],
});

// Code in documents (ADR-0009): the name globals.css already gave
// --font-mono. Loaded here like the other two, so the static text before
// the editor mounts and the editor set code in the same font and nothing
// moves (ticket rich-text/04, «Решения»). Until it loads, a monospace
// fallback keeps the columns: next/font's adjusted fallback is Arial-based,
// so it is off.
const geistMono = Geist_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  fallback: ["ui-monospace", "Menlo", "monospace"],
  adjustFontFallback: false,
});

const metadata = {
  title: PRODUCT_NAME,
  description: "Collaborative notes that stay in sync.",
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
} satisfies Metadata;

// The window colour (the installed app's title bar, the mobile address bar)
// by the system's scheme: white, and the dark `--background` #161616. The
// script of <head> and the theme store rewrite both tags to the chosen theme
// (ADR-0028, decision 9). The manifest stays white: it has one value.
const viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#161616" },
  ],
} satisfies Viewport;

// Runs first in <head>, before any style sheet and before React: sets the
// class `dark` for an explicit choice or, with none, the OS's (ADR-0028). It is in
// the HTML, so the prerendered /offline-shell has it too.
const themeScript = getThemeScript();

type Properties = PropsWithChildren;

const RootLayout: FC<Properties> = ({ children }) => {
  return (
    <html
      lang="en"
      className={`${instrumentSans.variable} ${sourceSerif.variable} ${geistMono.variable} antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        {children}
        <Toaster position="bottom-right" />
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
};

export { metadata, viewport };
export default RootLayout;
