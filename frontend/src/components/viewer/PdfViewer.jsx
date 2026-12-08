/**
 * PDF viewer for scans: draws one page at a time with pdf.js, with page and zoom controls. Scripts inside PDFs are
 * never run (isEvalSupported is off).
 *
 * @author Kwasi Adabo Boakye
 */

import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-react';
import { Button, Skeleton, Alert } from '../ui/index.js';

/**
 * Renders a PDF page by page on a canvas with paging and zoom. Script evaluation inside the PDF is disabled.
 *
 * @param {object} props
 * @param {string} [props.url] Delivery link.
 * @param {ArrayBuffer} [props.data] The PDF's bytes, already fetched, instead of a link.
 * @returns {JSX.Element|null}
 */
export function PdfViewer({ url, data }) {
  const canvasRef = useRef(null);
  const [doc, setDoc] = useState(null);
  const [page, setPage] = useState(1);
  const [scale, setScale] = useState(1.2);
  const [error, setError] = useState(null);
  useEffect(() => {
    let cancelled = false;
    let task;
    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url,
        ).toString();
        task = pdfjs.getDocument(
          data
            ? { data: new Uint8Array(data.slice(0)), isEvalSupported: false }
            : { url, withCredentials: true, isEvalSupported: false },
        );
        const d = await task.promise;
        if (!cancelled) {
          setDoc(d);
          setPage(1);
        }
      } catch (e) {
        if (!cancelled) setError(e.message);
      }
    })();
    return () => {
      cancelled = true;
      task?.destroy?.();
    };
  }, [url, data]);
  useEffect(() => {
    if (!doc || !canvasRef.current) return undefined;
    let renderTask;
    let cancelled = false;
    doc.getPage(page).then((p) => {
      if (cancelled) return;
      const viewport = p.getViewport({ scale });
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      const ratio = window.devicePixelRatio || 1;
      canvas.width = viewport.width * ratio;
      canvas.height = viewport.height * ratio;
      canvas.style.width = `${viewport.width}px`;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      renderTask = p.render({ canvasContext: ctx, viewport });
    });
    return () => {
      cancelled = true;
      renderTask?.cancel?.();
    };
  }, [doc, page, scale]);
  if (error) return <Alert tone="danger">The PDF could not be displayed: {error}</Alert>;
  if (!doc) return <Skeleton className="h-[480px] w-full" />;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          icon={ChevronLeft}
          disabled={page <= 1}
          onClick={() => setPage((p) => p - 1)}
          aria-label="Previous page"
        />
        <span className="text-sm tabular-nums" aria-live="polite">
          Page {page} of {doc.numPages}
        </span>
        <Button
          variant="secondary"
          size="sm"
          icon={ChevronRight}
          disabled={page >= doc.numPages}
          onClick={() => setPage((p) => p + 1)}
          aria-label="Next page"
        />
        <span className="mx-1 h-5 w-px bg-line" />
        <Button
          variant="secondary"
          size="sm"
          icon={ZoomOut}
          onClick={() => setScale((s) => Math.max(0.5, s - 0.2))}
          aria-label="Zoom out"
        />
        <Button
          variant="secondary"
          size="sm"
          icon={ZoomIn}
          onClick={() => setScale((s) => Math.min(3, s + 0.2))}
          aria-label="Zoom in"
        />
      </div>
      <div className="max-h-[75vh] overflow-auto rounded-lg border border-line bg-slate-100 p-3">
        <canvas ref={canvasRef} className="mx-auto block bg-white shadow" aria-label={`PDF page ${page}`} />
      </div>
    </div>
  );
}
