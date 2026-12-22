import { LoginForm } from './login-form';

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const next = (await searchParams).next;
  const target = typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : '/';
  return (
    <div className="grid min-h-screen place-items-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-2xl bg-ink text-xl font-bold text-white">@</span>
          <div>
            <h1 className="text-lg font-semibold">Threads Studio</h1>
            <p className="text-sm text-ink-soft">Quản trị bài đăng</p>
          </div>
        </div>
        <LoginForm next={target} />
      </div>
    </div>
  );
}
