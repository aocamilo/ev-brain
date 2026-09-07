import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { CheckoutParams } from "@/lib/api-types";

export function useInitiateTopUp() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (amountCents: number) => api.post<CheckoutParams>("/me/wallet/topup", { amountCents }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["resident-summary"] }),
  });
}
