import { useEffect, useRef, useState } from 'react';

const GOOGLE_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
let googleScriptPromise;

function loadGoogleIdentity() {
  if (window.google?.accounts?.id) return Promise.resolve();

  if (!googleScriptPromise) {
    googleScriptPromise = new Promise((resolve, reject) => {
      let script = document.querySelector(`script[src="${GOOGLE_SCRIPT_URL}"]`);
      let createdScript = false;
      if (!script) {
        script = document.createElement('script');
        script.src = GOOGLE_SCRIPT_URL;
        script.async = true;
        script.defer = true;
        createdScript = true;
      }

      script.addEventListener('load', resolve, { once: true });
      script.addEventListener(
        'error',
        () => reject(new Error('Google sign-in could not be loaded.')),
        { once: true },
      );
      if (createdScript) document.head.appendChild(script);
    }).catch((error) => {
      googleScriptPromise = undefined;
      throw error;
    });
  }

  return googleScriptPromise;
}

export default function GoogleSignInButton({ onCredential, disabled = false }) {
  const buttonRef = useRef(null);
  const onCredentialRef = useRef(onCredential);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID));
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

  useEffect(() => {
    onCredentialRef.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    if (!clientId) return undefined;

    let active = true;
    const buttonElement = buttonRef.current;
    loadGoogleIdentity()
      .then(() => {
        if (!active || !buttonElement) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => {
            if (response.credential) {
              onCredentialRef.current(response.credential);
            } else {
              setError('Google sign-in did not return a credential.');
            }
          },
        });
        window.google.accounts.id.renderButton(buttonElement, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'pill',
          width: Math.min(320, Math.floor(buttonElement.clientWidth || 320)),
        });
        setLoading(false);
      })
      .catch((loadError) => {
        if (active) {
          setError(loadError.message);
          setLoading(false);
        }
      });

    return () => {
      active = false;
      if (buttonElement) buttonElement.replaceChildren();
    };
  }, [clientId]);

  useEffect(() => {
    if (disabled && buttonRef.current) {
      buttonRef.current.setAttribute('aria-disabled', 'true');
    } else if (buttonRef.current) {
      buttonRef.current.removeAttribute('aria-disabled');
    }
  }, [disabled]);

  return (
    <div className="google-signin-shell">
      <div className={`google-signin${disabled ? ' google-signin-disabled' : ''}`}>
        {clientId ? (
          <div ref={buttonRef} className="google-signin-button" />
        ) : (
          <button className="google-signin-placeholder" type="button" disabled>
            <span className="google-mark" aria-hidden="true">G</span>
            <span>Continue with Google</span>
          </button>
        )}
        {loading && <span className="google-signin-loading" aria-hidden="true" />}
      </div>
      {(error || !clientId) && (
        <p className="google-signin-message" role="status">
          {error || (import.meta.env.DEV
            ? 'Add VITE_GOOGLE_CLIENT_ID to frontend/.env.local to enable Google sign-in.'
            : 'Google sign-in is temporarily unavailable.')}
        </p>
      )}
    </div>
  );
}
