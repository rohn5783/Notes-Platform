export async function isPdfBlob(blob) {
  if (!(blob instanceof Blob) || blob.size < 5) return false;
  const header = await blob.slice(0, 1024).text();
  return header.includes('%PDF-');
}

export async function getPdfResponseError(blob, fallbackMessage) {
  if (blob?.type?.includes('json')) {
    try {
      const data = JSON.parse(await blob.text());
      return data.message || fallbackMessage;
    } catch {
      // Keep the caller's fallback message for malformed error payloads.
    }
  }

  if (blob?.type?.includes('text/plain')) {
    const responseText = (await blob.text()).trim();
    if (responseText && responseText.length < 300) return responseText;
  }

  return fallbackMessage;
}
