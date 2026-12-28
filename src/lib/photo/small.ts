/** A square picture for a cover or a face: cut from the middle and small enough for the table. */
export async function squarePicture(file: Blob, side = 640, quality = 0.86): Promise<string> {
  const image = await createImageBitmap(file);
  try {
    const from = Math.min(image.width, image.height);
    const size = Math.min(side, from);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const paint = canvas.getContext("2d");
    if (!paint) throw new Error("canvas");
    paint.fillStyle = "#17131f";
    paint.fillRect(0, 0, size, size);
    paint.drawImage(image, (image.width - from) / 2, (image.height - from) / 2, from, from, 0, 0, size, size);
    return canvas.toDataURL("image/jpeg", quality);
  } finally { image.close(); }
}
