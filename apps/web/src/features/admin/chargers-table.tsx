import { toast } from "sonner";
import { PlugZap, Power, User } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminChargers, useStopCharger, useUpdateCharger } from "@/hooks/use-admin-chargers";
import { ApiError } from "@/lib/api-client";
import { formatCurrentMa, formatEnergyWh } from "@/lib/format";

export function ChargersTable() {
  const { data: chargers, isLoading } = useAdminChargers();
  const updateCharger = useUpdateCharger();
  const stopCharger = useStopCharger();

  if (isLoading) return <Skeleton className="h-48 w-full rounded-lg" />;
  if (!chargers || chargers.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <PlugZap className="size-4" />
        Todavía no hay cargadores registrados en este conjunto.
      </p>
    );
  }

  async function toggleStatus(chargerId: number, current: string) {
    const nextStatus = current === "enabled" ? "disabled" : "enabled";
    try {
      await updateCharger.mutateAsync({ chargerId, patch: { status: nextStatus } });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "No se pudo actualizar el cargador.");
    }
  }

  async function stop(chargerId: number) {
    try {
      await stopCharger.mutateAsync(chargerId);
      toast.success(`Orden de corte enviada al cargador #${chargerId}.`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "No se pudo detener el cargador.");
    }
  }

  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Cargador</TableHead>
            <TableHead>Residente</TableHead>
            <TableHead>Corriente máx.</TableHead>
            <TableHead>Consumo total</TableHead>
            <TableHead>Estado</TableHead>
            <TableHead className="text-right">Acciones</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {chargers.map((charger) => (
            <TableRow key={charger.id} className="hover:bg-muted/40">
              <TableCell className="font-medium">#{charger.chargerId}</TableCell>
              <TableCell className="text-muted-foreground">
                {charger.userId ? (
                  <span className="flex items-center gap-1.5">
                    <User className="size-3.5" />
                    {charger.userId}
                  </span>
                ) : (
                  "sin asignar"
                )}
              </TableCell>
              <TableCell>{formatCurrentMa(charger.maxCurrentMa)}</TableCell>
              <TableCell className="text-muted-foreground">{formatEnergyWh(charger.totalEnergyWh)}</TableCell>
              <TableCell>
                <Badge variant={charger.status === "enabled" ? "default" : "secondary"} className="gap-1.5">
                  <span className={`size-1.5 rounded-full ${charger.status === "enabled" ? "bg-primary-foreground" : "bg-muted-foreground"}`} />
                  {charger.status === "enabled" ? "habilitado" : "deshabilitado"}
                </Badge>
              </TableCell>
              <TableCell className="flex justify-end gap-2">
                <Button size="sm" variant="outline" onClick={() => toggleStatus(charger.chargerId, charger.status)}>
                  {charger.status === "enabled" ? "Deshabilitar" : "Habilitar"}
                </Button>
                <Button size="sm" variant="destructive" onClick={() => stop(charger.chargerId)}>
                  <Power className="size-3.5" />
                  Cortar
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
