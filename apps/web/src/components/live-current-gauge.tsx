import { RadialBar, RadialBarChart, PolarAngleAxis } from "recharts";
import { formatCurrentMa } from "@/lib/format";

export function LiveCurrentGauge({ currentMa, maxCurrentMa }: { currentMa: number; maxCurrentMa: number }) {
  const pct = maxCurrentMa > 0 ? Math.min(100, Math.round((currentMa / maxCurrentMa) * 100)) : 0;
  const data = [{ value: pct, fill: "var(--primary)" }];

  return (
    <div className="relative flex size-32 shrink-0 items-center justify-center">
      <RadialBarChart
        width={128}
        height={128}
        cx={64}
        cy={64}
        innerRadius={48}
        outerRadius={62}
        barSize={10}
        data={data}
        startAngle={90}
        endAngle={-270}
      >
        <PolarAngleAxis type="number" domain={[0, 100]} angleAxisId={0} tick={false} />
        <RadialBar background={{ fill: "var(--muted)" }} dataKey="value" cornerRadius={6} />
      </RadialBarChart>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-lg font-semibold leading-tight">{formatCurrentMa(currentMa)}</span>
        <span className="text-[11px] text-muted-foreground">de {formatCurrentMa(maxCurrentMa)}</span>
      </div>
    </div>
  );
}
