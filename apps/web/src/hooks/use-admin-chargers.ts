import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { ChargerPatch, ChargerRecord } from "@/lib/api-types";

export function useAdminChargers() {
  return useQuery({
    queryKey: ["admin-chargers"],
    queryFn: () => api.get<ChargerRecord[]>("/admin/chargers"),
    refetchInterval: 5_000,
  });
}

export function useUpdateCharger() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ chargerId, patch }: { chargerId: number; patch: ChargerPatch }) =>
      api.patch<ChargerRecord>(`/admin/chargers/${chargerId}`, patch),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-chargers"] }),
  });
}

export function useStopCharger() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (chargerId: number) => api.post(`/admin/chargers/${chargerId}/stop`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-chargers"] }),
  });
}
