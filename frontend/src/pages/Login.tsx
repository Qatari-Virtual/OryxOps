import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAppDispatch, useAppSelector } from "../store/hooks";
import { login, clearError } from "../store/slices/authSlice";
import SsoButton from "../components/SsoButton";
import { ssoErrorMessage } from "../lib/sso";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { loading, error, token } = useAppSelector((s) => s.auth);
  const [searchParams] = useSearchParams();
  const ssoError = ssoErrorMessage(searchParams.get("sso_error"));

  useEffect(() => {
    if (token) {
      navigate("/");
    }
  }, [token, navigate]);

  if (token) {
    return null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const result = await dispatch(login({ email, password }));
    if (login.fulfilled.match(result)) {
      navigate("/");
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-gradient-to-br from-brand-dark to-brand px-6">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl p-4 md:p-6">
        <div className="text-center mb-8">
          <img
            src="/oryxops_logo_colored.webp"
            alt="OryxOps Logo"
            className="mx-auto h-20 w-auto object-contain"
          />
        </div>

        {ssoError && (
          <div role="alert" className="mb-5 bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm">
            {ssoError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm">
              {error}
              <button
                onClick={() => dispatch(clearError())}
                className="float-right font-bold ml-2"
              >
                &times;
              </button>
            </div>
          )}

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">
              Email
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full border border-brand-border rounded-xl px-4 py-2.5 focus:border-brand focus:ring-1 focus:ring-brand/30 transition-colors"
              placeholder="pilot@qatarivirtual.com"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full border border-brand-border rounded-xl px-4 py-2.5 focus:border-brand focus:ring-1 focus:ring-brand/30 transition-colors"
              placeholder="Enter your password"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-full bg-gradient-to-br from-brand-dark to-brand text-white font-semibold py-3 hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300 disabled:opacity-50"
          >
            {loading ? "Signing in..." : "Sign In"}
          </button>
        </form>

        <SsoButton />
      </div>
      <p className="max-w-md text-center text-sm leading-relaxed text-white/80">
        <span className="font-semibold text-white">Cannot log in?</span> Use
        the same email and password combination that you use for the Crew
        Center. Otherwise, open a ticket in the Discord server.
      </p>
    </div>
  );
}
