import { isAxiosError } from 'axios';
import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (n, e) => n < 1 && (!isAxiosError(e) || !e.response || e.response.status >= 500),
      refetchOnWindowFocus: false,
    },
  },
});
