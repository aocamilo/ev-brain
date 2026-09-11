import { useState } from "react";
import { Pause, Play, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminMqttLog } from "@/hooks/use-admin-mqtt-log";

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function MqttActivityFeed() {
  const [live, setLive] = useState(true);
  const { data: entries, isLoading } = useAdminMqttLog(live);

  return (
    <Card className="animate-in fade-in slide-in-from-bottom-1 duration-300 delay-150">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2 text-base">
          <Radio className="size-4.5 text-muted-foreground" />
          Actividad MQTT en vivo
        </CardTitle>
        <Button size="sm" variant="outline" onClick={() => setLive((v) => !v)}>
          {live ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
          {live ? "Pausar" : "Reanudar"}
        </Button>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-40 w-full rounded-lg" />
        ) : !entries || entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no ha llegado ningún mensaje MQTT para este sitio.</p>
        ) : (
          <div className="flex max-h-80 flex-col gap-1.5 overflow-y-auto rounded-lg border bg-muted/20 p-2 font-mono text-xs">
            {entries.map((entry, i) => (
              <div key={`${entry.receivedAt}-${i}`} className="flex flex-col gap-0.5 rounded border bg-card px-2 py-1.5">
                <div className="flex items-center justify-between gap-2 text-muted-foreground">
                  <span className="truncate">{entry.topic}</span>
                  <span className="shrink-0">{formatTime(entry.receivedAt)}</span>
                </div>
                <span className="break-all text-foreground">{entry.payload}</span>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
