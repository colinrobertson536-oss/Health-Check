import { createAuthClient } from 'better-auth/react';

export const authClient = createAuthClient({
  // In the browser, always talk to the site the page was loaded from, so a
  // stale NEXT_PUBLIC_APP_URL (e.g. a renamed Vercel domain) can't break login.
  baseURL:
    typeof window !== 'undefined'
      ? window.location.origin
      : (process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'),
});

export const { useSession, signIn, signOut, signUp } = authClient;
