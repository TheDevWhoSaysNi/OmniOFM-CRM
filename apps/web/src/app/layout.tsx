import type { Metadata, Viewport } from "next"
import { Bricolage_Grotesque, Inter, JetBrains_Mono } from "next/font/google"
import { Toaster } from "@/components/ui/sonner"
import { ThemeProvider } from "@/components/theme-provider"
import "./globals.css"

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-display", weight: ["500", "700", "800"] })
const body = Inter({ subsets: ["latin"], variable: "--font-body" })
const data = JetBrains_Mono({ subsets: ["latin"], variable: "--font-data", weight: ["400", "500"] })

export const metadata: Metadata = {
  title: "OmniOFM CRM",
  description: "One workspace for every creator inbox, chatter shift, vault and dollar earned.",
}

export const viewport: Viewport = {
  colorScheme: "dark",
  themeColor: "#000000",
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${display.variable} ${body.variable} ${data.variable} font-sans antialiased`}>
        <ThemeProvider>
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  )
}
