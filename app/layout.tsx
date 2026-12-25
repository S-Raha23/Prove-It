import type { Metadata } from "next";
import { Bricolage_Grotesque, Caveat, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const display = Bricolage_Grotesque({ variable: "--font-bricolage", subsets: ["latin"] });
const mono = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"] });
const pen = Caveat({ variable: "--font-caveat", subsets: ["latin"], weight: "700" });

export const metadata: Metadata = {
  title: "Prove It",
  description: "You submitted the code. Can you prove you understand it?",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${mono.variable} ${pen.variable}`}>
      <body>{children}</body>
    </html>
  );
}
