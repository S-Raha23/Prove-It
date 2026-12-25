import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Prove It",
  description: "You submitted the code. Can you prove you understand it?",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
