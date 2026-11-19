import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api-client";
import type { CheckoutParams, TopUpStatus } from "@/lib/api-types";

export function useInitiateTopUp() {
  return useMutation({
    mutationFn: (amountCents: number) => api.post<CheckoutParams>("/me/wallet/topup", { amountCents }),
  });
}

const VERIFY_ATTEMPTS = 10;
const VERIFY_INTERVAL_MS = 3_000;

/**
 * Le pide a la API que concilie la transacción contra Wompi y acredite el
 * saldo. Reintenta mientras Wompi la reporte "pending" (PSE, Nequi) -- si
 * se agotan los intentos devuelve "pending" y el webhook termina el trabajo.
 */
export function useVerifyTopUp() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (transactionId: string): Promise<TopUpStatus> => {
      for (let attempt = 1; ; attempt++) {
        const { status } = await api.post<{ status: TopUpStatus }>("/me/wallet/topup/verify", { transactionId });
        if (status !== "pending" || attempt === VERIFY_ATTEMPTS) return status;
        await new Promise((resolve) => setTimeout(resolve, VERIFY_INTERVAL_MS));
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["resident-summary"] }),
  });
}

export function notifyTopUpResult(status: TopUpStatus) {
  if (status === "confirmed") toast.success("Recarga exitosa. Tu saldo ya fue actualizado.");
  else if (status === "pending") toast.info("Tu pago está en proceso. El saldo se actualizará cuando Wompi lo confirme.");
  else toast.error("El pago no se completó. No se hizo ningún cargo a tu saldo.");
}
