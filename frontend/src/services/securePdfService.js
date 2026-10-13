import axios from 'axios';
import { apiUrl } from '../api/base';
import { deleteOfflinePdf, getOfflinePdf, saveOfflinePdf } from './pdfStorage';
import { getPdfResponseError, isPdfBlob } from './pdfValidation';

/**
 * Service to orchestrate secure PDF acquisition and offline cache management.
 *
 * Flow:
 * 1. Checks if watermarked PDF Blob already exists in browser IndexedDB.
 * 2. If found, returns the cached Blob immediately (supporting 100% offline access).
 * 3. If not found, verifies network connectivity. If offline, throws actionable error.
 * 4. If online, issues a secure GET request to /api/notes/offline-download/:noteId
 *    using axios with `responseType: 'blob'`.
 * 5. Saves the incoming binary Blob into IndexedDB.
 * 6. Returns the Blob to the caller for canvas rendering.
 *
 * @param {string} noteId - ID of note to fetch
 * @param {Object} [options={}]
 * @param {string} [options.title] - Note title for storage metadata
 * @param {Function} [options.onProgress] - Callback for download progress (percentage: 0 - 100)
 * @param {boolean} [options.forceRefresh=false] - Whether to bypass cache and re-download
 * @returns {Promise<{ blob: Blob, fromCache: boolean, savedAt?: number }>}
 */
export async function getOrFetchWatermarkedPdf(noteId, options = {}) {
  const { title = 'Note', onProgress, forceRefresh = false } = options;

  if (!noteId) {
    throw new Error('Note ID is required.');
  }

  // Step 1: Check IndexedDB offline cache unless forceRefresh is true
  if (!forceRefresh) {
    const cachedRecord = await getOfflinePdf(noteId);
    if (cachedRecord && cachedRecord.blob) {
      if (await isPdfBlob(cachedRecord.blob)) {
        if (onProgress) onProgress(100);
        return {
          blob: cachedRecord.blob,
          fromCache: true,
          savedAt: cachedRecord.savedAt,
        };
      }
      console.warn(`[SecurePdfService] Removing invalid cached PDF for note ${noteId}.`);
      await deleteOfflinePdf(noteId);
    }
  }

  // Step 2: Check offline status before network request
  if (!navigator.onLine) {
    throw new Error(
      'You are currently offline, and this note has not been downloaded yet. Please reconnect to the internet to save it for offline reading.',
    );
  }

  // Step 3: Fetch watermarked PDF from backend endpoint
  // Target URL: /api/notes/offline-download/:noteId
  const endpointUrl = apiUrl(`/notes/offline-download/${encodeURIComponent(noteId)}`);

  try {
    const response = await axios.get(endpointUrl, {
      responseType: 'blob', // CRITICAL: Ensures binary data is preserved as raw Blob
      withCredentials: true, // Includes session cookies (JWT) for authentication
      timeout: 30000,
      headers: {
        Accept: 'application/pdf',
      },
      onDownloadProgress: (progressEvent) => {
        if (onProgress && progressEvent.total) {
          const percent = Math.min(100, Math.round((progressEvent.loaded * 100) / progressEvent.total));
          onProgress(percent);
        }
      },
    });

    const receivedBlob = response.data;

    // Validate that response is indeed a PDF Blob
    if (!(await isPdfBlob(receivedBlob))) {
      throw new Error(await getPdfResponseError(
        receivedBlob,
        'The server response is not a valid PDF. Please refresh and try again.',
      ));
    }

    // IndexedDB is an offline convenience; storage failure should not prevent reading.
    try {
      await saveOfflinePdf(noteId, receivedBlob, { title });
    } catch (storageError) {
      console.warn('[SecurePdfService] PDF loaded but could not be saved offline:', storageError);
    }

    return {
      blob: receivedBlob,
      fromCache: false,
      savedAt: Date.now(),
    };
  } catch (axiosError) {
    // If backend returned a non-2xx response with a blob error payload
    if (axiosError.response && axiosError.response.data instanceof Blob) {
      if (axiosError.response.status === 403) {
        throw new Error('You must complete the purchase of this note before downloading it for offline reading.');
      }
      if (axiosError.response.status === 401) {
        throw new Error('Your session has expired. Please log in again to access your notes.');
      }
      throw new Error(await getPdfResponseError(
        axiosError.response.data,
        `Download failed with HTTP ${axiosError.response.status}.`,
      ));
    }

    if (axiosError.code === 'ERR_NETWORK') {
      throw new Error('Network connection failed. Please verify your connection.');
    }
    if (axiosError.code === 'ECONNABORTED') {
      throw new Error('The PDF request timed out. Check your connection and retry.');
    }

    throw new Error(axiosError.message || 'Failed to download the watermarked note.');
  }
}
