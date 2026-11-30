import 'server-only';

export function getAppUrl(): string {
  const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const vercelUrl = vercelHost ? `https://${vercelHost}` : undefined;
  // A property lookup prevents Next.js from inlining the legacy public URL.
  const legacyUrl = Reflect.get(process.env, 'NEXT_PUBLIC_APP_URL');
  const appUrl = process.env.APP_URL || vercelUrl || legacyUrl || 'http://localhost:3000';

  return appUrl.replace(/\/+$/, '');
}
