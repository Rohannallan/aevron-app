import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "sonner";
import AppStoreProvider from "@/components/AppStoreProvider";
import ContentSkeleton from "@/components/ContentSkeleton";
import MotionRoot from "@/components/MotionRoot";
import MainContentShell from "@/components/MainContentShell";
import PersistentSidebar from "@/components/PersistentSidebar";
import PersistentTopBar from "@/components/PersistentTopBar";
import WalkthroughProvider from "@/components/WalkthroughProvider";
import { getUser } from "@/lib/auth/get-user";
import { getUserShell } from "@/lib/data/cached-user-shell";
import { glass } from "@/lib/design-tokens";
import { absoluteUrl, siteUrl } from "@/lib/seo/site-url";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: {
    default: 'Aevron',
    template: '%s',
  },
  description:
    'Aevron is autonomous cognitive infrastructure — capture thoughts, map them, and keep or kill what follows.',
  applicationName: 'Aevron',
  keywords: [
    'Aevron',
    'cognitive infrastructure',
    'corpus map',
    'second brain',
    'note taking',
    'idea development',
  ],
  openGraph: {
    type: 'website',
    locale: 'en_US',
    siteName: 'Aevron',
    title: 'Aevron — Cognitive Infrastructure',
    description:
      'When did you last finish a thought? Aevron keeps working on your ideas while you are away.',
    url: absoluteUrl('/'),
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Aevron — Cognitive Infrastructure',
    description:
      'When did you last finish a thought? Aevron keeps working on your ideas while you are away.',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true },
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '48x48' },
      { url: '/favicon.svg', type: 'image/svg+xml' },
    ],
    apple: { url: '/apple-touch-icon.png', sizes: '180x180' },
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0d0d14',
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getUser()

  let userDisplayName = ''
  let walkthroughFlags = null
  if (user) {
    // One profile query, cached across requests (was two uncached selects).
    const shell = await getUserShell(user.id)
    userDisplayName = shell.displayName
    walkthroughFlags = shell.walkthroughFlags
  }

  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <AppStoreProvider
          userId={user?.id ?? null}
          userEmail={user?.email ?? ''}
          userDisplayName={userDisplayName}
        >
          <PersistentSidebar />
          <PersistentTopBar />
          <MainContentShell>
            <Suspense fallback={<ContentSkeleton />}>
              <WalkthroughProvider flags={walkthroughFlags}>
                <MotionRoot>{children}</MotionRoot>
              </WalkthroughProvider>
            </Suspense>
          </MainContentShell>
        </AppStoreProvider>
        <Toaster
          position="bottom-right"
          toastOptions={{
            style: glass.toast,
          }}
        />
      </body>
    </html>
  );
}
