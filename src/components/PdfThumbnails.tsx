import { useEffect, useRef, useState } from "react";
import * as pdfjs from "pdfjs-dist";
// @ts-ignore - Vite worker import
// eslint-disable-next-line import/no-unresolved
import PdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?worker";

pdfjs.GlobalWorkerOptions.workerPort = new PdfWorker();

type Props = {
  url: string;
  currentPage: number;
  onSelect: (page: number) => void;
};

export function PdfThumbnails({ url, currentPage, onSelect }: Props) {
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const activeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setThumbs([]);
    (async () => {
      try {
        const doc = await pdfjs.getDocument({ url }).promise;
        const out: string[] = [];
        for (let i = 1; i <= doc.numPages; i++) {
          if (cancelled) return;
          const page = await doc.getPage(i);
          const viewport = page.getViewport({ scale: 1 });
          const scale = 140 / viewport.width;
          const v = page.getViewport({ scale });
          const canvas = document.createElement("canvas");
          canvas.width = v.width;
          canvas.height = v.height;
          const ctx = canvas.getContext("2d")!;
          await page.render({ canvas, canvasContext: ctx, viewport: v } as never).promise;
          out.push(canvas.toDataURL("image/jpeg", 0.7));
          if (!cancelled) setThumbs([...out]);
        }
      } catch (e) {
        console.error("Thumbnail render failed", e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [url]);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [currentPage]);

  return (
    <div className="h-full overflow-y-auto bg-secondary/30 p-2">
      {loading && thumbs.length === 0 && (
        <p className="px-1 py-2 text-[11px] text-muted-foreground">Loading…</p>
      )}
      <ul className="space-y-2">
        {thumbs.map((src, i) => {
          const page = i + 1;
          const active = page === currentPage;
          return (
            <li key={page}>
              <button
                ref={active ? activeRef : undefined}
                onClick={() => onSelect(page)}
                className={`block w-full overflow-hidden rounded-md border-2 transition ${
                  active ? "border-primary shadow-soft" : "border-transparent hover:border-border"
                }`}
              >
                <img src={src} alt={`Page ${page}`} className="block w-full" />
                <span
                  className={`block py-1 text-center text-[10px] font-medium ${
                    active ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground"
                  }`}
                >
                  {page}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
