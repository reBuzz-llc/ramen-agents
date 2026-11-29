import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { GLASS_COOKIE, GLASS_DEFAULT, parseGlass, parseTheme, THEME_COLORS, THEME_COOKIE } from "@/lib/theme";
import localFont from "next/font/local";
import "./globals.css";
import { buildId } from "@/lib/build-id";
import NewBuildNotice from "./new-build-notice";
import NavProgress from "./nav-progress";
import { Suspense } from "react";

const JetBrainsMonoLatin = localFont({ src: [{ path: "./fonts/jetbrains-mono/latin.woff2", weight: "400", style: "normal" }, { path: "./fonts/jetbrains-mono/latin.woff2", weight: "700", style: "normal" }], display: "swap", adjustFontFallback: false, declarations: [{ prop: "unicode-range", value: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD" }] });
const JetBrainsMonoLatinExt = localFont({ src: [{ path: "./fonts/jetbrains-mono/latin-ext.woff2", weight: "400", style: "normal" }, { path: "./fonts/jetbrains-mono/latin-ext.woff2", weight: "700", style: "normal" }], display: "swap", preload: false, adjustFontFallback: false, declarations: [{ prop: "unicode-range", value: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF" }] });
const JetBrainsMonoVietnamese = localFont({ src: [{ path: "./fonts/jetbrains-mono/vietnamese.woff2", weight: "400", style: "normal" }, { path: "./fonts/jetbrains-mono/vietnamese.woff2", weight: "700", style: "normal" }], display: "swap", preload: false, adjustFontFallback: false, declarations: [{ prop: "unicode-range", value: "U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB" }] });
const JetBrainsMonoGreek = localFont({ src: [{ path: "./fonts/jetbrains-mono/greek.woff2", weight: "400", style: "normal" }, { path: "./fonts/jetbrains-mono/greek.woff2", weight: "700", style: "normal" }], display: "swap", preload: false, adjustFontFallback: false, declarations: [{ prop: "unicode-range", value: "U+0370-0377, U+037A-037F, U+0384-038A, U+038C, U+038E-03A1, U+03A3-03FF" }] });
const JetBrainsMonoCyrillic = localFont({ src: [{ path: "./fonts/jetbrains-mono/cyrillic.woff2", weight: "400", style: "normal" }, { path: "./fonts/jetbrains-mono/cyrillic.woff2", weight: "700", style: "normal" }], display: "swap", preload: false, adjustFontFallback: false, declarations: [{ prop: "unicode-range", value: "U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116" }] });
const JetBrainsMonoCyrillicExt = localFont({ src: [{ path: "./fonts/jetbrains-mono/cyrillic-ext.woff2", weight: "400", style: "normal" }, { path: "./fonts/jetbrains-mono/cyrillic-ext.woff2", weight: "700", style: "normal" }], display: "swap", preload: false, adjustFontFallback: false, declarations: [{ prop: "unicode-range", value: "U+0460-052F, U+1C80-1C8A, U+20B4, U+2DE0-2DFF, U+A640-A69F, U+FE2E-FE2F" }] });
const SCREEN_FONT = [JetBrainsMonoLatin, JetBrainsMonoLatinExt, JetBrainsMonoVietnamese, JetBrainsMonoGreek, JetBrainsMonoCyrillic, JetBrainsMonoCyrillicExt].map((f) => f.style.fontFamily).join(", ") + ", ui-monospace, Menlo, monospace";

export const metadata: Metadata = {
  title: "Bot Dashboard",
  description: "Watch what each bot on this Mac is doing, reading, and thinking.",
  applicationName: "Bots",
  // Add to Home Screen on iPhone and iPad: full-screen, with the status bar over the page's glass top bar.
  appleWebApp: { capable: true, title: "Bots", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false, email: false, address: false },
};

export async function generateViewport(): Promise<Viewport> {
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return {
    width: "device-width",
    initialScale: 1,
    // Draw under the notch, Dynamic Island and home indicator; the bars pad themselves with safe-area insets.
    viewportFit: "cover",
    colorScheme: theme === "system" ? "light dark" : theme,
    themeColor:
      theme === "system"
        ? [
            { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
            { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
          ]
        : THEME_COLORS[theme],
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const jar = await cookies();
  const theme = parseTheme(jar.get(THEME_COOKIE)?.value);
  const glass = parseGlass(jar.get(GLASS_COOKIE)?.value);
  return (
    <html
      lang="en"
      className="h-full"
      data-theme={theme === "system" ? undefined : theme}
      style={{ "--font-screen": SCREEN_FONT, ...(glass === GLASS_DEFAULT ? {} : { "--glass-t": String(glass / 100) }) } as React.CSSProperties}
      suppressHydrationWarning
    >
      <body className="min-h-full font-sans">
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        {children}
        <NewBuildNotice build={buildId()} />
      </body>
    </html>
  );
}
