import { PostBrowser } from '@/components/post-browser';
import { getPosts, spreadsheetUrl } from '@/lib/server/sheets';

export default async function DashboardPage() {
  const posts = await getPosts();
  return <PostBrowser posts={posts} sheetUrl={spreadsheetUrl()} />;
}
