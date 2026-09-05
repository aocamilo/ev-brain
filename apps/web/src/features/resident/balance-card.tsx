import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCents } from "@/lib/format";

export function BalanceCard({ balanceCents, pricePerKwhCents }: { balanceCents: number; pricePerKwhCents: number }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm text-muted-foreground font-normal">Saldo disponible</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-3xl font-semibold">{formatCents(balanceCents)}</p>
        <p className="text-sm text-muted-foreground mt-1">Tarifa: {formatCents(pricePerKwhCents)}/kWh</p>
      </CardContent>
    </Card>
  );
}
