const express = require("express");
const {
  getDayView,
  getRequests,
  getBookingDetail,
  updateBooking,
  createWalkIn,
  getClients,
  getClient,
  addClientNote,
  getRoster,
  updateStaffHours,
  updateStaffSkills,
  getMenu,
  updateTreatment,
  createTreatment,
  getBlocks,
  createBlock,
  deleteBlock,
  getReports,
  getStudios,
  getAuditLog,
  createStaff,
  updateStaff,
  setShift,
  deleteShift,
  recordBookingPayment,
  refundBooking,
  listBookings,
} = require("../controllers/studioController");
const {
  getInventory,
  getItemHistory,
  adjustStock,
  transferStock,
  setPar,
  createOrder,
  receiveOrder,
  cancelOrder,
  createItem,
  updateItem,
} = require("../controllers/inventoryController");
const adminAuth = require("../middleware/adminAuth");
const { requireRole } = adminAuth;

const router = express.Router();

const anyone = requireRole("owner", "manager", "staff");
const managers = requireRole("owner", "manager");
const owners = requireRole("owner");

// Every studio-console route needs a signed-in staff account. Each controller
// then limits managers and staff to their own studio.
router.use(adminAuth);

router.get("/context", anyone, getStudios);
router.get("/day", anyone, getDayView);
router.get("/requests", anyone, getRequests);

router.get("/bookings", anyone, listBookings);
router.post("/bookings", anyone, createWalkIn);
router.get("/bookings/:ref", anyone, getBookingDetail);
router.patch("/bookings/:ref", anyone, updateBooking);
// Remaining balance taken at the studio; refunds of online payments.
router.post("/bookings/:ref/payments", anyone, recordBookingPayment);
router.post("/bookings/:ref/refund", managers, refundBooking);

router.get("/clients", anyone, getClients);
router.get("/clients/:phone", anyone, getClient);
router.post("/clients/:phone/notes", anyone, addClientNote);

router.get("/roster", anyone, getRoster);
router.post("/staff", managers, createStaff);
router.patch("/staff/:id/details", managers, updateStaff);
router.patch("/staff/:id", managers, updateStaffHours);
router.patch("/staff/:id/skills", managers, updateStaffSkills);

// One-off day assignments: who is at which studio on a given date.
router.post("/shifts", managers, setShift);
router.delete("/shifts/:id", managers, deleteShift);

// The menu and its prices are shared by all four studios.
router.get("/treatments", anyone, getMenu);
router.post("/treatments", owners, createTreatment);
router.patch("/treatments/:number", owners, updateTreatment);

router.get("/blocks", anyone, getBlocks);
router.post("/blocks", managers, createBlock);
router.delete("/blocks/:id", managers, deleteBlock);

router.get("/reports", managers, getReports);
router.get("/audit", managers, getAuditLog);

// Staff can see stock and record sales or usage; managers do the rest.
router.get("/inventory", anyone, getInventory);
router.post("/inventory/items", owners, createItem);
router.patch("/inventory/items/:id", owners, updateItem);
router.get("/inventory/:id/history", anyone, getItemHistory);
router.post("/inventory/orders/:id/receive", managers, receiveOrder);
router.delete("/inventory/orders/:id", managers, cancelOrder);
router.post("/inventory/:id/move", anyone, adjustStock);
router.post("/inventory/:id/transfer", managers, transferStock);
router.post("/inventory/:id/order", managers, createOrder);
router.patch("/inventory/:id", managers, setPar);

module.exports = router;
