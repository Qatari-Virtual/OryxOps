import { useEffect, useRef, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { RiShieldKeyholeLine } from "@remixicon/react";
import { useAppSelector } from "../store/hooks";
import {
  getSsoConfig,
  isFreshSsoSession,
  ssoErrorMessage,
  startSsoLogin,
} from "../lib/sso";

const UNAVAILABLE =
  "Sign-in is unavailable right now. Try again shortly, or open a ticket in the Discord server.";

const OFFLINE = "You are offline. Connect to the internet to sign in.";

/** Why this visit should wait for a click instead of redirecting. */
function holdReason(params: URLSearchParams): string | null {
  const error = ssoErrorMessage(params.get("sso_error"));
  if (error) return error;
  if (params.has("signed_out")) return "You have signed out.";
  if (isFreshSsoSession()) {
    return "You signed in, but OryxOps could not keep you signed in. Please try again.";
  }
  return null;
}

/** There is no login form: this page hands over to the central sign-in. */
export default function Login() {
  const token = useAppSelector((s) => s.auth.token);
  const [params] = useSearchParams();
  const [message, setMessage] = useState(() => holdReason(params));
  const started = useRef(false);

  const signIn = async () => {
    setMessage(null);
    try {
      if ((await getSsoConfig()).enabled) {
        startSsoLogin();
        return;
      }
    } catch (err) {
      console.warn("Could not reach the sign-in service:", err);
    }
    setMessage(navigator.onLine ? UNAVAILABLE : OFFLINE);
  };

  useEffect(() => {
    // StrictMode runs effects twice; redirect only once.
    if (started.current || token || message) return;
    started.current = true;
    void signIn();
  }, [token, message]);

  if (token) return <Navigate to="/" replace />;

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-br from-brand-dark to-brand px-6">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl p-6 text-center">
        <img
          src="/oryxops_logo_colored.webp"
          alt="OryxOps Logo"
          className="mx-auto mb-6 h-20 w-auto object-contain"
        />
        {message ? (
          <>
            <p role="alert" className="mb-5 text-sm text-gray-700">
              {message}
            </p>
            <button
              type="button"
              onClick={() => void signIn()}
              className="w-full flex items-center justify-center gap-2 rounded-full bg-gradient-to-br from-brand-dark to-brand text-white font-semibold py-3"
            >
              <RiShieldKeyholeLine className="h-5 w-5" aria-hidden="true" />
              Sign in again
            </button>
          </>
        ) : (
          <p role="status" className="text-sm text-gray-500">
            Taking you to Qatari Virtual sign-in...
          </p>
        )}
      </div>
    </div>
  );
}
