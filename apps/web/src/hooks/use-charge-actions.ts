import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

type AuthorizeDecision = { authorized: true; maxCurrentMa: number; quotaWh: number } | { authorized: false; reason: string };

export function useStartCharge() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<AuthorizeDecision>("/me/charger/start"),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["resident-summary"] }),
  });
}

export function useStopCharge() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post("/me/charger/stop"),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["resident-summary"] });
      queryClient.invalidateQueries({ queryKey: ["resident-sessions"] });
    },
  });
}
