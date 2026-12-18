import { useEffect, useRef, useState } from "react";

const GOOGLE_SCRIPT_URL = "https://accounts.google.com/gsi/client";
let googleScriptPromise;

function loadGoogleIdentity() {
  if (window.google?.accounts?.id) return Promise.resolve();

  if (!googleScriptPromise) {
    googleScriptPromise = new Promise((resolve, reject) => {
      let script = document.querySelector(`script[src="${GOOGLE_SCRIPT_URL}"]`);
      let createdScript = false;
      if (!script) {
        script = document.createElement("script");
        script.src = GOOGLE_SCRIPT_URL;
        script.async = true;
        script.defer = true;
        createdScript = true;
      }

      script.addEventListener("load", resolve, { once: true });
      script.addEventListener(
        "error",
        () => reject(new Error("Google sign-in could not be loaded.")),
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

export default function GoogleSignInButton({
  onCredential,
  disabled = false,
  darkMode = false,
  action = "continue_with",
  clientId: configuredClientId,
}) {
  const buttonRef = useRef(null);
  const onCredentialRef = useRef(onCredential);
  const [error, setError] = useState("");
  const [highlighted, setHighlighted] = useState(false);
  const [loadedClientId, setLoadedClientId] = useState("");
  const clientId =
    configuredClientId === undefined
      ? import.meta.env.VITE_GOOGLE_CLIENT_ID
      : configuredClientId;
  const configLoading = configuredClientId === null;
  const loading =
    configLoading || Boolean(clientId && loadedClientId !== clientId && !error);

  useEffect(() => {
    onCredentialRef.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    if (configLoading) return undefined;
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
              setError("Google sign-in did not return a credential.");
            }
          },
        });
        window.google.accounts.id.renderButton(buttonElement, {
          type: "standard",
          theme: darkMode ? "filled_black" : "outline",
          size: "large",
          text: action,
          shape: "pill",
          width: Math.min(400, Math.floor(buttonElement.clientWidth || 320)),
        });
        setLoadedClientId(clientId);
      })
      .catch((loadError) => {
        if (active) {
          setError(loadError.message);
        }
      });

    return () => {
      active = false;
      if (buttonElement) buttonElement.replaceChildren();
    };
  }, [action, clientId, configLoading, darkMode]);

  useEffect(() => {
    if (disabled && buttonRef.current) {
      buttonRef.current.setAttribute("aria-disabled", "true");
    } else if (buttonRef.current) {
      buttonRef.current.removeAttribute("aria-disabled");
    }
  }, [disabled]);

  return (
    <div
      className={`google-signin-shell${darkMode ? " google-signin-dark" : ""}${highlighted ? " google-signin-highlighted" : ""}`}
    >
      <div
        className={`google-signin${disabled ? " google-signin-disabled" : ""}`}
      >
        {clientId ? (
          <div ref={buttonRef} className="google-signin-button" />
        ) : (
          <button
            className="google-signin-placeholder"
            type="button"
            disabled={disabled || configLoading}
            onClick={() => setHighlighted(true)}
            onBlur={() => setHighlighted(false)}
          >
            <svg className="google-mark" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.52h3.24c1.9-1.75 2.98-4.33 2.98-7.37Z"
              />
              <path
                fill="#34A853"
                d="M12 22c2.7 0 4.96-.9 6.62-2.4l-3.24-2.52c-.9.6-2.05.96-3.38.96-2.6 0-4.8-1.76-5.59-4.12H3.06v2.6A10 10 0 0 0 12 22Z"
              />
              <path
                fill="#FBBC05"
                d="M6.41 13.92a6 6 0 0 1 0-3.84v-2.6H3.06a10 10 0 0 0 0 9.04l3.35-2.6Z"
              />
              <path
                fill="#EA4335"
                d="M12 5.96c1.47 0 2.79.5 3.83 1.52l2.87-2.87A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.94 5.48l3.35 2.6C7.2 7.72 9.4 5.96 12 5.96Z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>
        )}
        {loading && (
          <span className="google-signin-loading" aria-hidden="true" />
        )}
      </div>
      {configLoading && (
        <p className="google-signin-message" role="status">
          Connecting to Google sign-in. Retrying automatically…
        </p>
      )}
      {(error || (!clientId && !configLoading)) && (
        <p className="google-signin-message" role="status">
          {error ||
            (import.meta.env.DEV
              ? "Google sign-in is not configured. Set GOOGLE_WEB_CLIENT_ID in backend/.env."
              : "Google sign-in is temporarily unavailable.")}
        </p>
      )}
    </div>
  );
}
