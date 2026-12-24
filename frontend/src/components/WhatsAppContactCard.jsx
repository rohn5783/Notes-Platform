const DEFAULT_CONTEXT_MESSAGE = 'Hi, I need help with Notes Platform.';

function buildWhatsAppUrl(phoneNumber, contextMessage = DEFAULT_CONTEXT_MESSAGE) {
  const normalizedPhone = typeof phoneNumber === 'string' ? phoneNumber.replace(/\D/g, '') : '';
  if (!/^\d{7,15}$/.test(normalizedPhone)) return '';
  const message = typeof contextMessage === 'string' ? contextMessage.trim() : '';
  return message
    ? `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`
    : `https://wa.me/${normalizedPhone}`;
}

export default function WhatsAppContactCard({
  phoneNumber,
  contextMessage = DEFAULT_CONTEXT_MESSAGE,
  description = 'Chat directly with our support team for orders, PDF access, or account help.',
}) {
  const chatUrl = buildWhatsAppUrl(phoneNumber, contextMessage);
  if (!chatUrl) return null;

  return (
    <div className="np-whatsapp-card">
      <div className="np-whatsapp-card-left">
        <span className="np-whatsapp-card-icon" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="22" height="22" focusable="false">
            <path
              fill="currentColor"
              d="M16.04 3C8.9 3 3.1 8.78 3.1 15.9c0 2.28.6 4.5 1.75 6.46L3 29l6.83-1.79a12.96 12.96 0 0 0 6.2 1.58h.01c7.13 0 12.93-5.79 12.93-12.9 0-3.45-1.35-6.7-3.79-9.14A12.85 12.85 0 0 0 16.04 3Zm0 23.6h-.01c-1.9 0-3.77-.51-5.4-1.48l-.39-.23-4.05 1.06 1.08-3.94-.25-.4a10.7 10.7 0 0 1-1.64-5.71c0-5.9 4.8-10.7 10.71-10.7 2.86 0 5.55 1.12 7.57 3.14a10.62 10.62 0 0 1 3.14 7.56c0 5.9-4.8 10.7-10.76 10.7Zm5.88-8.01c-.32-.16-1.9-.94-2.2-1.05-.3-.11-.51-.16-.72.16-.22.32-.83 1.05-1.01 1.27-.19.21-.37.24-.69.08-.32-.16-1.36-.5-2.59-1.6-.96-.85-1.6-1.9-1.78-2.22-.19-.32-.02-.49.14-.65.14-.14.32-.37.48-.56.16-.18.22-.32.32-.53.11-.22.06-.4-.02-.56-.08-.16-.72-1.74-.98-2.38-.26-.63-.52-.54-.72-.55h-.61c-.21 0-.56.08-.85.4-.29.32-1.11 1.09-1.11 2.67s1.14 3.1 1.3 3.31c.16.22 2.24 3.42 5.43 4.8.76.32 1.35.52 1.81.66.76.24 1.45.2 2 .12.61-.1 1.9-.78 2.17-1.53.27-.76.27-1.4.19-1.53-.08-.14-.29-.22-.61-.38Z"
            />
          </svg>
        </span>
        <div>
          <strong>Quick help on WhatsApp</strong>
          <p>{description}</p>
        </div>
      </div>
      <a
        href={chatUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="np-whatsapp-card-btn"
      >
        Chat on WhatsApp
        <span className="material-symbols-outlined" aria-hidden="true">arrow_outward</span>
      </a>
    </div>
  );
}
