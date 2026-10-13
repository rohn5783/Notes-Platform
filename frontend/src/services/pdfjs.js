import { pdfjs } from 'react-pdf';

// react-pdf's built-in `pdf.worker.mjs` path is relative to the current page.
// Vite emits the worker as a hashed asset, so use its bundled URL instead.
if (typeof window !== 'undefined') {
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString();
}

export { pdfjs };

