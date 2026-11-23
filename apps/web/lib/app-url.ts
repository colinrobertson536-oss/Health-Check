import 'server-only';

export function getAppUrl(): string {
  const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const vercelUrl = vercelHost ? `https://${vercelHost}` : undefined;
  const appUrl =
    process.env.APP_URL || vercelUrl || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

  return appUrl.replace(/\/+$/, '');
}
