import { Wallet } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { formatCents } from "@/lib/format";
import { TopUpDialog } from "./top-up-dialog";

export function BalanceCard({ balanceCents, pricePerKwhCents }: { balanceCents: number; pricePerKwhCents: number }) {
  return (
    <Card className="animate-in fade-in slide-in-from-bottom-1 duration-300 overflow-hidden">
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Wallet className="size-4" />
              Saldo disponible
            </p>
            <p className="mt-1 text-3xl font-semibold tracking-tight">{formatCents(balanceCents)}</p>
          </div>
          <div className="rounded-lg bg-accent px-3 py-2 text-right">
            <p className="text-[11px] text-accent-foreground/70">Tarifa</p>
            <p className="text-sm font-medium text-accent-foreground">{formatCents(pricePerKwhCents)}/kWh</p>
          </div>
        </div>
        <TopUpDialog />
      </CardContent>
    </Card>
  );
}
