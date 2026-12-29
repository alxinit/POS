import * as React from "react";
import { X } from "lucide-react";
import { readReceiptLogo } from "@/lib/receipt-logo";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

interface ReceiptLogoPickerProps {
  id: string;
  logoDataUri: string | null;
  onChange: (logoDataUri: string | null) => void;
}

export function ReceiptLogoPicker({ id, logoDataUri, onChange }: ReceiptLogoPickerProps) {
  const [error, setError] = React.useState<string | null>(null);
  const [reading, setReading] = React.useState(false);

  async function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;

    setError(null);
    setReading(true);
    try {
      onChange(await readReceiptLogo(file));
    } catch (readError: unknown) {
      setError(readError instanceof Error ? readError.message : String(readError));
    } finally {
      setReading(false);
    }
  }

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Logotipo del ticket (PNG, JPEG o WebP; máximo 256 KiB)</Label>
      <input
        id={id}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleChange}
        disabled={reading}
        aria-describedby={error ? `${id}-error` : undefined}
        className="input h-auto w-full py-2"
      />
      {reading && <p className="text-xs text-surface-500">Leyendo logotipo…</p>}
      {logoDataUri && (
        <div className="flex items-center gap-3 rounded-lg border border-surface-200 p-2 dark:border-surface-800">
          <img src={logoDataUri} alt="Vista previa del logotipo del ticket" className="h-12 max-w-32 object-contain" />
          <Button type="button" variant="outline" size="sm" onClick={() => { setError(null); onChange(null); }} className="gap-1">
            <X className="h-4 w-4" /> Quitar
          </Button>
        </div>
      )}
      {error && <p id={`${id}-error`} role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
    </div>
  );
}
