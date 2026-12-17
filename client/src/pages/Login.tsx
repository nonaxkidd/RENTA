import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";

import api from "../services/api";
import { Button } from "../components/ui/Button";
import { Field } from "../components/ui/Field";
import { homeForRole } from "../utils/roles";
import { AuthNotice, AuthShell } from "./AuthShell";

type Mode = "login" | "verify" | "forgot" | "code" | "password";

function Login() {
  const navigate = useNavigate();

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [mode, setMode] = useState<Mode>("login");
  const [message, setMessage] = useState("");
  const [messageTone, setMessageTone] = useState<"error" | "info">("error");
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    const notice = sessionStorage.getItem("renta_login_notice");
    if (!notice) return;
    sessionStorage.removeItem("renta_login_notice");
    showInfo(notice);
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = window.setTimeout(() => setResendIn((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendIn]);

  function showInfo(text: string) {
    setMessageTone("info");
    setMessage(text);
  }

  function showError(text: string) {
    setMessageTone("error");
    setMessage(text);
  }

  function storeSession(token: string, user: { role?: string }) {
    localStorage.setItem("renta_token", token);
    localStorage.setItem("renta_user", JSON.stringify(user));
    navigate(homeForRole(user.role));
  }

  function readTypedEmail() {
    const typed = emailRef.current?.value ?? email;
    return typed.trim();
  }

  async function signIn(emailAddress: string, secret: string) {
    const submittedEmail = emailAddress.trim();
    setEmail(submittedEmail);
    if (emailRef.current) emailRef.current.value = submittedEmail;
    if (passwordRef.current) passwordRef.current.value = secret;
    try {
      setBusy(true);
      setMessage("");
      const response = await api.post("/auth/login", { email: submittedEmail, password: secret });
      storeSession(response.data.token, response.data.user);
    } catch (error: any) {
      if (error.response?.data?.needsOtp) {
        setMode("verify");
        setResendIn(60);
      }
      (error.response?.data?.needsOtp ? showInfo : showError)(error.response?.data?.message || "Unable to login");
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const emailInput = form.elements.namedItem("email");
    const passwordInput = form.elements.namedItem("password");
    const submittedEmail = emailInput instanceof HTMLInputElement ? emailInput.value : "";
    const submittedPassword = passwordInput instanceof HTMLInputElement ? passwordInput.value : "";
    await signIn(submittedEmail, submittedPassword);
  }

  async function handleVerifyOtp(event: FormEvent) {
    event.preventDefault();
    try {
      setBusy(true);
      setMessage("");
      const response = await api.post("/auth/verify-otp", { email: readTypedEmail(), code: otpCode.trim() });
      storeSession(response.data.token, response.data.user);
    } catch (error: any) {
      showError(error.response?.data?.message || "That code could not be verified.");
    } finally {
      setBusy(false);
    }
  }

  async function handleResendLoginCode() {
    if (resendIn > 0) return;
    try {
      setMessage("");
      const response = await api.post("/auth/resend-otp", { email: readTypedEmail() });
      showInfo(response.data.message || "A new code was sent.");
      setResendIn(60);
    } catch (error: any) {
      showError(error.response?.data?.message || "Couldn't resend the code.");
    }
  }

  async function handleForgot(event: FormEvent) {
    event.preventDefault();
    try {
      setBusy(true);
      setMessage("");
      const response = await api.post("/auth/forgot-password", { email: readTypedEmail() });
      showInfo(response.data.message);
      setResetToken("");
      setMode("code");
      setResendIn(60);
    } catch (error: any) {
      showError(error.response?.data?.message || "Couldn't start password reset.");
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyReset(event: FormEvent) {
    event.preventDefault();
    try {
      setBusy(true);
      setMessage("");
      const response = await api.post("/auth/verify-reset-code", { email: readTypedEmail(), code: otpCode.trim() });
      setResetToken(response.data.resetToken || "");
      setMode("password");
      showInfo(response.data.message || "Code verified. Choose a new password.");
    } catch (error: any) {
      setResetToken("");
      showError(error.response?.data?.message || "That code could not be verified.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReset(event: FormEvent) {
    event.preventDefault();
    if (!resetToken) {
      showError("Verify the reset code before choosing a new password.");
      setMode("code");
      return;
    }
    try {
      setBusy(true);
      setMessage("");
      const response = await api.post("/auth/reset-password", { resetToken, password: newPassword });
      showInfo(response.data.message);
      setMode("login");
      setOtpCode("");
      setNewPassword("");
      setResetToken("");
    } catch (error: any) {
      showError(error.response?.data?.message || "Couldn't reset the password.");
    } finally {
      setBusy(false);
    }
  }

  async function handleResendReset() {
    if (resendIn > 0) return;
    try {
      const response = await api.post("/auth/forgot-password", { email: readTypedEmail() });
      showInfo(response.data.message);
      setResendIn(60);
    } catch (error: any) {
      showError(error.response?.data?.message || "Couldn't resend the code.");
    }
  }

  const submit = mode === "verify" ? handleVerifyOtp : mode === "forgot" ? handleForgot : mode === "code" ? handleVerifyReset : mode === "password" ? handleReset : handleSubmit;
  const resetting = mode === "forgot" || mode === "code" || mode === "password";
  const resetStep = mode === "forgot" ? 0 : mode === "code" ? 1 : 2;

  function goTo(next: Mode) {
    setMode(next);
    setMessage("");
  }

  const lead = mode === "forgot"
    ? "Enter your email. If it has an account, we'll send a 6-digit code."
    : mode === "code"
      ? "Enter the 6-digit code from your email."
      : mode === "password"
        ? "Choose a new password with at least 8 characters."
        : mode === "verify"
          ? "Enter the 6-digit code we sent to your email."
          : "Sign in to see your saved listings, requests and payments.";

  const submitLabel = mode === "forgot" ? "Send code" : mode === "code" ? "Check code" : mode === "password" ? "Save password" : mode === "verify" ? "Verify" : "Sign in";

  return (
    <AuthShell
      headline={<>Find your next place. <em>Know it</em> before you go.</>}
      eyebrow={resetting ? "Password reset" : "Welcome back"}
      title={resetting ? "Reset password" : mode === "verify" ? "Check your email" : "Sign in"}
      lead={lead}
      footer={
        <>
          <p className="auth-switch">
            Don't have an account?
            <Link to="/register">Create an account</Link>
          </p>
          <p className="auth-fineprint">By continuing, you agree to use RENTA responsibly and provide accurate information.</p>
        </>
      }
    >
      {resetting && (
        <ol className="auth-steps" aria-label="Password reset steps">
          {["Email", "Code", "New password"].map((label, index) => (
            <li key={label} className={index < resetStep ? "done" : index === resetStep ? "current" : undefined} aria-current={index === resetStep ? "step" : undefined}>
              {label}
            </li>
          ))}
        </ol>
      )}

      <form className="auth-form" onSubmit={submit}>
        <Field id="email" label="Email">
          <input
            id="email"
            ref={emailRef}
            name="email"
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="you@example.com"
            onInput={(event) => setEmail(event.currentTarget.value)}
            required
          />
        </Field>

        {mode === "login" && (
          <>
            <Field id="password" label="Password">
              <input
                id="password"
                ref={passwordRef}
                name="password"
                type="password"
                autoComplete="current-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="Enter your password"
                required
              />
            </Field>
            <div className="auth-field-actions">
              <button type="button" className="auth-link" onClick={() => goTo("forgot")}>
                Forgot password?
              </button>
            </div>
          </>
        )}

        {(mode === "verify" || mode === "code") && (
          <>
            <Field id="otp" label={mode === "verify" ? "Verification code" : "Reset code"}>
              <input
                id="otp"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="6-digit code"
                maxLength={6}
                value={otpCode}
                onChange={(event) => setOtpCode(event.target.value)}
                required
              />
            </Field>
            <div className="auth-field-actions">
              <button
                type="button"
                className="auth-link"
                onClick={mode === "verify" ? handleResendLoginCode : handleResendReset}
                disabled={resendIn > 0}
              >
                {resendIn > 0 ? `Resend code in ${resendIn}s` : "Resend code"}
              </button>
            </div>
          </>
        )}

        {mode === "password" && resetToken && (
          <Field id="new-password" label="New password" hint="At least 8 characters.">
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              required
            />
          </Field>
        )}

        <AuthNotice text={message} tone={messageTone} />

        <Button type="submit" busy={busy}>{submitLabel}</Button>

        {(resetting || mode === "verify") && (
          <Button type="button" tone="secondary" onClick={() => goTo("login")}>
            Back to sign in
          </Button>
        )}
      </form>
    </AuthShell>
  );
}

export default Login;
