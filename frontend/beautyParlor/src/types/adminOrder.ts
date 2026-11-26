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

export interface AdminOrder {
  id: number;
  orderNumber: string;
  customer: AdminCustomer;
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
  invoiceUrl: string | null;
  fulfilment: "pickup" | "delivery";
  pickupStudio: string | null;
  pickupStudioName: string | null;
  paidAt: string | null;
  source: "stripe" | "manual";
  createdAt: string;
}
