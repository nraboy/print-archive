import { Progress } from "@/components/ui/progress";

export function UploadProgress({ value }: { value: number | null }) {
  if (value === null) return null;
  const percent = Math.round(value * 100);
  return (
    <div className="grid gap-1" role="status" aria-live="polite">
      <Progress value={percent} aria-label="Upload progress" />
      <p className="text-muted-foreground text-sm">
        {percent < 100 ? `Uploading… ${percent}%` : "Processing…"}
      </p>
    </div>
  );
}
