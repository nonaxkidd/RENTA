import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "../services/api";
import { apiErrorMessage } from "../lib/apiError";
import { homeForRole, refreshCurrentUser, useStoredUser } from "../lib/auth";

export default function ChangePasswordRequired() {
  const navigate = useNavigate();
  const user = useStoredUser();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const required = Boolean(user?.mustChangePassword);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setSuccess("");
    if (newPassword !== confirmPassword) { setError("The new passwords do not match."); return; }
    if (newPassword.length < 8 || newPassword.length > 72) { setError("Use a password between 8 and 72 characters. Your account's password policy may require more."); return; }
    setBusy(true);
    try {
      await api.patch("/auth/password", { currentPassword, newPassword });
      await refreshCurrentUser();
      setSuccess("Your password has been updated.");
      navigate(homeForRole(user?.role), { replace: true });
    } catch (err) { setError(apiErrorMessage(err, "Your password could not be changed.")); }
    finally { setBusy(false); }
  }
  return <main className="rset-password-page">
    <div className="rset-password-panel">
      <Link to={homeForRole(user?.role)} className="rset-password-brand"><span>R.</span> RENTA</Link>
      <p className="sw-page-header__eyebrow">ACCOUNT SECURITY</p>
      <h1>{required ? "Create a new password" : "Change your password"}</h1>
      <p className="rset-password-intro">{required ? "Your administrator requires you to choose a new password before continuing." : "Enter your current password, then choose a new password for your account."}</p>
      <form onSubmit={(event) => void submit(event)} className="rset-password-form">
        <label className="sw-field"><span className="sw-field__label">Current password</span><input className="sw-input" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /></label>
        <label className="sw-field"><span className="sw-field__label">New password</span><input className="sw-input" type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} minLength={8} maxLength={72} required /><span className="sw-field__hint">Use at least 8 characters, including letters and numbers.</span></label>
        <label className="sw-field"><span className="sw-field__label">Confirm new password</span><input className="sw-input" type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} maxLength={72} required /></label>
        {error ? <p className="rset-error" role="alert">{error}</p> : null}
        {success ? <p className="rset-notice" role="status">{success}</p> : null}
        <button type="submit" className="sw-btn sw-btn--primary" disabled={busy}>{busy ? "Updating…" : "Update password"}</button>
      </form>
      {!required ? <button type="button" className="rset-password-back" onClick={() => navigate(-1)}>Back to settings</button> : null}
    </div>
  </main>;
}
