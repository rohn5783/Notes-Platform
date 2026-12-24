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
        <span className="book-cover-fallback-icon">
          <span className="material-symbols-outlined">menu_book</span>
        </span>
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
        <span className="book-cover-badge">
          PDF{fileSize > 0 ? ` · ${formatSize(fileSize)}` : ''}
        </span>
      </div>
    </div>
  );
}

function formatSize(bytes) {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
