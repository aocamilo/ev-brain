import { History } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useResidentSessions } from "@/hooks/use-resident-sessions";
import { formatCents, formatDateTime, formatEnergyWh } from "@/lib/format";
import { Skeleton } from "@/components/ui/skeleton";

const chartConfig = {
  energyWh: { label: "Energía (Wh)", color: "var(--chart-1)" },
} satisfies ChartConfig;

export function SessionHistoryTable() {
  const { data, isLoading } = useResidentSessions();

  if (isLoading) return <Skeleton className="h-40 w-full" />;

  if (!data || data.items.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <History className="size-4" />
        Todavía no tienes cargas completadas.
      </p>
    );
  }

  const chartData = [...data.items]
    .slice(0, 10)
    .reverse()
    .map((s) => ({ label: formatDateTime(s.startedAt).split(",")[0], energyWh: s.totalEnergyWh }));

  return (
    <div className="flex flex-col gap-5">
      <ChartContainer config={chartConfig} className="h-40 w-full">
        <BarChart data={chartData}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} fontSize={11} />
          <ChartTooltip content={<ChartTooltipContent />} />
          <Bar dataKey="energyWh" fill="var(--color-energyWh)" radius={4} />
        </BarChart>
      </ChartContainer>

      <div className="overflow-x-auto rounded-lg border">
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
      </div>
    </div>
  );
}
