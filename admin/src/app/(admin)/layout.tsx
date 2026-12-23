import { AppHeader } from '@/components/app-header';
import { ToastProvider } from '@/components/toast';
import { getConnection } from '@/lib/server/threads';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: LayoutProps<'/'>) {
  const threadsUser = await getConnection()
    .then((c) => (c.connected ? c.username : ''))
    .catch(() => '');
  return (
    <ToastProvider>
      <AppHeader threadsUser={threadsUser} />
      <main className="mx-auto max-w-7xl px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 md:pt-6">{children}</main>
    </ToastProvider>
  );
}
