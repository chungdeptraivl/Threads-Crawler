import { ScheduleView } from '@/components/schedule-view';
import { getScheduleConfig } from '@/lib/server/autopost';
import { getPosts } from '@/lib/server/sheets';
import { getConnection } from '@/lib/server/threads';

export default async function SchedulePage() {
  const [posts, { config, done }, connection] = await Promise.all([
    getPosts(),
    getScheduleConfig(),
    getConnection().catch(() => null),
  ]);
  return <ScheduleView posts={posts} config={config} done={done} threadsUser={connection?.connected ? connection.username : ''} />;
}
