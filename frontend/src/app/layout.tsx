import { type Metadata } from "next";
import { Instrument_Sans, Source_Serif_4 } from "next/font/google";
import { type FC, type PropsWithChildren } from "react";
import { Toaster } from "~/libs/components/ui/ui";

import "./globals.css";

const instrumentSans = Instrument_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
});

const sourceSerif = Source_Serif_4({
  variable: "--font-serif",
  subsets: ["latin"],
});

const metadata = {
  title: "Syncpad",
  description: "Collaborative notes that stay in sync.",
} satisfies Metadata;

type Properties = PropsWithChildren;

const RootLayout: FC<Properties> = ({ children }) => {
  return (
    <html
      lang="en"
      className={`${instrumentSans.variable} ${sourceSerif.variable} antialiased`}
    >
      <body>
        {children}
        <Toaster position="bottom-right" />
      </body>
    </html>
  );
};

export { metadata };
export default RootLayout;
