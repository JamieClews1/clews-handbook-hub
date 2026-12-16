import { renderPdfPages } from "@/lib/pdf-preview";

/**
 * Prints a PDF or image from data already in the browser. PDF pages are drawn as
 * images first, because the browser's own PDF viewer is blocked inside embedded
 * frames and cannot be asked to print there.
 */
export async function printFile(blob: Blob, name: string): Promise<void> {
  const isPdf = blob.type === "application/pdf" || /\.pdf$/i.test(name);
  const isImage = blob.type.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(name);
  if (!isPdf && !isImage) throw new Error("This file type cannot be printed here — open it and print from there.");

  let objectUrl: string | null = null;
  const pages = isPdf ? await renderPdfPages(blob, 1654) : [(objectUrl = URL.createObjectURL(blob))];

  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.dataset.printFrame = name;
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  const win = frame.contentWindow;
  if (!doc || !win) {
    frame.remove();
    throw new Error("Printing is not available in this browser.");
  }
  doc.open();
  doc.write(
    `<!doctype html><html><head><title></title><style>@page{margin:0}html,body{margin:0}img{display:block;width:100%;page-break-after:always;break-after:page}img:last-child{page-break-after:auto;break-after:auto}</style></head><body></body></html>`,
  );
  doc.close();
  doc.title = name;
  await Promise.all(
    pages.map(
      (src) =>
        new Promise<void>((resolve) => {
          const img = doc.createElement("img");
          img.onload = () => resolve();
          img.onerror = () => resolve();
          img.src = src;
          doc.body.appendChild(img);
        }),
    ),
  );
  const cleanup = () => {
    frame.remove();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  };
  win.addEventListener("afterprint", () => setTimeout(cleanup, 500));
  setTimeout(cleanup, 10 * 60_000);
  win.focus();
  win.print();
}
