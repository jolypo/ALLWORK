import "summernote/dist/summernote-lite.css";
import { Busy } from "./Busy";
import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/500.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import "./globals.css";
export const metadata = { title: "وثائق | ملفاتي ورموز QR" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <link rel="stylesheet" href="/fonts/catalog.css" />
      </head>
      <body>
        {children}
        <Busy />
      </body>
    </html>
  );
}
