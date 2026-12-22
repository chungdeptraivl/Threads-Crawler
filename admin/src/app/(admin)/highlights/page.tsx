import { HighlightsView, type HighlightProduct } from '@/components/highlights-view';
import { getHighlightDone } from '@/lib/server/highlight-store';
import { getConnection } from '@/lib/server/instagram';
import { getPosts } from '@/lib/server/sheets';

export default async function HighlightsPage() {
  const [posts, done, instagram] = await Promise.all([getPosts(), getHighlightDone(), getConnection().catch(() => null)]);
  const products: HighlightProduct[] = posts
    .filter((p) => p.media.some((m) => m.driveId))
    .map((p) => {
      const first = p.media.find((m) => m.kind === 'image' && m.driveId) ?? p.media.find((m) => m.driveId);
      return {
        id: p.postId,
        name: p.content?.productName || p.caption.split('\n')[0]?.slice(0, 80) || 'Sản phẩm',
        category: p.content?.category ?? '',
        coverId: first?.driveId ?? '',
        highlights: p.content?.highlights ?? [],
        igStory: p.content?.igStory ?? '',
        igStoryAt: p.content?.igStoryAt ?? '',
        igStatus: p.content?.igStatus ?? '',
      };
    });
  return <HighlightsView products={products} done={done} instagram={instagram?.connected ? instagram.username : ''} />;
}
