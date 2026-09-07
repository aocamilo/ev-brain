import { useMutation } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { CheckoutParams } from "@/lib/api-types";

export function useInitiateTopUp() {
  return useMutation({
    mutationFn: (amountCents: number) => api.post<CheckoutParams>("/me/wallet/topup", { amountCents }),
  });
}
