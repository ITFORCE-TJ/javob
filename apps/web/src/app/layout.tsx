import type { Metadata } from 'next';
import { Inter, Onest } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

const inter = Inter({ subsets: ['latin', 'cyrillic'], variable: '--font-inter' });
const onest = Onest({ subsets: ['latin', 'cyrillic'], variable: '--font-onest' });

export const metadata: Metadata = {
  title: { default: 'Javob', template: '%s · Javob' },
  description: 'AI отвечает клиентам в Telegram, WhatsApp, Instagram и Messenger',
};

// Applies the saved theme before paint, so there is no flash of the wrong theme.
const themeScript = `try{if(localStorage.getItem('javob-theme')==='dark')document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru" className={`${inter.variable} ${onest.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
