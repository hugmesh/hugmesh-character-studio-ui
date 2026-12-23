/** Download a file made in this browser. */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  // The click only starts the download; releasing at once can cancel it.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
