import { CloudSun, Wind, Droplets } from "lucide-react";
import { getWeather, resolveLocation } from "@/lib/weather";

const DEFAUT_INCONNU = { place: "", lat: 0, lon: 0, tz: "" };
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { WeatherLocationForm } from "@/components/weather-location-form";
import { cn } from "@/lib/utils";

const WORK_COLOR: Record<string, string> = {
  Idéal: "bg-success",
  Correct: "bg-warning",
  Difficile: "bg-destructive",
};

const TONE_STYLE: Record<string, string> = {
  ok: "border-success/30 bg-success/10 text-success",
  warn: "border-warning/30 bg-warning/10 text-warning",
  info: "border-info/30 bg-info/10 text-info",
};

export async function WeatherPanel() {
  let weather;
  try {
    weather = await getWeather();
  } catch {
    weather = null;
  }
  if (!weather) {
    // Autre organisation sans lieu choisi : pas de météo de Lévis (lieu de Exemple) → inviter à choisir le lieu.
    const sansLieu = !(await resolveLocation().catch(() => DEFAUT_INCONNU));
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <CloudSun className="h-4 w-4" /> Météo chantier
          </CardTitle>
        </CardHeader>
        <CardContent>
          {sansLieu ? (
            <div className="flex flex-col items-center gap-2 py-3 text-center text-sm text-muted-foreground">
              <p>Choisissez la ville de vos chantiers pour afficher la météo.</p>
              <WeatherLocationForm place="Choisir le lieu" />
            </div>
          ) : (
            <p className="py-3 text-center text-sm text-muted-foreground">Météo indisponible pour le moment.</p>
          )}
        </CardContent>
      </Card>
    );
  }

  const c = weather.current;

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <CloudSun className="h-4 w-4" /> Météo chantier
          </CardTitle>
          <WeatherLocationForm place={weather.place} />
        </div>
        <p className="text-xs text-muted-foreground">
          Agrégé de {weather.sources.join(" + ")} · maj {new Intl.DateTimeFormat("fr-CA", { hour: "2-digit", minute: "2-digit" }).format(new Date(weather.updatedAt))}
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Conditions actuelles */}
        <div className="flex items-center gap-4 rounded-lg border bg-muted/30 p-3">
          <div className="text-4xl leading-none">{c.icon}</div>
          <div className="flex-1">
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold">{c.temp}°</span>
              <span className="text-sm text-muted-foreground">ressenti {c.feels}°</span>
            </div>
            <p className="text-sm">{c.condition}</p>
          </div>
          <div className="space-y-1 text-right text-xs text-muted-foreground">
            <p className="flex items-center justify-end gap-1"><Wind className="h-3 w-3" /> {c.windKmh} km/h</p>
            <p className="flex items-center justify-end gap-1"><Droplets className="h-3 w-3" /> {c.precipMm} mm</p>
          </div>
        </div>

        {/* Prévision 7 jours */}
        <div className="grid grid-cols-7 gap-1">
          {weather.days.map((d) => (
            <div
              key={d.date}
              title={`${d.condition} · ${d.workLabel} pour les travaux · pluie ${d.precipMm} mm (${d.precipProb}%) · vent ${d.windKmh} km/h`}
              className="flex flex-col items-center gap-1 rounded-md border p-1.5 text-center"
            >
              <span className="text-xs font-medium capitalize text-muted-foreground">{d.label.replace(".", "")}</span>
              <span className="text-lg leading-none">{d.icon}</span>
              <span className="text-xs font-semibold">{d.tMax}°</span>
              <span className="text-xs text-muted-foreground">{d.tMin}°</span>
              <span className={cn("text-xs", d.rainExpected ? "font-semibold text-info" : "text-muted-foreground")}>
                {d.precipMm > 0 ? `${d.precipMm}mm` : "—"}
              </span>
              <span className={cn("h-1.5 w-1.5 rounded-full", WORK_COLOR[d.workLabel])} title={`Travaux : ${d.workLabel}`} />
            </div>
          ))}
        </div>

        {/* Insights chantier */}
        <ul className="space-y-1.5">
          {weather.insights.map((ins, i) => (
            <li key={i} className={cn("rounded-md border px-2.5 py-1.5 text-xs", TONE_STYLE[ins.tone])}>
              {ins.text}
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-success" /> Idéal</span>
          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-warning" /> Correct</span>
          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-destructive" /> Difficile</span>
          <span className="ml-auto">pour les travaux extérieurs</span>
        </div>
      </CardContent>
    </Card>
  );
}
