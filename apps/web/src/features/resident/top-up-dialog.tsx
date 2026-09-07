import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useInitiateTopUp } from "@/hooks/use-wallet-topup";
import { ApiError } from "@/lib/api-client";

declare global {
  interface Window {
    WidgetCheckout: new (config: {
      currency: string;
      amountInCents: number;
      reference: string;
      publicKey: string;
      signature: { integrity: string };
      redirectUrl: string;
    }) => { open: (callback: (result: { transaction: { status: string } }) => void) => void };
  }
}

const MIN_AMOUNT_COP = 5_000;
const MAX_AMOUNT_COP = 5_000_000;

export function TopUpDialog() {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(MIN_AMOUNT_COP));
  const initiateTopUp = useInitiateTopUp();
  const queryClient = useQueryClient();

  async function handleConfirm() {
    const amountCents = Math.round(Number(amount) * 100);
    if (!Number.isFinite(amountCents) || amountCents < MIN_AMOUNT_COP * 100 || amountCents > MAX_AMOUNT_COP * 100) {
      toast.error(`El monto debe estar entre $${MIN_AMOUNT_COP.toLocaleString("es-CO")} y $${MAX_AMOUNT_COP.toLocaleString("es-CO")}.`);
      return;
    }

    try {
      const checkout = await initiateTopUp.mutateAsync(amountCents);
      setOpen(false);

      const widget = new window.WidgetCheckout({
        currency: checkout.currency,
        amountInCents: checkout.amountCents,
        reference: checkout.reference,
        publicKey: checkout.publicKey,
        signature: { integrity: checkout.signature },
        redirectUrl: checkout.redirectUrl,
      });
      widget.open((result) => {
        if (result.transaction.status === "APPROVED") {
          queryClient.invalidateQueries({ queryKey: ["resident-summary"] });
          toast.success("Pago recibido. Tu saldo se actualizará en unos segundos.");
        } else {
          toast.error("El pago no se completó.");
        }
      });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "No se pudo iniciar la recarga.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Wallet className="size-4" />
          Recargar saldo
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Recargar saldo</DialogTitle>
          <DialogDescription>Se abrirá el checkout seguro de Wompi para completar el pago.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label htmlFor="amount">Monto (COP)</Label>
          <Input id="amount" type="number" min={MIN_AMOUNT_COP} max={MAX_AMOUNT_COP} step={1000} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <DialogFooter>
          <Button onClick={handleConfirm} disabled={initiateTopUp.isPending}>
            {initiateTopUp.isPending && <Loader2 className="size-4 animate-spin" />}
            Continuar al pago
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
