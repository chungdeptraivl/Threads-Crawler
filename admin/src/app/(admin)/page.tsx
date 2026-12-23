import { PostBrowser } from '@/components/post-browser';
import { getAllPosts, spreadsheetUrl } from '@/lib/server/sheets';

export default async function DashboardPage() {
  const posts = await getAllPosts();
  return <PostBrowser posts={posts} sheetUrl={spreadsheetUrl()} />;
}
