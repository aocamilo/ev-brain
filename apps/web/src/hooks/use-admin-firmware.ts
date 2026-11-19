import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { FirmwareRelease, OtaDeployment, SiteDevices, StartOtaInput } from "@/lib/api-types";

export function useFirmwareReleases() {
  return useQuery({
    queryKey: ["admin-firmware-releases"],
    queryFn: () => api.get<FirmwareRelease[]>("/admin/firmware/releases"),
  });
}

export function useUploadFirmwareRelease() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { file: File; target: string; version: string; notes?: string }) => {
      const form = new FormData();
      form.append("target", input.target);
      form.append("version", input.version);
      if (input.notes) form.append("notes", input.notes);
      form.append("file", input.file);
      return api.postForm<FirmwareRelease>("/admin/firmware/releases", form);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-firmware-releases"] }),
  });
}

/** Mismo ritmo que el feed MQTT: el inventario y la telemetría detallada llegan cada pocos segundos. */
export function useSiteDevices(siteId: string | undefined) {
  return useQuery({
    queryKey: ["admin-site-devices", siteId],
    queryFn: () => api.get<SiteDevices>(`/admin/sites/${siteId}/devices`),
    enabled: !!siteId,
    refetchInterval: 2_000,
  });
}

export function useOtaDeployments(siteId: string | undefined) {
  return useQuery({
    queryKey: ["admin-ota-deployments", siteId],
    queryFn: () => api.get<OtaDeployment[]>(`/admin/sites/${siteId}/ota`),
    enabled: !!siteId,
    refetchInterval: 2_000,
  });
}

export function useStartOta(siteId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: StartOtaInput) => api.post<{ otaId: number }>(`/admin/sites/${siteId}/ota`, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-ota-deployments", siteId] }),
  });
}
