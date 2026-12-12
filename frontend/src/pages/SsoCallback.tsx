import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAppDispatch } from "../store/hooks";
import { ssoLogin } from "../store/slices/authSlice";
import { SSO_COMPLETED_KEY, SSO_PENDING_KEY } from "../lib/sso";

/** Receives the session from the backend callback in the URL fragment. */
export default function SsoCallback() {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const handled = useRef(false);

  useEffect(() => {
    // StrictMode runs effects twice; the pending marker can only be used once.
    if (handled.current) return;
    handled.current = true;

    const params = new URLSearchParams(hash.slice(1));
    const token = params.get("token");
    const pending = sessionStorage.getItem(SSO_PENDING_KEY);
    sessionStorage.removeItem(SSO_PENDING_KEY);

    if (!token || !pending) {
      navigate("/login", { replace: true });
      return;
    }
    sessionStorage.setItem(SSO_COMPLETED_KEY, String(Date.now()));
    dispatch(ssoLogin({ token, idToken: params.get("id_token") }));
    navigate("/", { replace: true });
  }, [hash, navigate, dispatch]);

  return (
    <div className="h-screen w-screen flex items-center justify-center bg-brand-dark text-white">
      <p className="text-sm">Signing you in...</p>
    </div>
  );
}
