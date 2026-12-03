import { useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { chipLabel } from "@/lib/format";
import { Label } from "@/components/ui/label";
import { useFirmwareReleases, useStartOta } from "@/hooks/use-admin-firmware";
import { ApiError } from "@/lib/api-client";
import type { FirmwareTarget } from "@/lib/api-types";
import { describeFirmwareError } from "@/lib/format";
import { NativeSelect } from "./native-select";

/**
 * target central -> la central; target charger + chargerId -> ese cargador;
 * target charger sin chargerId -> todos los cargadores registrados.
 */
export function StartOtaDialog({
  siteId,
  target,
  chargerId,
  currentVersion,
  label = "Actualizar",
  variant = "outline",
}: {
  siteId: string;
  target: FirmwareTarget;
  chargerId?: number;
  currentVersion?: string | null;
  label?: string;
  variant?: "outline" | "default";
}) {
  const [open, setOpen] = useState(false);
  const [releaseId, setReleaseId] = useState("");
  const releases = useFirmwareReleases();
  const startOta = useStartOta(siteId);

  const options = releases.data?.filter((r) => r.target === target) ?? [];
  const selected = releaseId || options[0]?.id || "";
  const deviceLabel = target === "central" ? "la central" : chargerId ? `el cargador #${chargerId}` : "todos los cargadores del conjunto";

  async function handleSubmit() {
    if (!selected) {
      toast.error(`No hay firmware de ${target === "central" ? "central" : "cargador"} subido.`);
      return;
    }
    try {
      const result = await startOta.mutateAsync({ releaseId: selected, ...(chargerId ? { chargerId } : {}) });
      toast.success(`Actualización #${result.otaId} enviada a ${deviceLabel}.`);
      setOpen(false);
      setReleaseId("");
    } catch (err) {
      toast.error(err instanceof ApiError ? describeFirmwareError(err.message) : "No se pudo iniciar la actualización.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant={variant}>
          <RefreshCw className="size-3.5" />
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Actualizar firmware</DialogTitle>
          <DialogDescription>
            Se enviará a {deviceLabel}
            {currentVersion ? ` (versión actual ${currentVersion})` : ""}. El dispositivo descarga la imagen por la LAN, verifica el sha256 y reinicia;
            si está cargando puede rechazarla.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label htmlFor="ota-release">Release</Label>
          <NativeSelect id="ota-release" value={selected} onChange={(e) => setReleaseId(e.target.value)} disabled={options.length === 0}>
            {options.length === 0 && <option value="">Sin releases para este destino</option>}
            {options.map((release) => (
              <option key={release.id} value={release.id}>
                {release.version} · {chipLabel(release.chip)}
                {release.notes ? ` — ${release.notes}` : ""}
              </option>
            ))}
          </NativeSelect>
          {!releases.isLoading && options.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No hay versiones subidas para {target === "central" ? "la central" : "los cargadores"}. Primero súbela en{" "}
              <b className="text-foreground">Releases de firmware → Subir firmware</b> (al final de esta página), con destino{" "}
              <b className="text-foreground">{target === "central" ? "central" : "charger"}</b>.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button onClick={handleSubmit} disabled={startOta.isPending || options.length === 0}>
            {startOta.isPending && <Loader2 className="size-4 animate-spin" />}
            Enviar actualización
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
