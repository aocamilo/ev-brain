import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Coins, Gauge, Loader2, Settings2, Shield, TrendingDown } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminSite, useUpdateSiteConfig } from "@/hooks/use-admin-site";
import { ApiError } from "@/lib/api-client";
import { formatCurrentMa, describeSiteConfigError } from "@/lib/format";
import type { SiteConfigPatch, SiteRecord } from "@/lib/api-types";

export function SiteConfigForm() {
  const { data: site, isLoading } = useAdminSite();

  if (isLoading || !site) return <Skeleton className="h-64 w-full" />;

  return <SiteConfigFormReady site={site} />;
}

function SiteConfigFormReady({ site }: { site: SiteRecord }) {
  const updateSiteConfig = useUpdateSiteConfig();
  const [form, setForm] = useState<SiteConfigPatch>({
    maxSiteCurrentMa: site.maxSiteCurrentMa,
    safetyFactor: site.safetyFactor,
    staticFallbackCurrentMa: site.staticFallbackCurrentMa,
    pricePerKwhCents: site.pricePerKwhCents,
  });
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    setForm({
      maxSiteCurrentMa: site.maxSiteCurrentMa,
      safetyFactor: site.safetyFactor,
      staticFallbackCurrentMa: site.staticFallbackCurrentMa,
      pricePerKwhCents: site.pricePerKwhCents,
    });
  }, [site]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setConfirmOpen(true);
  }

  async function confirmSave() {
    setConfirmOpen(false);
    try {
      await updateSiteConfig.mutateAsync(form);
      toast.success("Configuración aplicada y republicada a la central.");
    } catch (err) {
      toast.error(err instanceof ApiError ? describeSiteConfigError(err.message) : "No se pudo actualizar la configuración.");
    }
  }

  const changed = form.maxSiteCurrentMa !== site.maxSiteCurrentMa || form.staticFallbackCurrentMa !== site.staticFallbackCurrentMa;

  return (
    <Card className="animate-in fade-in slide-in-from-bottom-1 duration-300 delay-150">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Settings2 className="size-4.5 text-muted-foreground" />
          Configuración del conjunto
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="maxSiteCurrentMa" className="flex items-center gap-1.5">
              <Gauge className="size-3.5" />
              Corriente máxima del sitio (mA)
            </Label>
            <Input
              id="maxSiteCurrentMa"
              type="number"
              min={0}
              max={site.siteCapacityMa}
              value={form.maxSiteCurrentMa}
              onChange={(e) => setForm({ ...form, maxSiteCurrentMa: Number(e.target.value) })}
            />
            <p className="text-xs text-muted-foreground">Capacidad instalada: {formatCurrentMa(site.siteCapacityMa)}</p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="safetyFactor" className="flex items-center gap-1.5">
              <Shield className="size-3.5" />
              Factor de seguridad (0-1)
            </Label>
            <Input
              id="safetyFactor"
              type="number"
              min={0.01}
              max={1}
              step={0.01}
              value={form.safetyFactor}
              onChange={(e) => setForm({ ...form, safetyFactor: Number(e.target.value) })}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="staticFallbackCurrentMa" className="flex items-center gap-1.5">
              <TrendingDown className="size-3.5" />
              Corriente de respaldo estático (mA)
            </Label>
            <Input
              id="staticFallbackCurrentMa"
              type="number"
              min={0}
              value={form.staticFallbackCurrentMa}
              onChange={(e) => setForm({ ...form, staticFallbackCurrentMa: Number(e.target.value) })}
            />
          </div>
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="pricePerKwhCents" className="flex items-center gap-1.5">
              <Coins className="size-3.5" />
              Tarifa por kWh (centavos)
            </Label>
            <Input
              id="pricePerKwhCents"
              type="number"
              min={1}
              value={form.pricePerKwhCents}
              onChange={(e) => setForm({ ...form, pricePerKwhCents: Number(e.target.value) })}
            />
          </div>
          <Button type="submit" disabled={updateSiteConfig.isPending} className="sm:col-span-2">
            {updateSiteConfig.isPending && <Loader2 className="size-4 animate-spin" />}
            Guardar
          </Button>
        </form>

        <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Este cambio se aplica de inmediato en el hardware</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-1 text-left">
                  <p>La central física recibirá esta configuración apenas confirmes.</p>
                  {changed && (
                    <p>
                      Corriente máxima: {formatCurrentMa(site.maxSiteCurrentMa)} → <strong>{formatCurrentMa(form.maxSiteCurrentMa)}</strong>
                    </p>
                  )}
                  {changed && (
                    <p>
                      Respaldo estático: {formatCurrentMa(site.staticFallbackCurrentMa)} → <strong>{formatCurrentMa(form.staticFallbackCurrentMa)}</strong>
                    </p>
                  )}
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction onClick={confirmSave}>Confirmar y aplicar</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}
