const maximumLogoBytes = 256 * 1024;
const maximumDataUriLength = 350_000;
const supportedMimeTypes = new Set(["image/png", "image/jpeg", "image/webp"]);

export function isValidReceiptLogoDataUri(value: string): boolean {
  if (value.length > maximumDataUriLength) return false;

  const separator = value.indexOf(",");
  if (separator < 0) return false;
  const mime = value.slice(0, separator);
  const base64 = value.slice(separator + 1);
  if (!["data:image/png;base64", "data:image/jpeg;base64", "data:image/webp;base64"].includes(mime)) {
    return false;
  }

  return base64.length > 0
    && base64.length % 4 === 0
    && /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64);
}

export async function readReceiptLogo(file: File): Promise<string> {
  if (file.size === 0 || file.size > maximumLogoBytes) {
    throw new Error("El logotipo debe pesar como máximo 256 KiB.");
  }

  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const isPng = bytes.length >= 8
    && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => bytes[index] === byte);
  const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isWebp = bytes.length >= 12
    && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF"
    && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  const detectedMime = isPng ? "image/png" : isJpeg ? "image/jpeg" : isWebp ? "image/webp" : null;

  if (!detectedMime || !supportedMimeTypes.has(detectedMime) || file.type !== detectedMime) {
    throw new Error("Selecciona un archivo PNG, JPEG o WebP válido.");
  }

  const dataUri = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("No se pudo leer el archivo de logotipo."));
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("No se pudo convertir el logotipo."));
        return;
      }
      resolve(reader.result);
    };
    reader.readAsDataURL(file);
  });

  if (!isValidReceiptLogoDataUri(dataUri)) {
    throw new Error("El archivo de logotipo excede el tamaño admitido o no es válido.");
  }
  return dataUri;
}
