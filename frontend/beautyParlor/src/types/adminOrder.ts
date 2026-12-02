export interface AdminOrderItem {
  id?: number;
  name: string;
  qty: number;
  price: number;
}

export interface AdminCustomer {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  address: string;
  city: string;
  postcode: string;
  notes?: string;
}

export interface DeliveryAddress {
  street: string;
  unit: string;
  suburb: string;
  state: string;
  postcode: string;
  country: string;
  instructions: string;
}

export interface OrderHistoryEntry {
  status: string;
  note: string;
  actor: string;
  customerNotified: boolean;
  at: string;
}

export interface AdminOrder {
  id: number;
  orderNumber: string;
  customer: AdminCustomer;
  deliveryAddress: DeliveryAddress | null;
  items: AdminOrderItem[];
  subtotal: number;
  discountCode: string | null;
  discountAmount: number;
  deliveryFee: number;
  total: number;
  gstAmount: number;
  gstRegistered: boolean;
  status: string;
  /** unpaid | paid | failed | partially_refunded | refunded — set by Stripe. */
  paymentStatus: string;
  amountRefunded: number;
  stripePaymentIntent: string | null;
  stockShortfall: { item: string; missing: number; studio: string }[] | null;
  stockDeductedAt: string | null;
  stockRestoredAt: string | null;
  invoiceUrl: string | null;
  fulfilment: "pickup" | "delivery";
  shippingMethod: "standard" | "express" | "pickup";
  shippingEta: string;
  pickupStudio: string | null;
  pickupStudioName: string | null;
  fulfilStudioName: string | null;
  courier: string;
  trackingNumber: string;
  trackingUrl: string;
  shippedAt: string | null;
  deliveredAt: string | null;
  paidAt: string | null;
  adminNotes: string;
  history: OrderHistoryEntry[];
  source: "stripe" | "manual";
  createdAt: string;
}
