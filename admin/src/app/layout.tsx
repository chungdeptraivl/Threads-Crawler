import type { Metadata } from 'next';
import { Be_Vietnam_Pro } from 'next/font/google';
import './globals.css';

const font = Be_Vietnam_Pro({
  variable: '--font-be-vietnam',
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600', '700'],
});

export const metadata: Metadata = {
  title: 'Threads Studio – Quản trị bài đăng',
  description: 'Quản lý bài đăng Threads đã thu thập, phân loại bằng AI và đăng lại.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="vi" className={`${font.variable} h-full`}>
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
