import type { Metadata } from 'next';
import { Inter, JetBrains_Mono, Rubik } from 'next/font/google';
import './globals.css';
import { AppProvider } from '@/context/AppContext';
import { GlobalOverlays } from '@/components/GlobalOverlays';

const inter = Inter({
  subsets: ['latin', 'cyrillic', 'cyrillic-ext'],
  variable: '--font-inter',
  display: 'swap',
});

const rubik = Rubik({
  subsets: ['latin', 'cyrillic', 'cyrillic-ext'],
  variable: '--font-rubik',
  weight: ['500', '600', '700', '800'],
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin', 'cyrillic', 'cyrillic-ext'],
  variable: '--font-jetbrains-mono',
  weight: ['500', '600', '700'],
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Ignis — Streamlit викторина аренасы',
  description:
    'Ignis — Streamlit және Python бойынша қазақ тіліндегі интерактивті код-арена',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="kk"
      className={`${inter.variable} ${rubik.variable} ${jetbrainsMono.variable}`}
    >
      <body className="ignis-bg font-sans antialiased text-slate-100 selection:bg-[#FF5E1A]/35 selection:text-white">
        <AppProvider>
          {children}
          <GlobalOverlays />
        </AppProvider>
      </body>
    </html>
  );
}
