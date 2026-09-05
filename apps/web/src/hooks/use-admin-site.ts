import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { SiteConfigPatch, SiteRecord } from "@/lib/api-types";

export function useAdminSite() {
  return useQuery({
    queryKey: ["admin-site"],
    queryFn: () => api.get<SiteRecord>("/admin/site"),
    // El estado de la central cambia por acción humana o LWT, no por
    // telemetría -- 30s alcanza.
    refetchInterval: 30_000,
  });
}

export function useUpdateSiteConfig() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: SiteConfigPatch) => api.patch("/admin/site", patch),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-site"] }),
  });
}
