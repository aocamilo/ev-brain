import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { ChargerPatch, ChargerRecord, CreateChargerInput, ResidentOption } from "@/lib/api-types";

export function useAdminChargers() {
  return useQuery({
    queryKey: ["admin-chargers"],
    queryFn: () => api.get<ChargerRecord[]>("/admin/chargers"),
    refetchInterval: 5_000,
  });
}

export function useAdminResidents() {
  return useQuery({
    queryKey: ["admin-residents"],
    queryFn: () => api.get<ResidentOption[]>("/admin/residents"),
  });
}

export function useCreateCharger() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateChargerInput) => api.post<ChargerRecord>("/admin/chargers", input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-chargers"] }),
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
