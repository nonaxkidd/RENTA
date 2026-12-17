import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import api from "../services/api";
import { StatusBadge } from "../components/ui/Badge";
import "./tenant/tenantViews.css";
import "./MockPayment.css";

function MockPayment() {
  const { paymentId } = useParams();
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState(0);
  const [status, setStatus] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    api.get(`/payments/mock/${paymentId}`)
      .then((response) => {
        setTitle(response.data.payment.title);
        setAmount(response.data.payment.amount);
        setStatus(response.data.payment.status);
      })
      .catch((error) => setMessage(error.response?.data?.message || "Couldn't open this payment."))
      .finally(() => setLoaded(true));
  }, [paymentId]);

  async function pay() {
    setBusy(true);
    setMessage("");
    try {
      await api.post(`/payments/mock/${paymentId}/pay`);
      setStatus("paid");
      setMessage("Payment confirmed. The listing is now reserved.");
    } catch (error: any) {
      setMessage(error.response?.data?.message || "Payment could not be confirmed.");
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    setBusy(true);
    try {
      await api.post(`/payments/mock/${paymentId}/cancel`);
      navigate("/tenant");
    } catch (error: any) {
      setMessage(error.response?.data?.message || "Couldn't cancel this payment.");
      setBusy(false);
    }
  }

  const failedToLoad = loaded && !status;

  return (
    <div className="pay-page">
      <header className="pay-bar">
        <Link to="/tenant" className="pay-logo" aria-label="RENTA tenant home">
          <span className="pay-logo-mark">R.</span>
          <span>RENTA</span>
        </Link>
        <span className="pay-sandbox">Test payment · no real money moves</span>
      </header>

      <main className="pay-main">
        <section className="pay-card" aria-busy={!loaded}>
          <p className="pay-eyebrow">Down payment</p>

          {!loaded ? (
            <div className="pay-skeleton" aria-label="Loading payment">
              <div />
              <div />
              <div />
            </div>
          ) : failedToLoad ? (
            <>
              <h1>We couldn't open this payment</h1>
              <p className="pay-message error" role="alert">{message}</p>
              <Link to="/tenant" className="tnv-button">Back to my account</Link>
            </>
          ) : (
            <>
              <div className="pay-head">
                <h1>{title || "Listing"}</h1>
                <StatusBadge kind="payment" status={status} />
              </div>
              <p className="pay-amount">₱{amount.toLocaleString("en-PH")}</p>
              <p className="pay-note">
                {status === "pending"
                  ? "Paying confirms your reservation. The owner already accepted your request."
                  : status === "paid"
                    ? "This down payment is paid and your reservation is confirmed."
                    : "This payment can no longer be completed."}
              </p>
              {message && (
                <p className={status === "paid" ? "pay-message ok" : "pay-message error"} role={status === "paid" ? "status" : "alert"}>
                  {message}
                </p>
              )}
              {status === "pending" && (
                <div className="pay-actions">
                  <button type="button" className="tnv-button" disabled={busy} onClick={pay}>
                    {busy ? "Working…" : `Pay ₱${amount.toLocaleString("en-PH")}`}
                  </button>
                  <button type="button" className="tnv-button secondary" disabled={busy} onClick={cancel}>
                    Cancel payment
                  </button>
                </div>
              )}
              <Link to="/tenant" className="pay-back">← Back to my account</Link>
            </>
          )}
        </section>
      </main>
    </div>
  );
}

export default MockPayment;
