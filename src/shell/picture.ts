/**
 * Saving what a toy shows as a PNG.
 *
 * It goes out as an ordinary download, so the browser and the desktop window
 * put it where they put any other, and neither needs a permission for it.
 */

/** Named for the toy and the moment, in local time, so names sort and do not clash. */
export function pictureName(toyId: string, when: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  const day = [when.getFullYear(), two(when.getMonth() + 1), two(when.getDate())].join('-');
  const time = [when.getHours(), when.getMinutes(), when.getSeconds()].map(two).join('');
  return `trinket-${toyId}-${day}-${time}.png`;
}

/** Rejects if there is no picture to be had. What becomes of the download is not reported. */
export async function downloadPicture(picture: HTMLCanvasElement, toyId: string): Promise<void> {
  const blob = await new Promise<Blob | null>((done) => picture.toBlob(done, 'image/png'));
  if (!blob) throw new Error('The browser could not make a picture of this toy.');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = pictureName(toyId, new Date());
  link.click();
  // The download reads from this address, and may be waiting for a place to go.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
