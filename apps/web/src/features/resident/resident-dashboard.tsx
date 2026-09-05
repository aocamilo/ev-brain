import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useResidentSummary } from "@/hooks/use-resident-summary";
import { BalanceCard } from "./balance-card";
import { ChargeCard } from "./charge-card";
import { SessionHistoryTable } from "./session-history-table";

export function ResidentDashboard() {
  const { data: summary, isLoading, isError } = useResidentSummary();

  if (isLoading) {
    return (
      <div className="grid gap-4 max-w-2xl mx-auto">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-48 w-full" />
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
        <Alert>
          <AlertTitle>Central sin conexión</AlertTitle>
          <AlertDescription>El sistema del conjunto está desconectado; las cargas podrían no autorizarse hasta que vuelva en línea.</AlertDescription>
        </Alert>
      )}
      <BalanceCard balanceCents={summary.user.balanceCents} pricePerKwhCents={summary.site.pricePerKwhCents} />
      <ChargeCard summary={summary} />
      <Card>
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
