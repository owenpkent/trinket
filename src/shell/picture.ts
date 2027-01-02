/**
 * Saving what a toy shows as a PNG.
 *
 * It goes out as an ordinary download, so the browser and the desktop window
 * put it where they put any other, and neither needs a permission for it.
 */

/** Named for the toy and the moment, in local time, so names sort and do not clash. */
export function saveName(toyId: string, when: Date, extension: string): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  const day = [when.getFullYear(), two(when.getMonth() + 1), two(when.getDate())].join('-');
  const time = [when.getHours(), when.getMinutes(), when.getSeconds()].map(two).join('');
  return `trinket-${toyId}-${day}-${time}.${extension}`;
}

export function pictureName(toyId: string, when: Date): string {
  return saveName(toyId, when, 'png');
}

/** Hands a file to the browser as a download. What becomes of it is not reported. */
export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // The download reads from this address, and may be waiting for a place to go.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Rejects if there is no picture to be had. */
export async function downloadPicture(picture: HTMLCanvasElement, toyId: string): Promise<void> {
  const blob = await new Promise<Blob | null>((done) => picture.toBlob(done, 'image/png'));
  if (!blob) throw new Error('The browser could not make a picture of this toy.');
  download(blob, pictureName(toyId, new Date()));
}
