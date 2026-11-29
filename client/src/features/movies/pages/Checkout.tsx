import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { CreditCard, ShieldCheck, Ticket, ChevronLeft, Lock, CheckCircle2, Loader2, AlertCircle, Smartphone, Banknote } from 'lucide-react';
import { useBookingStore } from '../../../store/bookingStore.js';
import { useBookingSession } from '../../../providers/BookingSessionProvider.js';
import { bookingsApi } from '../../../services/api/index.js';
import { SEO } from '../../../components/common/SEO.js';
import { useSeatPaymentFlow } from '../../../hooks/usePaymentFlow.js';
import { usePaymentMethodForm } from '../../../hooks/usePaymentMethodForm.js';
import { computeCheckoutTotals } from '../../../utils/checkoutTotals.js';
import { Button, Field, IconButton, Input, SegmentedControl } from '../../../components/ui/index.js';

const PAYMENT_METHODS = [
  { value: 'card' as const, icon: <CreditCard size={14} />, label: 'Card' },
  { value: 'upi' as const, icon: <Smartphone size={14} />, label: 'UPI' },
  { value: 'netbanking' as const, icon: <Banknote size={14} />, label: 'Net banking' },
];

export const Checkout = () => {
  const navigate = useNavigate();
  const { selectedSeats, currentShowtimeId, activeReservationIds, clearSelection } = useBookingStore();
  const { showtime, setShowtime } = useBookingSession();

  const form = usePaymentMethodForm();

  const { subtotal: totalPrice, convenienceFee, gst, total: finalTotal } = computeCheckoutTotals(selectedSeats.map((s) => s.price));

  const { paymentStep, errorMessage, startPayment, reset } = useSeatPaymentFlow({
    amount: finalTotal,
    currency: 'INR',
    reservationIds: activeReservationIds,
    onSuccess: (transactionId) => {
      setTimeout(() => {
        clearSelection();
        navigate('/success', {
          state: {
            movie: showtime.movieId.title,
            theatre: showtime.theatreId.name,
            seats: selectedSeats.map((s) => s.id),
            total: finalTotal,
            transactionId,
          },
        });
      }, 1800);
    },
  });

  useEffect(() => {
    if (paymentStep !== 'review') return;
    if (!currentShowtimeId || selectedSeats.length === 0) {
      navigate('/');
      return;
    }

    if (!showtime) {
      bookingsApi.getShowtimeDetails(currentShowtimeId).then((res) => {
        setShowtime(res.showtime);
      });
    }
  }, [currentShowtimeId, selectedSeats, navigate, paymentStep, showtime, setShowtime]);

  const canPay = form.isValid;

  const handlePayment = () => {
    if (!canPay) return;
    void startPayment(form.buildPaymentMethod());
  };

  const selectedMethod = form.method;
  const setSelectedMethod = form.setMethod;
  const { cardNumber, cardExpiry, cardCvc, cardName, upiId } = form;
  const setCardNumber = form.setCardNumber;
  const setCardExpiry = form.setCardExpiry;
  const setCardCvc = form.setCardCvc;
  const setCardName = form.setCardName;
  const setUpiId = form.setUpiId;

  if (!showtime)
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex items-center gap-3">
          <Loader2 size={20} className="animate-spin text-primary" />
          <span className="font-medium text-ink text-sm">Loading checkout…</span>
        </div>
      </div>
    );

  return (
    <div className="min-h-screen bg-background py-8 px-4">
      <SEO title="Checkout" description="Complete your booking and secure your seats." />
      <div className="max-w-5xl mx-auto">
        <div className="flex items-center gap-4 mb-8">
          <IconButton label="Go back" variant="secondary" onClick={() => navigate(-1)}>
            <ChevronLeft size={18} />
          </IconButton>
          <div>
            <h1 className="text-2xl font-semibold text-ink">Checkout</h1>
            <p className="text-xs font-medium text-muted">Payment</p>
          </div>
          <div className="ml-auto flex items-center gap-2 px-3 py-1.5 bg-emerald-500/10 border border-emerald-500/20 rounded-ui">
            <Lock size={12} className="text-emerald-500" />
            <span className="text-xs font-medium text-emerald-500">Secure</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5 space-y-5">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-surface border border-line rounded-card p-6 space-y-6"
            >
              <div className="flex gap-4">
                <div className="w-20 aspect-[2/3] rounded-ui overflow-hidden border border-line flex-shrink-0 bg-surface-2">
                  <img src={showtime.movieId.posterUrl} className="w-full h-full object-cover" alt="" />
                </div>
                <div className="space-y-1.5 min-w-0">
                  <h2 className="text-lg font-bold text-ink leading-tight truncate">{showtime.movieId.title}</h2>
                  <p className="text-xs font-medium text-primary truncate">
                    {showtime.theatreId.name} · {showtime.screenId.name}
                  </p>
                  <p className="text-xs font-medium text-muted">
                    {new Date(showtime.startTime).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} ·{' '}
                    {new Date(showtime.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </p>
                  <div className="flex items-center gap-1.5 pt-1">
                    <Ticket size={12} className="text-primary" />
                    <span className="text-xs font-medium text-primary">
                      {selectedSeats.length} {selectedSeats.length === 1 ? 'ticket' : 'tickets'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-surface border border-line rounded-ui p-4">
                <p className="text-xs font-medium text-muted mb-2">Selected seats</p>
                <div className="flex flex-wrap gap-1.5">
                  {selectedSeats.map((s) => (
                    <span
                      key={s.id}
                      className="px-2.5 py-1 bg-primary/10 border border-primary/20 rounded-ui text-xs font-medium text-primary"
                    >
                      {s.id}
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-3 pt-4 border-t border-line">
                <div className="flex justify-between text-sm">
                  <span className="text-muted font-bold">Ticket price</span>
                  <span className="text-ink font-bold">₹{totalPrice}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted font-bold">Convenience fee</span>
                  <span className="text-ink font-bold">₹{convenienceFee}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted font-bold">GST (18%)</span>
                  <span className="text-ink font-bold">₹{gst}</span>
                </div>
                <div className="flex justify-between items-end pt-3 border-t border-line">
                  <span className="text-sm font-bold text-ink">Total</span>
                  <span className="text-2xl font-bold text-ink">₹{finalTotal}</span>
                </div>
              </div>
            </motion.div>

            <div className="flex items-center gap-3 p-4 bg-primary/5 border border-primary/10 rounded-ui">
              <ShieldCheck size={18} className="text-primary flex-shrink-0" />
              <p className="text-xs font-medium text-primary/80 leading-relaxed">
                Your payment is secure. We don't store your card details.
              </p>
            </div>
          </div>

          <div className="lg:col-span-7">
            <AnimatePresence mode="wait">
              {paymentStep === 'review' && (
                <motion.div
                  key="review"
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -16 }}
                  className="space-y-5"
                >
                  <SegmentedControl
                    label="Payment method"
                    className="w-full"
                    value={selectedMethod}
                    options={PAYMENT_METHODS}
                    onChange={setSelectedMethod}
                  />

                  {selectedMethod === 'card' && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="bg-surface border border-line rounded-card p-6 space-y-5"
                    >
                      <Field label="Name on card">
                        <Input
                          type="text"
                          value={cardName}
                          onChange={(e) => setCardName(e.target.value)}
                          placeholder="John Doe"
                        />
                      </Field>

                      <Field label="Card number">
                        <div className="relative">
                          <Input
                            type="text"
                            value={cardNumber}
                            onChange={(e) => setCardNumber(e.target.value)}
                            placeholder="4242 4242 4242 4242"
                            maxLength={19}
                            className="pr-24"
                          />
                          <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                            <div className="px-1.5 py-0.5 bg-surface-2 rounded text-xs font-medium text-muted italic">VISA</div>
                            <div className="px-1.5 py-0.5 bg-surface-2 rounded text-xs font-medium text-muted">MC</div>
                          </div>
                        </div>
                      </Field>

                      <div className="grid grid-cols-2 gap-4">
                        <Field label="Expiry">
                          <Input
                            type="text"
                            value={cardExpiry}
                            onChange={(e) => setCardExpiry(e.target.value)}
                            placeholder="MM/YY"
                            maxLength={5}
                          />
                        </Field>
                        <Field label="CVC">
                          <Input
                            type="text"
                            value={cardCvc}
                            onChange={(e) => setCardCvc(e.target.value)}
                            placeholder="123"
                            maxLength={4}
                          />
                        </Field>
                      </div>

                      <p className="text-xs text-muted">
                        Use test card: 4242 4242 4242 4242, any future expiry, any 3-digit CVC
                      </p>
                    </motion.div>
                  )}

                  {selectedMethod === 'upi' && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="bg-surface border border-line rounded-card p-6 space-y-5"
                    >
                      <Field label="UPI ID" hint="Enter any valid-looking UPI ID, for example test@upi.">
                        <Input
                          type="text"
                          value={upiId}
                          onChange={(e) => setUpiId(e.target.value)}
                          placeholder="yourname@upi"
                        />
                      </Field>
                    </motion.div>
                  )}

                  {selectedMethod === 'netbanking' && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="bg-surface border border-line rounded-card p-6"
                    >
                      <p className="text-xs font-medium text-muted mb-4">Choose your bank</p>
                      <div className="grid grid-cols-2 gap-3">
                        {['HDFC Bank', 'ICICI Bank', 'SBI', 'Axis Bank'].map((bank) => (
                          <button
                            key={bank}
                            className="p-4 bg-surface border border-line rounded-ui text-sm font-bold text-muted hover:text-ink hover:border-primary/30 hover:bg-primary/5 transition-all text-left"
                          >
                            {bank}
                          </button>
                        ))}
                      </div>
                      <p className="text-xs text-muted font-bold mt-4">Net banking is simulated — select any bank to proceed</p>
                    </motion.div>
                  )}

                  <Button size="lg" block onClick={handlePayment} disabled={!canPay}>
                    <Lock size={14} />
                    Pay ₹{finalTotal}
                  </Button>
                </motion.div>
              )}

              {paymentStep === 'processing' && (
                <motion.div
                  key="processing"
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="bg-surface border border-line rounded-card p-12 flex flex-col items-center justify-center text-center"
                >
                  <div className="w-16 h-16 rounded-card bg-primary/10 flex items-center justify-center mb-6">
                    <Loader2 size={28} className="animate-spin text-primary" />
                  </div>
                  <h3 className="text-xl font-bold text-ink mb-2">Processing your payment</h3>
                  <p className="text-sm text-muted font-bold">Please keep this page open.</p>
                  <div className="mt-6 flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-primary animate-bounce" style={{ animationDelay: '0ms' }} />
                    <div className="w-2 h-2 rounded-full bg-primary animate-bounce" style={{ animationDelay: '150ms' }} />
                    <div className="w-2 h-2 rounded-full bg-primary animate-bounce" style={{ animationDelay: '300ms' }} />
                  </div>
                </motion.div>
              )}

              {paymentStep === 'success' && (
                <motion.div
                  key="success"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="bg-emerald-500/5 border border-emerald-500/20 rounded-card p-12 flex flex-col items-center justify-center text-center"
                >
                  <motion.div
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ type: 'spring', damping: 10, stiffness: 150 }}
                    className="w-16 h-16 rounded-full bg-emerald-500 flex items-center justify-center mb-6 shadow-lg shadow-emerald-500/30"
                  >
                    <CheckCircle2 size={28} className="text-ink" />
                  </motion.div>
                  <h3 className="text-xl font-bold text-ink mb-2">Payment received</h3>
                  <p className="text-sm text-emerald-400 font-bold">Getting your tickets ready…</p>
                </motion.div>
              )}

              {paymentStep === 'error' && (
                <motion.div
                  key="error"
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="bg-red-500/5 border border-red-500/20 rounded-card p-12 flex flex-col items-center justify-center text-center"
                >
                  <div className="w-16 h-16 rounded-card bg-red-500/10 flex items-center justify-center mb-6">
                    <AlertCircle size={28} className="text-red-500" />
                  </div>
                  <h3 className="text-xl font-bold text-ink mb-2">Payment didn’t go through</h3>
                  <p className="text-sm text-red-400 font-bold mb-6">{errorMessage}</p>
                  <Button variant="secondary" onClick={reset}>Try again</Button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
};
