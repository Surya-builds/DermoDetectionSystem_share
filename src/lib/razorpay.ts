/**
 * lib/razorpay.ts — Official Razorpay checkout loader and backend API client.
 * Key Secret never appears in frontend code, logs or git.
 */

const BASE_URL = 'http://localhost:8000';

export interface CreateOrderResponse {
  order_id: string;
  amount: number; // in paise
  currency: string;
  key_id: string;
}

export interface VerifyPaymentResponse {
  verified: boolean;
  status: string;
  order_id: string;
  payment_id: string;
  appointment_id: string;
  meeting_link: string;
}

export interface PaymentStatusResponse {
  paid: boolean;
  status: 'created' | 'paid' | 'failed' | 'unpaid';
  appointment_id: string;
  order_id?: string;
  amount_inr?: number;
  payment_id?: string;
  meeting_link: string | null;
  created_at?: string;
  updated_at?: string;
}

/**
 * Dynamically loads Razorpay Standard Checkout SDK from checkout.razorpay.com.
 */
export function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && (window as unknown as { Razorpay?: unknown }).Razorpay) {
      return resolve(true);
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

/**
 * Calls backend to create a real Razorpay order.
 * Fee is resolved strictly on the server from the doctor registry.
 */
export async function createRazorpayOrder(
  appointmentId: string,
  doctorId: string
): Promise<CreateOrderResponse> {
  const response = await fetch(`${BASE_URL}/payments/create-order`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      appointment_id: appointmentId,
      doctor_id: doctorId,
    }),
  });

  if (!response.ok) {
    let detail = `Error creating payment order (${response.status})`;
    try {
      const err = await response.json();
      detail = err.detail || detail;
    } catch { /* ignore */ }
    throw new Error(detail);
  }

  return response.json();
}

/**
 * Sends HMAC signature from Razorpay modal to backend for validation.
 */
export async function verifyRazorpayPayment(payload: {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}): Promise<VerifyPaymentResponse> {
  const response = await fetch(`${BASE_URL}/payments/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    let detail = `Payment verification failed (${response.status})`;
    try {
      const err = await response.json();
      detail = err.detail || detail;
    } catch { /* ignore */ }
    throw new Error(detail);
  }

  return response.json();
}

/**
 * Queries real payment status and meeting link directly from the backend SQLite DB.
 * Never relies on client-side localStorage flags.
 */
export async function fetchPaymentStatus(
  appointmentId: string
): Promise<PaymentStatusResponse> {
  try {
    const response = await fetch(`${BASE_URL}/payments/status/${appointmentId}`);
    if (!response.ok) {
      return { paid: false, status: 'unpaid', appointment_id: appointmentId, meeting_link: null };
    }
    return response.json();
  } catch {
    return { paid: false, status: 'unpaid', appointment_id: appointmentId, meeting_link: null };
  }
}
