import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { ResidentSessionsPage } from "@/lib/api-types";

export function useResidentSessions(limit = 20, offset = 0) {
  return useQuery({
    queryKey: ["resident-sessions", limit, offset],
    queryFn: () => api.get<ResidentSessionsPage>(`/me/sessions?limit=${limit}&offset=${offset}`),
    // Sin polling -- el historial no cambia solo, se invalida cuando
    // termina una sesión (ver use-stop-charge.ts).
  });
}
