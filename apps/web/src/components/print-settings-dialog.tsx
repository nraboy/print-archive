import {
  formatDuration,
  formatGrams,
  nozzleLabel,
  type GcodePlate,
  type Plate,
  type Profile,
  type ProfileVersion,
} from "@print-archive/shared";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { dateFormat, formatBytes } from "@/lib/projects";

function PlateStats({
  plate,
  hasGcode,
}: {
  plate: GcodePlate | undefined;
  hasGcode: boolean;
}) {
  if (!hasGcode) return null;
  if (!plate) {
    return <p className="text-muted-foreground text-sm">Not sliced</p>;
  }
  return (
    <p className="text-sm">
      {formatDuration(plate.printSeconds)} · {formatGrams(plate.grams)} ·{" "}
      {plate.meters.toFixed(2)} m
      {plate.filaments.length > 1 &&
        ` (${plate.filaments
          .map((f) => `${f.type ?? "filament"} ${formatGrams(f.grams)}`)
          .join(", ")})`}
    </p>
  );
}

function Filament({
  color,
  children,
}: {
  color: string | null;
  children: React.ReactNode;
}) {
  return (
    <span className="flex items-center gap-2">
      {color && (
        <span
          aria-hidden
          className="size-3 rounded-full border"
          style={{ backgroundColor: color }}
        />
      )}
      <span>{children}</span>
    </span>
  );
}

function PlateObjects({ plate }: { plate: Plate }) {
  return (
    <ul className="text-muted-foreground mt-1 grid gap-0.5">
      {plate.objects.map((object, i) => (
        <li key={i}>
          {object.name}
          {object.overrides.length > 0 &&
            ` (${object.overrides
              .map((o) => `${o.key.replace(/_/g, " ")} ${o.value}`)
              .join(", ")})`}
        </li>
      ))}
      {plate.objects.length === 0 && <li>Empty</li>}
    </ul>
  );
}

export function PrintSettingsDialog({
  profile,
  version,
  plateIndex,
  trigger,
  tooltip,
}: {
  profile: Profile;
  version: ProfileVersion;
  /** Shows only what it takes to print this plate. */
  plateIndex?: number;
  trigger: React.ReactElement;
  /** For a trigger that's only an icon. */
  tooltip?: string;
}) {
  const { info } = version;
  const plate = info.plates.find((p) => p.index === plateIndex);
  const sliced = version.gcode?.plates.find((p) => p.index === plateIndex);
  // Only a sliced plate says which filaments it uses.
  const plateFilaments = sliced?.filaments.length ? sliced.filaments : null;
  return (
    <Dialog>
      {tooltip ? (
        <Tooltip>
          <TooltipTrigger
            asChild
            // Closing the modal hands focus back, which shouldn't raise the
            // tooltip after a click. Keyboard focus still does.
            onFocus={(event) => {
              if (!event.target.matches(":focus-visible")) {
                event.preventDefault();
              }
            }}
          >
            <DialogTrigger asChild>{trigger}</DialogTrigger>
          </TooltipTrigger>
          <TooltipContent>{tooltip}</TooltipContent>
        </Tooltip>
      ) : (
        <DialogTrigger asChild>{trigger}</DialogTrigger>
      )}
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-2xl">
        <DialogHeader className="pr-6">
          <DialogTitle>
            {profile.name} · v{version.version}
            {plate &&
              ` · Plate ${plate.index}${plate.name ? `: ${plate.name}` : ""}`}
          </DialogTitle>
          <DialogDescription>
            Uploaded {dateFormat.format(new Date(version.createdAt))} ·{" "}
            {formatBytes(version.sizeBytes)}
            {info.application && ` · saved by ${info.application}`}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {version.gcode?.forced && (!plate || sliced) && (
            <p className="text-muted-foreground text-sm">
              Print time and filament come from a sliced file that didn't fully
              match this 3MF.
            </p>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            {plate ? (
              <>
                <dt className="text-muted-foreground">Print time</dt>
                <dd>
                  {sliced
                    ? formatDuration(sliced.printSeconds)
                    : version.gcode
                      ? "Not sliced"
                      : "Unknown without a gcode.3mf"}
                </dd>
                {sliced && (
                  <>
                    <dt className="text-muted-foreground">Filament used</dt>
                    <dd>
                      {formatGrams(sliced.grams)} · {sliced.meters.toFixed(2)} m
                    </dd>
                  </>
                )}
              </>
            ) : (
              version.gcode && (
                <>
                  <dt className="text-muted-foreground">Print time</dt>
                  <dd>{formatDuration(version.gcode.printSeconds)}</dd>
                  <dt className="text-muted-foreground">Filament used</dt>
                  <dd>
                    {formatGrams(version.gcode.grams)} ·{" "}
                    {version.gcode.meters.toFixed(2)} m
                    {version.gcode.plates.length < info.plates.length &&
                      ` (${version.gcode.plates.length} of ${info.plates.length} plates sliced)`}
                  </dd>
                </>
              )
            )}
            <dt className="text-muted-foreground">Printer</dt>
            <dd>{info.printer ?? "Unknown"}</dd>
            <dt className="text-muted-foreground">Nozzle</dt>
            <dd>{nozzleLabel(info) ?? "Unknown"}</dd>
            <dt className="text-muted-foreground">
              {plate && !plateFilaments ? "Profile filaments" : "Filaments"}
            </dt>
            <dd className="grid gap-1">
              {plateFilaments ? (
                plateFilaments.map((filament, i) => (
                  <Filament key={i} color={filament.color}>
                    {filament.type ?? "Unknown"} · {formatGrams(filament.grams)}
                  </Filament>
                ))
              ) : (
                <>
                  {info.filaments.length === 0 && "Unknown"}
                  {info.filaments.map((filament, i) => (
                    <Filament key={i} color={filament.color}>
                      {[filament.vendor, filament.type]
                        .filter(Boolean)
                        .join(" ") ||
                        filament.profile ||
                        "Unknown"}
                    </Filament>
                  ))}
                </>
              )}
            </dd>
            {info.settings.map((setting) => (
              <div key={setting.key} className="contents">
                <dt className="text-muted-foreground">{setting.label}</dt>
                <dd>{setting.value}</dd>
              </div>
            ))}
            <dt className="text-muted-foreground">Notes</dt>
            <dd className="whitespace-pre-line">
              {version.notes ?? (
                <span className="text-muted-foreground">None</span>
              )}
            </dd>
          </dl>

          {plate ? (
            <section className="grid gap-2 text-sm">
              <h3 className="text-base font-medium">Objects</h3>
              <PlateObjects plate={plate} />
            </section>
          ) : (
            info.plates.length > 0 && (
              <section className="grid gap-2">
                <h3 className="font-medium">Plates</h3>
                <ol className="grid gap-2 text-sm">
                  {info.plates.map((plate) => (
                    <li key={plate.index} className="rounded-md border p-3">
                      <p className="font-medium">
                        {plate.index}. {plate.name ?? `Plate ${plate.index}`}
                      </p>
                      <PlateStats
                        plate={version.gcode?.plates.find(
                          (p) => p.index === plate.index,
                        )}
                        hasGcode={version.gcode !== null}
                      />
                      <PlateObjects plate={plate} />
                    </li>
                  ))}
                </ol>
              </section>
            )
          )}
          {info.settings.length === 0 && (
            <p className="text-muted-foreground text-sm">
              No slicer settings could be read. Only Bambu Studio and OrcaSlicer
              3MFs include them.
            </p>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
