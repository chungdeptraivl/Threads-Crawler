import { headers } from 'next/headers';
import { SettingsPanel } from '@/components/settings-panel';
import { InstagramSettingsCard } from '@/components/instagram-settings-card';
import { ShopSettingsCard } from '@/components/shop-settings-card';
import { getConnection as getInstagram } from '@/lib/server/instagram';
import { readShopSettings } from '@/lib/server/shop';
import { env } from '@/lib/server/env';
import { spreadsheetUrl } from '@/lib/server/sheets';
import { getConnection } from '@/lib/server/threads';

export default async function SettingsPage({ searchParams }: PageProps<'/settings'>) {
  const sp = await searchParams;
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  const origin = `${proto.split(',')[0]}://${host.split(',')[0]}`;
  const [connection, shop, instagram] = await Promise.all([getConnection(), readShopSettings(), getInstagram()]);
  const e = env();
  return (
    <div className="space-y-5">
    <SettingsPanel
      connection={connection}
      redirectUri={`${origin}/api/threads/callback`}
      origin={origin}
      sheetUrl={spreadsheetUrl()}
      gemini={{ configured: Boolean(e.gemini.apiKey), model: e.gemini.model, fallback: e.gemini.fallbackModel }}
      flash={{
        connected: typeof sp.connected === 'string' ? sp.connected : '',
        error: typeof sp.error === 'string' ? sp.error : '',
      }}
    />
      <div className="mx-auto max-w-3xl space-y-5">
        <InstagramSettingsCard
          connection={instagram}
          redirectUri={`${origin}/api/instagram/callback`}
          flash={typeof sp.ig === 'string' ? sp.ig : ''}
        />
        <ShopSettingsCard
          shopUrl={`${origin}/shop`}
          initial={{ name: shop.name, tagline: shop.tagline, contact: shop.contact, hiddenCount: shop.hidden.length }}
        />
      </div>
    </div>
  );
}
