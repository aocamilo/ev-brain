import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { WifiOff } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useResidentSummary } from "@/hooks/use-resident-summary";
import { notifyTopUpResult, useVerifyTopUp } from "@/hooks/use-wallet-topup";
import { BalanceCard } from "./balance-card";
import { ChargeCard } from "./charge-card";
import { SessionHistoryTable } from "./session-history-table";

/**
 * Wompi redirige a WOMPI_REDIRECT_URL?id=<transacción> al terminar el pago
 * (métodos con redirección como PSE, o si el usuario cerró el widget antes
 * del callback). Concilia esa transacción una sola vez y limpia la URL.
 */
function useTopUpReturn() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { mutateAsync: verify } = useVerifyTopUp();
  const handled = useRef(false);
  const transactionId = searchParams.get("id");

  useEffect(() => {
    if (!transactionId || handled.current) return;
    handled.current = true;
    setSearchParams({}, { replace: true });
    verify(transactionId)
      .then(notifyTopUpResult)
      .catch(() => toast.error("No pudimos confirmar el pago. Si fue aprobado, tu saldo se actualizará en unos minutos."));
  }, [transactionId, verify, setSearchParams]);
}

export function ResidentDashboard() {
  useTopUpReturn();
  const { data: summary, isLoading, isError } = useResidentSummary();

  if (isLoading) {
    return (
      <div className="grid gap-4 max-w-2xl mx-auto">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-56 w-full rounded-xl" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    );
  }

  if (isError || !summary) {
    return (
      <Alert variant="destructive" className="max-w-2xl mx-auto">
        <AlertTitle>No se pudo cargar tu resumen</AlertTitle>
        <AlertDescription>Intenta recargar la página en unos segundos.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="grid gap-4 max-w-2xl mx-auto">
      {summary.site.centralStatus !== "online" && (
        <Alert className="animate-in fade-in duration-300">
          <WifiOff />
          <AlertTitle>Central sin conexión</AlertTitle>
          <AlertDescription>El sistema del conjunto está desconectado; las cargas podrían no autorizarse hasta que vuelva en línea.</AlertDescription>
        </Alert>
      )}
      <BalanceCard balanceCents={summary.user.balanceCents} pricePerKwhCents={summary.site.pricePerKwhCents} />
      <ChargeCard summary={summary} />
      <Card className="animate-in fade-in slide-in-from-bottom-1 duration-300 delay-150">
        <CardHeader>
          <CardTitle className="text-base">Historial de cargas</CardTitle>
        </CardHeader>
        <CardContent>
          <SessionHistoryTable />
        </CardContent>
      </Card>
    </div>
  );
}
