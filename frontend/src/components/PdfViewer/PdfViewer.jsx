import { useCallback, useEffect, useState } from 'react';
import { getOrFetchWatermarkedPdf } from '../../services/securePdfService';
import ProtectedPdfReader from '../ProtectedPdfReader/ProtectedPdfReader';

export default function PdfViewer({ noteId, noteTitle = 'Course Note', onClose }) {
  const [pdfBlob, setPdfBlob] = useState(null);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [isCached, setIsCached] = useState(false);

  const loadPdf = useCallback(async (forceRefresh = false) => {
    if (!noteId) {
      setError('This note is unavailable. Please return and try again.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    setProgress(0);

    try {
      const result = await getOrFetchWatermarkedPdf(noteId, {
        title: noteTitle,
        forceRefresh,
        onProgress: (percentage) => setProgress(percentage),
      });
      setPdfBlob(result.blob);
      setIsCached(result.fromCache);
    } catch (loadError) {
      console.error('[PdfViewer] Failed to load note:', loadError);
      setError(loadError.message || 'Unable to open this note. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [noteId, noteTitle]);

  useEffect(() => {
    void loadPdf();
  }, [loadPdf]);

  return (
    <ProtectedPdfReader
      file={pdfBlob}
      title={noteTitle}
      onClose={onClose}
      loading={loading}
      progress={progress}
      error={error}
      onRetry={() => loadPdf(true)}
      badge={isCached ? 'Offline ready' : 'Protected preview'}
    />
  );
}
