import { useState } from "react";
import { Loader2, Plug } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAdminResidents, useCreateCharger } from "@/hooks/use-admin-chargers";
import { ApiError } from "@/lib/api-client";

const NO_RESIDENT = "__none__";

export function CreateChargerDialog() {
  const [open, setOpen] = useState(false);
  const [chargerId, setChargerId] = useState("");
  const [maxCurrentMa, setMaxCurrentMa] = useState("16000");
  const [userId, setUserId] = useState(NO_RESIDENT);
  const createCharger = useCreateCharger();
  const residents = useAdminResidents();

  async function handleSubmit() {
    const parsedChargerId = Number(chargerId);
    const parsedMaxCurrentMa = Number(maxCurrentMa);
    if (!Number.isInteger(parsedChargerId) || parsedChargerId <= 0) {
      toast.error("El ID del cargador debe ser un entero positivo.");
      return;
    }
    if (!Number.isInteger(parsedMaxCurrentMa) || parsedMaxCurrentMa <= 0) {
      toast.error("La corriente máxima debe ser un entero positivo (mA).");
      return;
    }

    try {
      await createCharger.mutateAsync({
        chargerId: parsedChargerId,
        maxCurrentMa: parsedMaxCurrentMa,
        userId: userId === NO_RESIDENT ? undefined : userId,
      });
      toast.success(`Cargador #${parsedChargerId} registrado.`);
      setOpen(false);
      setChargerId("");
      setMaxCurrentMa("16000");
      setUserId(NO_RESIDENT);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "No se pudo registrar el cargador.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plug className="size-4" />
          Registrar cargador
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Registrar cargador</DialogTitle>
          <DialogDescription>El ID debe coincidir con el que usa el firmware por ESP-NOW.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="chargerId">ID del cargador</Label>
            <Input id="chargerId" type="number" min={1} step={1} value={chargerId} onChange={(e) => setChargerId(e.target.value)} placeholder="ej. 4" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="maxCurrentMa">Corriente máxima (mA)</Label>
            <Input id="maxCurrentMa" type="number" min={1} step={1000} value={maxCurrentMa} onChange={(e) => setMaxCurrentMa(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="userId">Residente (opcional)</Label>
            <select
              id="userId"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <option value={NO_RESIDENT}>Sin asignar</option>
              {residents.data?.map((resident) => (
                <option key={resident.id} value={resident.id}>
                  {resident.name} ({resident.email}){resident.role === "site_admin" ? " · admin" : ""}
                </option>
              ))}
            </select>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={handleSubmit} disabled={createCharger.isPending}>
            {createCharger.isPending && <Loader2 className="size-4 animate-spin" />}
            Registrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
