import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Los datos son de carga en vivo -- refetchInterval de cada hook
      // maneja el "tiempo real", no queremos un stale cache pisándolo.
      staleTime: 0,
      retry: 1,
    },
  },
});
