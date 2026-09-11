import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { MqttLogEntry } from "@/lib/api-types";

export function useAdminMqttLog(enabled: boolean) {
  return useQuery({
    queryKey: ["admin-mqtt-log"],
    queryFn: () => api.get<MqttLogEntry[]>("/admin/mqtt-log"),
    refetchInterval: enabled ? 2_000 : false,
    enabled,
  });
}
