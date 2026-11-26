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
  deliveryFee: number;
  total: number;
  status: string;
  fulfilment: "pickup" | "delivery";
  pickupStudio: string | null;
  pickupStudioName: string | null;
  paidAt: string | null;
  source: "stripe" | "manual";
  createdAt: string;
}
