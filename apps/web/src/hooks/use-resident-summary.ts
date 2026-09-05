import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { ResidentSummary } from "@/lib/api-types";

export function useResidentSummary() {
  return useQuery({
    queryKey: ["resident-summary"],
    queryFn: () => api.get<ResidentSummary>("/me/summary"),
    // 5s con sesión activa -- empata con la ventana de telemetría de la
    // central (docs/20-protocolo-mqtt.md), pedir más rápido no trae dato
    // nuevo. 15s sin sesión, no hay nada cambiando en vivo.
    refetchInterval: (query) => (query.state.data?.activeSession ? 5_000 : 15_000),
  });
}
