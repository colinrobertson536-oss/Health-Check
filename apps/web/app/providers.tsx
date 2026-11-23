'use client';

import { useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { httpBatchLink } from '@trpc/client';
import superjson from 'superjson';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { Toaster } from '@/components/ui/sonner';
import { ModalProvider } from '@/components/modal/provider';
import { trpc } from '@/lib/trpc/client';
import { Analytics } from '@vercel/analytics/next';

export function Providers({ children, appUrl }: { children: ReactNode; appUrl: string }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 1000 * 30,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  const [trpcClient] = useState(() =>
    trpc.createClient({
      links: [
        httpBatchLink({
          url: typeof window === 'undefined' ? `${appUrl}/api/trpc` : '/api/trpc',
          transformer: superjson,
        }),
      ],
    })
  );

  return (
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipPrimitive.Provider delayDuration={150}>
          <ModalProvider>
            {children}
            <Toaster position="bottom-right" />
            <Analytics />
          </ModalProvider>
        </TooltipPrimitive.Provider>
      </QueryClientProvider>
    </trpc.Provider>
  );
}
