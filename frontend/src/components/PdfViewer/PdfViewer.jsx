import { useEffect, useState } from 'react';
import { getOrFetchWatermarkedPdf } from '../../services/securePdfService';
import ProtectedPdfReader from '../ProtectedPdfReader/ProtectedPdfReader';

export default function PdfViewer({ noteId, noteTitle = 'Course Note', onClose, standalone = false }) {
  const [reloadToken, setReloadToken] = useState(0);
  const [state, setState] = useState({
    blob: null,
    loading: true,
    progress: 0,
    error: '',
    isCached: false,
  });

  useEffect(() => {
    let active = true;

    async function fetchPdf() {
      if (!noteId) {
        setState({
          blob: null,
          loading: false,
          progress: 0,
          error: 'This note is unavailable. Please return and try again.',
          isCached: false,
        });
        return;
      }

      try {
        const result = await getOrFetchWatermarkedPdf(noteId, {
          title: noteTitle,
          forceRefresh: reloadToken > 0,
          onProgress: (percentage) => {
            if (active) setState((current) => ({ ...current, progress: percentage }));
          },
        });
        if (!active) return;
        setState({
          blob: result.blob,
          loading: false,
          progress: 100,
          error: '',
          isCached: result.fromCache,
        });
      } catch (loadError) {
        console.error('[PdfViewer] Failed to load note:', loadError);
        if (!active) return;
        setState({
          blob: null,
          loading: false,
          progress: 0,
          error: loadError.message || 'Unable to open this note. Please try again.',
          isCached: false,
        });
      }
    }

    void fetchPdf();
    return () => {
      active = false;
    };
  }, [noteId, noteTitle, reloadToken]);

  function handleRetry() {
    setState({ blob: null, loading: true, progress: 0, error: '', isCached: false });
    setReloadToken((count) => count + 1);
  }

  return (
    <ProtectedPdfReader
      file={state.blob}
      title={noteTitle}
      onClose={onClose}
      loading={state.loading}
      progress={state.progress}
      error={state.error}
      onRetry={handleRetry}
      badge={state.isCached ? 'Offline ready' : 'Protected preview'}
      standalone={standalone}
    />
  );
}
