import type { ReactNode } from "react";
import { Inter, Source_Serif_4 } from "next/font/google";

// The page's <html> and <body>, with the design's two fonts (D-059). next/font downloads the files at
// build time and the app serves them: the browser asks Google for nothing. Kept out of index.ts, so the
// unit tests, which import the shared components, never load next/font.
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--tufi-font-inter" });
const serif = Source_Serif_4({ subsets: ["latin"], display: "swap", variable: "--tufi-font-source-serif" });

export function Document({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${serif.variable}`}>
      <body>{children}</body>
    </html>
  );
}
