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
      <main className="mx-auto max-w-7xl px-4 pb-24 pt-6 sm:px-6">{children}</main>
    </ToastProvider>
  );
}
