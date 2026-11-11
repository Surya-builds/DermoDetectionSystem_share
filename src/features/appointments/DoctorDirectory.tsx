import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import type { DoctorProfile } from '../../types';
import { 
  createRazorpayOrder, 
  verifyRazorpayPayment, 
  fetchPaymentStatus, 
  loadRazorpayScript,
  type PaymentStatusResponse
} from '../../lib/razorpay';
import { 
  Search, 
  Calendar as CalendarIcon, 
  ShieldCheck, 
  X, 
  Video,
  Lock,
  ArrowRight,
  ExternalLink,
  AlertCircle,
  CheckCircle2,
  Sparkles,
  Users
} from 'lucide-react';
import confetti from 'canvas-confetti';

const DEFAULT_TIME_SLOTS = ['09:30 AM', '10:00 AM', '11:30 AM', '02:00 PM', '04:30 PM', '06:00 PM'];

const getDoctorInitial = (name: string) => {
  const clean = name.replace(/^dr\.?\s+/i, '').trim();
  return clean ? clean.charAt(0).toUpperCase() : 'D';
};

interface MeetingModalProps {
  doctorName: string;
  meetingLink: string;
  onClose: () => void;
}

const MeetingModal: React.FC<MeetingModalProps> = ({ doctorName, meetingLink, onClose }) => {
  return (
    <div className="fixed inset-0 z-[60] bg-zinc-950/90 backdrop-blur-md flex items-center justify-center p-4">
      <div className="glass-panel p-6 rounded-2xl border border-zinc-800 max-w-md w-full space-y-4 shadow-2xl relative">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-zinc-500 hover:text-zinc-200 p-1 rounded-lg"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
            <Video className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-zinc-100">Consultation Room Active</h3>
            <p className="text-xs text-zinc-400">With {doctorName}</p>
          </div>
        </div>

        <div className="bg-zinc-900/80 p-3.5 rounded-xl border border-zinc-800 space-y-2 text-xs">
          <span className="text-[10px] font-mono uppercase text-emerald-400 flex items-center gap-1 font-semibold">
            <CheckCircle2 className="w-3.5 h-3.5" /> Razorpay Payment Verified
          </span>
          <p className="text-zinc-300">
            Your encrypted video consultation room is ready via Jitsi Meet. Both you and your doctor can connect instantly using the secure room link below.
          </p>
          <div className="bg-black/60 p-2.5 rounded-lg border border-zinc-800/80 font-mono text-[11px] text-blue-400 break-all select-all">
            {meetingLink}
          </div>
        </div>

        <div className="flex gap-2 pt-1">
          <a
            href={meetingLink}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition shadow-sm"
          >
            <Video className="w-4 h-4" /> Open Video Room <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <button
            onClick={onClose}
            className="px-4 py-3 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 rounded-xl text-xs font-medium transition border border-zinc-800"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export const DoctorDirectory: React.FC<{ onNavigate: (path: string) => void }> = ({ onNavigate }) => {
  const { user, registeredDoctors, appointments, createAppointment } = useAuth();

  const allApprovedDoctors: DoctorProfile[] = registeredDoctors.filter(
    d => d.approval_status === 'approved'
  );

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDoctor, setSelectedDoctor] = useState<DoctorProfile | null>(null);

  const [selectedDate, setSelectedDate] = useState<string>(() => new Date().toISOString().split('T')[0]);

  const [selectedTimeSlot, setSelectedTimeSlot] = useState<string>('10:00 AM');
  const [isCustomDate, setIsCustomDate] = useState<boolean>(false);
  const [customDateText, setCustomDateText] = useState<string>('');

  const [isPaying, setIsPaying] = useState<boolean>(false);
  const [paymentMessage, setPaymentMessage] = useState<{ type: 'success' | 'error' | 'warning'; text: string } | null>(null);

  // Active meeting link modal
  const [activeMeeting, setActiveMeeting] = useState<{ doctorName: string; link: string } | null>(null);

  // Server-verified payment statuses keyed by appointment ID (NO localStorage)
  const [paymentStatuses, setPaymentStatuses] = useState<Record<string, PaymentStatusResponse>>({});

  const currentDate = isCustomDate ? customDateText : selectedDate;

  // Poll server for payment statuses of all existing appointments
  const refreshPaymentStatuses = useCallback(async () => {
    if (!appointments || appointments.length === 0) return;
    const updates: Record<string, PaymentStatusResponse> = {};
    for (const appt of appointments) {
      const status = await fetchPaymentStatus(appt.id);
      updates[appt.id] = status;
    }
    setPaymentStatuses(updates);
  }, [appointments]);

  useEffect(() => {
    refreshPaymentStatuses();
  }, [refreshPaymentStatuses]);

  const filteredDoctors = allApprovedDoctors.filter(doc =>
    doc.full_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    doc.specialization.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (doc.hospital_name?.toLowerCase() || '').includes(searchTerm.toLowerCase())
  );

  const isSlotBooked = (docId: string, dateStr: string, slotStr: string): boolean => {
    return appointments.some(a => 
      (a.doctor_id === docId || a.doctor_name?.includes(docId)) &&
      a.appointment_date === dateStr &&
      a.start_time === slotStr &&
      a.status !== 'rejected' && a.status !== 'cancelled'
    );
  };

  const handleOpenBooking = (doc: DoctorProfile) => {
    setSelectedDoctor(doc);
    setPaymentMessage(null);
    const firstAvail = DEFAULT_TIME_SLOTS.find(s => !isSlotBooked(doc.id, selectedDate, s)) || DEFAULT_TIME_SLOTS[0];
    setSelectedTimeSlot(firstAvail);
  };

  const handleDateChange = (date: string) => {
    setSelectedDate(date);
    setIsCustomDate(false);
    if (selectedDoctor) {
      const firstAvail = DEFAULT_TIME_SLOTS.find(s => !isSlotBooked(selectedDoctor.id, date, s)) || DEFAULT_TIME_SLOTS[0];
      setSelectedTimeSlot(firstAvail);
    }
  };

  // Launch Official Razorpay Standard Checkout in Test Mode
  const handleProceedToRazorpay = async () => {
    if (!selectedDoctor) return;
    setPaymentMessage(null);

    if (isSlotBooked(selectedDoctor.id, currentDate, selectedTimeSlot)) {
      setPaymentMessage({
        type: 'warning',
        text: `The slot ${selectedTimeSlot} on ${currentDate} is already booked for ${selectedDoctor.full_name}. Please choose another slot.`
      });
      return;
    }

    setIsPaying(true);

    try {
      // 1. Create appointment record to obtain canonical appointment ID
      const newAppt = await createAppointment({
        doctorId: selectedDoctor.id,
        doctorName: selectedDoctor.full_name,
        specialization: selectedDoctor.specialization,
        date: currentDate,
        timeSlot: selectedTimeSlot,
        fee: selectedDoctor.consultation_fee,
        paymentId: 'pending_razorpay'
      });

      // 2. Load official Razorpay checkout.js script
      const scriptLoaded = await loadRazorpayScript();
      if (!scriptLoaded) {
        throw new Error('Failed to load Razorpay SDK from checkout.razorpay.com. Please check your internet connection.');
      }

      // 3. Request official order creation from backend FastAPI
      const order = await createRazorpayOrder(newAppt.id, selectedDoctor.id);

      // 4. Initialize Razorpay Standard Checkout
      const RazorpayConstructor = (window as unknown as { Razorpay: any }).Razorpay;
      const rzpInstance = new RazorpayConstructor({
        key: order.key_id,
        amount: order.amount,
        currency: order.currency,
        name: "Dermo Detection",
        description: `Consultation with ${selectedDoctor.full_name}`,
        order_id: order.order_id,
        prefill: {
          name: user?.email ? user.email.split('@')[0] : "Patient",
          email: user?.email || "patient@dermodetect.local",
          contact: "9876543210"
        },
        theme: {
          color: "#2563eb"
        },
        modal: {
          ondismiss: () => {
            setIsPaying(false);
            setPaymentMessage({
              type: 'warning',
              text: 'Razorpay checkout was dismissed before payment was completed.'
            });
          }
        },
        handler: async (response: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            setIsPaying(true);
            const verifyResult = await verifyRazorpayPayment({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            });

            confetti({ particleCount: 100, spread: 70 });
            setPaymentMessage({
              type: 'success',
              text: `Payment of ₹${(order.amount / 100).toFixed(0)} verified! Consultation room unlocked.`
            });

            // Update status map
            await refreshPaymentStatuses();
            setSelectedDoctor(null);

            // Pop open meeting link
            if (verifyResult.meeting_link) {
              setActiveMeeting({
                doctorName: selectedDoctor.full_name,
                link: verifyResult.meeting_link
              });
            }
          } catch (verifyErr: any) {
            setPaymentMessage({
              type: 'error',
              text: verifyErr.message || 'Signature verification failed on the server.'
            });
          } finally {
            setIsPaying(false);
          }
        }
      });

      rzpInstance.on('payment.failed', (resp: any) => {
        setIsPaying(false);
        const reason = resp.error?.description || resp.error?.reason || 'Transaction declined';
        setPaymentMessage({
          type: 'error',
          text: `Payment failed: ${reason}`
        });
      });

      rzpInstance.open();
    } catch (err: any) {
      setIsPaying(false);
      setPaymentMessage({
        type: 'error',
        text: err.message || 'Could not initiate Razorpay checkout.'
      });
    }
  };

  // Find server-paid consultations for this patient
  const paidConsultations = appointments.filter(a => {
    const status = paymentStatuses[a.id];
    return status && status.paid;
  });

  return (
    <div className="max-w-6xl mx-auto py-6 px-4 space-y-6">

      {/* Jitsi Meet Consultation Room Modal */}
      {activeMeeting && (
        <MeetingModal
          doctorName={activeMeeting.doctorName}
          meetingLink={activeMeeting.link}
          onClose={() => setActiveMeeting(null)}
        />
      )}

      {/* Header */}
      <div className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono text-zinc-500 uppercase tracking-wider block">Licensed Network</span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20 font-semibold">
              Razorpay Test Mode: no real money is charged
            </span>
          </div>
          <h1 className="text-2xl font-bold text-zinc-100 tracking-tight mt-1">Verified Doctor Directory</h1>
          <p className="text-xs text-zinc-400">Book consultations with approved dermatologists via official Razorpay test checkout.</p>
        </div>
        <button
          onClick={() => onNavigate('/patient/dashboard')}
          className="px-3 py-1.5 bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-300 rounded-xl text-xs font-medium transition shrink-0"
        >
          Back to Dashboard
        </button>
      </div>

      {/* Status banner */}
      {paymentMessage && (
        <div className={`p-4 rounded-xl border text-xs flex items-center justify-between gap-3 ${
          paymentMessage.type === 'success'
            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
            : paymentMessage.type === 'error'
            ? 'bg-red-500/10 border-red-500/30 text-red-300'
            : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
        }`}>
          <div className="flex items-center gap-2">
            {paymentMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{paymentMessage.text}</span>
          </div>
          <button
            onClick={() => setPaymentMessage(null)}
            className="text-zinc-400 hover:text-zinc-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Server-Verified Active Consultations (Live SQLite Status, surviving refresh) */}
      {paidConsultations.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-xs font-semibold text-emerald-400 uppercase font-mono flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" /> Server-Verified Active Consultations (Razorpay Paid)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {paidConsultations.map((appt) => {
              const status = paymentStatuses[appt.id];
              return (
                <div key={appt.id} className="glass-panel p-4 rounded-xl border border-emerald-500/30 flex items-center justify-between gap-3">
                  <div className="text-xs space-y-0.5">
                    <div className="font-bold text-zinc-100">{appt.doctor_name}</div>
                    <div className="text-zinc-400 text-[11px]">{appt.appointment_date} at {appt.start_time}</div>
                    <div className="text-[10px] text-zinc-500 font-mono">
                      Order: {status?.order_id} · ₹{status?.amount_inr}
                    </div>
                  </div>
                  {status?.meeting_link && (
                    <button
                      onClick={() => setActiveMeeting({ doctorName: appt.doctor_name || 'Doctor', link: status.meeting_link! })}
                      className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold transition shadow-sm animate-pulse shrink-0"
                    >
                      <Video className="w-3.5 h-3.5" /> Call Doctor
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Search Bar */}
      <div className="relative">
        <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-3" />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search by doctor name, specialization, or hospital..."
          className="w-full pl-10 pr-4 py-2.5 bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs rounded-xl focus:outline-none focus:border-blue-500 transition"
        />
      </div>

      {/* Doctors Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredDoctors.length === 0 ? (
          <div className="col-span-3 text-center py-12 glass-panel rounded-2xl border border-zinc-800 space-y-2">
            <Users className="w-8 h-8 text-zinc-600 mx-auto" />
            <h3 className="text-sm font-semibold text-zinc-300">No Verified Doctors in Directory</h3>
            <p className="text-xs text-zinc-500 max-w-sm mx-auto">
              Newly registered doctors will appear here automatically once approved by an administrator in the compliance verification queue.
            </p>
          </div>
        ) : (
          filteredDoctors.map((doc) => {
            // Check if patient has a server-verified paid call with this doctor
            const paidAppt = appointments.find(a => 
              (a.doctor_id === doc.id || a.doctor_name === doc.full_name) &&
              paymentStatuses[a.id]?.paid === true
            );
            const hasServerPaidCall = !!paidAppt;
            const meetingLink = paidAppt ? paymentStatuses[paidAppt.id]?.meeting_link : null;

            return (
              <div key={doc.id} className="glass-panel p-5 rounded-2xl border border-zinc-800/80 hover:border-zinc-700 transition flex flex-col justify-between space-y-4 group">

                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-blue-400 font-bold text-base shrink-0">
                      {getDoctorInitial(doc.full_name)}
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-zinc-100 group-hover:text-blue-400 transition">{doc.full_name}</h3>
                      <span className="text-[11px] text-zinc-400">{doc.specialization}</span>
                    </div>
                  </div>


                  <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">{doc.bio}</p>

                  <div className="space-y-1 text-xs text-zinc-500 border-t border-zinc-800/60 pt-3">
                    <div className="flex justify-between">
                      <span>Hospital</span>
                      <strong className="text-zinc-300 text-right">{doc.hospital_name}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Experience</span>
                      <strong className="text-zinc-300">{doc.years_experience} yrs</strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Consultation Fee</span>
                      <strong className="text-blue-400 font-mono">₹{doc.consultation_fee}</strong>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 text-[10px] text-emerald-400 font-mono">
                    <ShieldCheck className="w-3.5 h-3.5" /> License Approved by Admin
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={() => handleOpenBooking(doc)}
                    className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-medium transition shadow-sm flex items-center justify-center gap-1.5"
                  >
                    <CalendarIcon className="w-3.5 h-3.5" /> Book Appointment
                  </button>

                  <button
                    onClick={() => {
                      if (hasServerPaidCall && meetingLink) {
                        setActiveMeeting({ doctorName: doc.full_name, link: meetingLink });
                      }
                    }}
                    disabled={!hasServerPaidCall}
                    title={hasServerPaidCall ? 'Call Doctor via Jitsi Meet' : 'Complete Razorpay payment to unlock call'}
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center transition ${
                      hasServerPaidCall
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500 shadow-sm animate-pulse cursor-pointer'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-600 cursor-not-allowed'
                    }`}
                  >
                    {hasServerPaidCall ? <Video className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                  </button>
                </div>

              </div>
            );
          })
        )}
      </div>

      {/* Appointment Slot Picker & Razorpay Test Checkout Modal */}
      {selectedDoctor && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md overflow-y-auto flex items-center justify-center p-4 py-8">
          <div className="glass-panel p-6 rounded-2xl border border-zinc-800 max-w-md w-full space-y-5 relative shadow-2xl my-auto">

            <button
              onClick={() => {
                if (!isPaying) setSelectedDoctor(null);
              }}
              disabled={isPaying}
              className="absolute top-4 right-4 text-zinc-500 hover:text-zinc-200 p-1 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20 font-semibold">
                  Razorpay Test Mode: no real money is charged
                </span>
              </div>
              <h3 className="text-lg font-bold text-zinc-100">Schedule Consultation</h3>
              <p className="text-xs text-zinc-400">
                With {selectedDoctor.full_name} · Fee: <strong className="text-blue-400 font-mono">₹{selectedDoctor.consultation_fee}</strong>
              </p>
            </div>

            {/* Date Selection */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-zinc-300">Select Date</label>
              <div className="grid grid-cols-3 gap-2">
                {['2026-09-10', '2026-09-11', '2026-09-12'].map((d) => (
                  <button
                    key={d}
                    onClick={() => handleDateChange(d)}
                    className={`py-2 rounded-xl border text-xs font-mono transition ${
                      selectedDate === d && !isCustomDate
                        ? 'bg-blue-600 border-blue-500 text-white'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {d.slice(5)}
                  </button>
                ))}
              </div>
              <button
                onClick={() => setIsCustomDate(!isCustomDate)}
                className="text-xs text-blue-400 hover:underline"
              >
                Need a specific custom date?
              </button>
              {isCustomDate && (
                <input
                  type="date"
                  value={customDateText}
                  onChange={(e) => {
                    setCustomDateText(e.target.value);
                    if (selectedDoctor) {
                      const firstAvail = DEFAULT_TIME_SLOTS.find(s => !isSlotBooked(selectedDoctor.id, e.target.value, s)) || DEFAULT_TIME_SLOTS[0];
                      setSelectedTimeSlot(firstAvail);
                    }
                  }}
                  className="w-full bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs rounded-xl p-2.5 mt-1"
                />
              )}
            </div>

            {/* Time Slot Picker */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-zinc-300">Select Available Time Slot</label>
              <div className="grid grid-cols-3 gap-2">
                {DEFAULT_TIME_SLOTS.map((slot) => {
                  const booked = isSlotBooked(selectedDoctor.id, currentDate, slot);
                  const isSelected = selectedTimeSlot === slot;
                  return (
                    <button
                      key={slot}
                      disabled={booked || isPaying}
                      onClick={() => !booked && setSelectedTimeSlot(slot)}
                      className={`py-2.5 rounded-xl border text-xs font-mono transition relative ${
                        booked
                          ? 'bg-zinc-900/40 border-zinc-800/40 text-zinc-600 line-through cursor-not-allowed'
                          : isSelected
                          ? 'bg-blue-600 border-blue-500 text-white shadow-md'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {slot}
                      {booked && <span className="block text-[9px] text-red-400/80 no-underline font-sans font-semibold">Booked</span>}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Price Breakdown */}
            <div className="bg-zinc-900/60 p-3.5 rounded-xl border border-zinc-800 space-y-1.5 text-xs">
              <div className="flex justify-between text-zinc-400">
                <span>Verified Doctor Fee</span>
                <span className="font-mono text-zinc-200">₹{selectedDoctor.consultation_fee}</span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Payment Mode</span>
                <span className="font-mono text-blue-400">Razorpay Test Checkout</span>
              </div>
              <div className="flex justify-between border-t border-zinc-800 pt-1.5 text-zinc-100 font-bold">
                <span>Total Amount</span>
                <span className="text-emerald-400 font-mono text-sm">₹{selectedDoctor.consultation_fee}</span>
              </div>
            </div>

            <button
              onClick={handleProceedToRazorpay}
              disabled={isPaying || isSlotBooked(selectedDoctor.id, currentDate, selectedTimeSlot)}
              className="w-full py-3 bg-blue-600 hover:bg-blue-500 disabled:bg-zinc-800 disabled:text-zinc-500 disabled:cursor-not-allowed text-white font-medium rounded-xl text-xs uppercase tracking-wider transition shadow-sm flex items-center justify-center gap-2"
            >
              {isPaying ? (
                <><Sparkles className="w-4 h-4 animate-spin" /> Launching Razorpay Checkout...</>
              ) : (
                <>Pay ₹{selectedDoctor.consultation_fee} via Razorpay <ArrowRight className="w-4 h-4" /></>
              )}
            </button>
          </div>
        </div>
      )}

    </div>
  );
};
