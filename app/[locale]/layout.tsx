import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
import {Inter, Geist_Mono} from 'next/font/google';
import {Analytics} from '@vercel/analytics/next';
import {hasLocale, NextIntlClientProvider} from 'next-intl';
import {getTranslations, setRequestLocale} from 'next-intl/server';
import {routing} from '@/i18n/routing';
import '../globals.css';
import Header from '../components/Header';
import Spotlight from '../components/Spotlight';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap'
});

const geistMono = Geist_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap'
});

// Resolves relative Open Graph image URLs. Vercel provides the production
// domain on every deployment; local builds fall back to the live site.
const SITE_URL = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : 'https://daniel-portfolio-v2-lovat.vercel.app';

type LocaleParams = {params: Promise<{locale: string}>};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({locale}));
}

export async function generateMetadata({
  params
}: LocaleParams): Promise<Metadata> {
  const {locale} = await params;
  if (!hasLocale(routing.locales, locale)) return {};

  const t = await getTranslations({locale, namespace: 'Metadata'});
  const title = t('title');
  const description = t('description');

  return {
    metadataBase: new URL(SITE_URL),
    title,
    description,
    openGraph: {
      type: 'profile',
      siteName: 'Daniel Tapia',
      title,
      description,
      locale: locale === 'es' ? 'es_EC' : 'en_US',
      alternateLocale: locale === 'es' ? 'en_US' : 'es_EC',
      firstName: 'Daniel',
      lastName: 'Tapia',
      images: [
        {url: '/Profile.jpg', width: 1024, height: 1024, alt: 'Daniel Tapia'}
      ]
    },
    twitter: {
      card: 'summary',
      title,
      description,
      images: ['/Profile.jpg']
    }
  };
}

export default async function LocaleLayout({
  children,
  params
}: Readonly<LocaleParams & {children: React.ReactNode}>) {
  const {locale} = await params;
  if (!hasLocale(routing.locales, locale)) notFound();

  // Enables static rendering for every page under this layout.
  setRequestLocale(locale);

  return (
    <html lang={locale}>
      <body
        className={`${inter.variable} ${geistMono.variable} font-sans antialiased`}
      >
        <Spotlight />
        <NextIntlClientProvider>
          <Header />
          <main className="min-h-screen">{children}</main>
        </NextIntlClientProvider>
        <Analytics />
      </body>
    </html>
  );
}
