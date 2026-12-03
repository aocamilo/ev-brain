import { FileCode } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { chipLabel } from "@/lib/format";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useFirmwareReleases } from "@/hooks/use-admin-firmware";
import { formatBytes, formatDateTime } from "@/lib/format";

export function FirmwareReleasesTable() {
  const { data: releases, isLoading } = useFirmwareReleases();

  if (isLoading) return <Skeleton className="h-32 w-full rounded-lg" />;
  if (!releases || releases.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <FileCode className="size-4" />
        Todavía no se ha subido ningún firmware.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Destino</TableHead>
            <TableHead>Versión</TableHead>
            <TableHead>Chip</TableHead>
            <TableHead>Tamaño</TableHead>
            <TableHead>sha256</TableHead>
            <TableHead>Subido</TableHead>
            <TableHead>Notas</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {releases.map((release) => (
            <TableRow key={release.id} className="hover:bg-muted/40">
              <TableCell>
                <Badge variant={release.target === "central" ? "default" : "secondary"}>{release.target === "central" ? "central" : "cargador"}</Badge>
              </TableCell>
              <TableCell className="font-medium">{release.version}</TableCell>
              <TableCell>{chipLabel(release.chip)}</TableCell>
              <TableCell className="text-muted-foreground">{formatBytes(release.sizeBytes)}</TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground" title={release.sha256}>
                {release.sha256.slice(0, 12)}…
              </TableCell>
              <TableCell className="text-muted-foreground">{formatDateTime(release.createdAt)}</TableCell>
              <TableCell className="max-w-48 truncate text-muted-foreground" title={release.notes ?? undefined}>
                {release.notes ?? "—"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
