import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useResidentSessions } from "@/hooks/use-resident-sessions";
import { formatCents, formatDateTime, formatEnergyWh } from "@/lib/format";
import { Skeleton } from "@/components/ui/skeleton";

export function SessionHistoryTable() {
  const { data, isLoading } = useResidentSessions();

  if (isLoading) return <Skeleton className="h-40 w-full" />;

  if (!data || data.items.length === 0) {
    return <p className="text-muted-foreground text-sm">Todavía no tienes cargas completadas.</p>;
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Inicio</TableHead>
          <TableHead>Fin</TableHead>
          <TableHead>Energía</TableHead>
          <TableHead>Costo</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.items.map((session) => (
          <TableRow key={session.id}>
            <TableCell>{formatDateTime(session.startedAt)}</TableCell>
            <TableCell>{formatDateTime(session.endedAt)}</TableCell>
            <TableCell>{formatEnergyWh(session.totalEnergyWh)}</TableCell>
            <TableCell>{formatCents(session.costCents)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
