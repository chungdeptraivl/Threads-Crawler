import { notFound } from 'next/navigation';
import { PostDetail } from '@/components/post-detail';
import { getPosts } from '@/lib/server/sheets';
import { getConnection } from '@/lib/server/threads';

export default async function PostPage({ params }: PageProps<'/posts/[id]'>) {
  const { id } = await params;
  const [posts, connection] = await Promise.all([getPosts(), getConnection().catch(() => null)]);
  const post = posts.find((p) => p.postId === id);
  if (!post) notFound();
  const categories = [...new Set(posts.map((p) => p.content?.category).filter((c): c is string => Boolean(c)))].sort();
  return (
    <PostDetail
      post={post}
      categories={categories}
      threads={connection ?? { configured: false, connected: false, username: '', expiresAt: '' }}
    />
  );
}
