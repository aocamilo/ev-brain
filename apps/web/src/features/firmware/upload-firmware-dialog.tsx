import { useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useUploadFirmwareRelease } from "@/hooks/use-admin-firmware";
import { ApiError } from "@/lib/api-client";
import { chipLabel, describeFirmwareError } from "@/lib/format";
import { NativeSelect } from "./native-select";

const MAX_BYTES = 4 * 1024 * 1024;

export function UploadFirmwareDialog() {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState("charger");
  const [version, setVersion] = useState("");
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const upload = useUploadFirmwareRelease();

  function reset() {
    setTarget("charger");
    setVersion("");
    setNotes("");
    setFile(null);
  }

  async function handleSubmit() {
    if (!file) {
      toast.error("Selecciona el archivo .bin del firmware.");
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error(describeFirmwareError("image_too_large"));
      return;
    }
    if (!version.trim()) {
      toast.error("Indica la versión (ej. 2.0.1).");
      return;
    }

    try {
      const release = await upload.mutateAsync({ file, target, version: version.trim(), notes: notes.trim() || undefined });
      toast.success(`Firmware ${release.target} ${release.version} subido · chip ${chipLabel(release.chip)}.`);
      setOpen(false);
      reset();
    } catch (err) {
      toast.error(err instanceof ApiError ? describeFirmwareError(err.message) : "No se pudo subir el firmware.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Upload className="size-4" />
          Subir firmware
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Subir release de firmware</DialogTitle>
          <DialogDescription>Imagen de aplicación ESP32 (.bin, máx. 4 MB). El servidor calcula el sha256 que la central verifica antes de aplicarla.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="fw-target">Destino</Label>
            <NativeSelect id="fw-target" value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="charger">Cargador</option>
              <option value="central">Central</option>
            </NativeSelect>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="fw-version">Versión</Label>
            <Input id="fw-version" value={version} onChange={(e) => setVersion(e.target.value)} placeholder="ej. 2.0.1" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="fw-file">Archivo</Label>
            <Input id="fw-file" type="file" accept=".bin,application/octet-stream" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="fw-notes">Notas (opcional)</Label>
            <Input id="fw-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Qué cambia en esta versión" />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={handleSubmit} disabled={upload.isPending}>
            {upload.isPending && <Loader2 className="size-4 animate-spin" />}
            Subir
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
