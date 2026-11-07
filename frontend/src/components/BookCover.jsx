import { useState } from 'react';

export default function BookCover({
  src,
  title,
  subject,
  fileSize,
  className = '',
}) {
  const [imageStatus, setImageStatus] = useState({ src: '', state: 'loading' });
  const imageState = src
    ? imageStatus.src === src ? imageStatus.state : 'loading'
    : 'fallback';
  const label = title || 'Study notes';

  return (
    <div
      className={`book-cover ${className}`.trim()}
      role={imageState === 'fallback' ? 'img' : undefined}
      aria-label={imageState === 'fallback' ? `${label} cover unavailable` : undefined}
    >
      <div
        className={`book-cover-placeholder${imageState === 'loading' ? ' is-loading' : ''}`}
        aria-hidden="true"
      >
        <span className="material-symbols-outlined">auto_stories</span>
        <strong>{label}</strong>
        {subject && <small>{subject}</small>}
      </div>
      {src && imageState !== 'fallback' && (
        <img
          className={`book-cover-image${imageState === 'loaded' ? ' is-loaded' : ''}`}
          src={src}
          alt={`${label} ebook cover`}
          loading="lazy"
          onLoad={() => setImageStatus({ src, state: 'loaded' })}
          onError={() => setImageStatus({ src, state: 'fallback' })}
        />
      )}
      <div className="book-cover-shade" aria-hidden="true" />
      <div className="book-cover-badges" aria-label="PDF note file">
        <span className="book-cover-badge book-cover-pdf">
          <span className="material-symbols-outlined" aria-hidden="true">picture_as_pdf</span>
          PDF
        </span>
        {fileSize > 0 && (
          <span className="book-cover-badge">{formatSize(fileSize)}</span>
        )}
      </div>
    </div>
  );
}

function formatSize(bytes) {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
