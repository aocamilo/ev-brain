import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCents } from "@/lib/format";
import { TopUpDialog } from "./top-up-dialog";

export function BalanceCard({ balanceCents, pricePerKwhCents }: { balanceCents: number; pricePerKwhCents: number }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm text-muted-foreground font-normal">Saldo disponible</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-3xl font-semibold">{formatCents(balanceCents)}</p>
        <p className="text-sm text-muted-foreground -mt-2">Tarifa: {formatCents(pricePerKwhCents)}/kWh</p>
        <TopUpDialog />
      </CardContent>
    </Card>
  );
}
