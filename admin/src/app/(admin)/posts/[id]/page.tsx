import { notFound } from 'next/navigation';
import { PostDetail } from '@/components/post-detail';
import { getPosts } from '@/lib/server/sheets';
import { readShopSettings } from '@/lib/server/shop';
import { getConnection as getInstagram } from '@/lib/server/instagram';
import { getConnection } from '@/lib/server/threads';

export default async function PostPage({ params }: PageProps<'/posts/[id]'>) {
  const { id } = await params;
  const [posts, connection, shop, instagram] = await Promise.all([
    getPosts(),
    getConnection().catch(() => null),
    readShopSettings().catch(() => null),
    getInstagram().catch(() => null),
  ]);
  const post = posts.find((p) => p.postId === id);
  if (!post) notFound();
  const categories = [...new Set(posts.map((p) => p.content?.category).filter((c): c is string => Boolean(c)))].sort();
  return (
    <PostDetail
      post={post}
      categories={categories}
      shop={{
        hidden: shop?.hidden.includes(post.postId) ?? false,
        listed: Boolean(post.content?.analyzedAt) && post.media.some((m) => m.driveId),
      }}
      threads={connection ?? { configured: false, connected: false, username: '', expiresAt: '' }}
      instagram={instagram ?? { configured: false, connected: false, username: '', expiresAt: '', autoFeed: true, autoStory: true }}
    />
  );
}
