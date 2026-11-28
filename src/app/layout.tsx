import type { Metadata } from "next";
import { Document } from "@/components/Document";
import { rootMetadata } from "./rootMetadata";
import "./globals.css";

export const metadata: Metadata = rootMetadata;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return <Document>{children}</Document>;
}
