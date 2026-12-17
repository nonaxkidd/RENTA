import { useState } from "react";
import type { SyntheticEvent } from "react";
import { Link, useNavigate } from "react-router-dom";

import api from "../services/api";
import { Button } from "../components/ui/Button";
import { Field } from "../components/ui/Field";
import { isPhMobile, isValidEmail } from "../utils/contact";
import { homeForRole } from "../utils/roles";
import { AuthNotice, AuthShell } from "./AuthShell";

function Register() {
  const navigate = useNavigate();

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [role, setRole] = useState<"tenant" | "owner">("tenant");
  const [otpCode, setOtpCode] = useState("");
  const [needsOtp, setNeedsOtp] = useState(false);

  const [message, setMessage] = useState("");
  const [messageTone, setMessageTone] = useState<"error" | "info">("error");
  const [loading, setLoading] = useState(false);

  function finishLogin(token: string, user: { role?: string }) {
    localStorage.setItem("renta_token", token);
    localStorage.setItem("renta_user", JSON.stringify(user));
    navigate(homeForRole(user.role));
  }

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();

    setMessage("");

    if (password !== confirmPassword) {
      setMessageTone("error");
      setMessage("Passwords do not match.");
      return;
    }

    if (!isValidEmail(email)) {
      setMessageTone("error");
      setMessage("Enter a valid email address.");
      return;
    }

    if (!isPhMobile(phone)) {
      setMessageTone("error");
      setMessage("Use a Philippine mobile number: 09XXXXXXXXX or +639XXXXXXXXX.");
      return;
    }

    try {
      setLoading(true);

      const response = await api.post("/auth/register", {
        firstName,
        lastName,
        email,
        phone,
        password,
        role,
      });

      if (response.data?.needsOtp) {
        setNeedsOtp(true);
        setMessageTone("info");
        setMessage(response.data.message || "Check your email for a 6-digit code.");
      }
    } catch (error: any) {
      setMessageTone("error");
      setMessage(
        error.response?.data?.message ||
          "Registration failed. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");

    try {
      setLoading(true);
      const response = await api.post("/auth/verify-otp", {
        email: email.trim(),
        code: otpCode.trim(),
      });
      finishLogin(response.data.token, response.data.user);
    } catch (error: any) {
      setMessageTone("error");
      setMessage(error.response?.data?.message || "That code could not be verified.");
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    setMessage("");
    try {
      const response = await api.post("/auth/resend-otp", { email: email.trim() });
      setMessageTone("info");
      setMessage(response.data.message || "A new code was sent.");
    } catch (error: any) {
      setMessageTone("error");
      setMessage(error.response?.data?.message || "Could not resend the code.");
    }
  }

  return (
    <AuthShell
      headline={<>A clearer way to <em>rent</em> long-term.</>}
      eyebrow={needsOtp ? "Verify your email" : "Get started"}
      title={needsOtp ? "Check your email" : "Create account"}
      lead={needsOtp ? `Enter the 6-digit code we sent to ${email.trim()}.` : "Find a place to rent, or list one you own."}
      footer={
        <>
          <p className="auth-switch">
            Already have an account?
            <Link to="/login">Sign in</Link>
          </p>
          <p className="auth-fineprint">By creating an account, you agree to use RENTA responsibly and provide accurate information.</p>
        </>
      }
    >
      {needsOtp ? (
        <form className="auth-form" onSubmit={handleVerifyOtp}>
          <Field id="otp" label="Verification code">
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
          <AuthNotice text={message} tone={messageTone} />
          <Button type="submit" busy={loading}>Verify email</Button>
          <Button type="button" tone="secondary" onClick={handleResend}>Resend code</Button>
        </form>
      ) : (
        <form className="auth-form" onSubmit={handleSubmit}>
          <div className="auth-row">
            <Field id="firstName" label="First name">
              <input id="firstName" type="text" autoComplete="given-name" placeholder="Juan" value={firstName} onChange={(event) => setFirstName(event.target.value)} required />
            </Field>
            <Field id="lastName" label="Last name">
              <input id="lastName" type="text" autoComplete="family-name" placeholder="Dela Cruz" value={lastName} onChange={(event) => setLastName(event.target.value)} required />
            </Field>
          </div>

          <Field id="email" label="Email">
            <input id="email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} placeholder="name@gmail.com" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </Field>

          <Field id="phone" label="Mobile number" hint="09XXXXXXXXX or +639XXXXXXXXX">
            <input id="phone" type="tel" autoComplete="tel" placeholder="09XXXXXXXXX" value={phone} onChange={(event) => setPhone(event.target.value)} required />
          </Field>

          <div className="auth-row">
            <Field id="password" label="Password" hint="At least 8 characters.">
              <input id="password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required />
            </Field>
            <Field id="confirmPassword" label="Confirm password">
              <input id="confirmPassword" type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={8} required />
            </Field>
          </div>

          <fieldset className="auth-roles">
            <legend>I want to</legend>
            <button type="button" className="auth-role" aria-pressed={role === "tenant"} onClick={() => setRole("tenant")}>
              <strong>Rent a place</strong>
              <span>Tenant account</span>
            </button>
            <button type="button" className="auth-role" aria-pressed={role === "owner"} onClick={() => setRole("owner")}>
              <strong>List a place</strong>
              <span>Owner or manager account</span>
            </button>
          </fieldset>

          <AuthNotice text={message} tone={messageTone} />

          <Button type="submit" busy={loading}>Create account</Button>
        </form>
      )}
    </AuthShell>
  );
}

export default Register;
