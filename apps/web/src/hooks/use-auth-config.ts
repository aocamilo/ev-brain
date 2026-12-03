import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

export function useAuthConfig() {
  return useQuery({
    queryKey: ["auth-config"],
    queryFn: () => api.get<{ googleEnabled: boolean; emailOtpEnabled?: boolean }>("/auth-config"),
    staleTime: Infinity, // no cambia en caliente, solo con un redeploy
  });
}
