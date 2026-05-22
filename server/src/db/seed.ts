import { PrismaClient } from "@prisma/client";
import {
  ShipmentStatus,
  VehicleStatus,
  RefundStatus,
} from "@logistics/shared";

const prisma = new PrismaClient();

// All coords are San Francisco Bay Area — keeps map demos focused.
const SF = { lat: 37.7749, lng: -122.4194 };
const OAK = { lat: 37.8044, lng: -122.2712 };
const SJ = { lat: 37.3382, lng: -121.8863 };
const BERK = { lat: 37.8715, lng: -122.273 };
const PA = { lat: 37.4419, lng: -122.143 };

function hoursFromNow(h: number): Date {
  return new Date(Date.now() + h * 60 * 60 * 1000);
}

async function main() {
  // Idempotent-ish: wipe and re-seed. Safe because we're in dev.
  await prisma.payment.deleteMany();
  await prisma.approval.deleteMany();
  await prisma.decision.deleteMany();
  await prisma.incident.deleteMany();
  await prisma.shipment.deleteMany();
  await prisma.vehicle.deleteMany();
  await prisma.customer.deleteMany();

  const customers = await Promise.all([
    // All phones use Twilio's "valid" magic number so test credentials accept the request.
    // See https://www.twilio.com/docs/iam/test-credentials
    prisma.customer.create({
      data: { name: "Ava Chen", phone: "+15005550006", email: "ava@example.com", isVip: true },
    }),
    prisma.customer.create({
      data: { name: "Ben Patel", phone: "+15005550006", email: "ben@example.com", isVip: false },
    }),
    prisma.customer.create({
      data: { name: "Cleo Park", phone: "+15005550006", email: "cleo@example.com", isVip: true },
    }),
    prisma.customer.create({
      data: { name: "Dan Reyes", phone: "+15005550006", email: "dan@example.com", isVip: false },
    }),
    prisma.customer.create({
      data: { name: "Eli Novak", phone: "+15005550006", email: "eli@example.com", isVip: false },
    }),
    prisma.customer.create({
      data: { name: "Fey Okafor", phone: "+15005550006", email: "fey@example.com", isVip: false },
    }),
  ]);

  const vehicles = await Promise.all([
    prisma.vehicle.create({
      data: { label: "Truck-101", status: VehicleStatus.Idle, currentLat: SF.lat, currentLng: SF.lng },
    }),
    prisma.vehicle.create({
      data: { label: "Truck-102", status: VehicleStatus.Idle, currentLat: OAK.lat, currentLng: OAK.lng },
    }),
    prisma.vehicle.create({
      data: { label: "Van-201", status: VehicleStatus.Idle, currentLat: BERK.lat, currentLng: BERK.lng },
    }),
    prisma.vehicle.create({
      data: { label: "Van-202", status: VehicleStatus.Idle, currentLat: SJ.lat, currentLng: SJ.lng },
    }),
  ]);

  type Shipment = {
    customerIdx: number;
    vehicleIdx: number;
    origin: { lat: number; lng: number };
    dest: { lat: number; lng: number };
    slaHours: number;
    status: (typeof ShipmentStatus)[keyof typeof ShipmentStatus];
  };

  const shipments: Shipment[] = [
    // VIP, tight SLA — good demo target for "VIP + high risk"
    { customerIdx: 0, vehicleIdx: 0, origin: SF, dest: SJ, slaHours: 2, status: ShipmentStatus.Enroute },
    // VIP, comfortable SLA
    { customerIdx: 2, vehicleIdx: 1, origin: OAK, dest: PA, slaHours: 6, status: ShipmentStatus.Enroute },
    // Non-VIP, already late (negative hours) — fires SLA-violation rule on first tick
    { customerIdx: 1, vehicleIdx: 2, origin: BERK, dest: SF, slaHours: -1, status: ShipmentStatus.Enroute },
    // Non-VIP, tight
    { customerIdx: 3, vehicleIdx: 3, origin: SJ, dest: OAK, slaHours: 3, status: ShipmentStatus.Enroute },
    // Created but not yet out for delivery
    { customerIdx: 4, vehicleIdx: 0, origin: SF, dest: PA, slaHours: 5, status: ShipmentStatus.Created },
    // Non-VIP, loose
    { customerIdx: 5, vehicleIdx: 1, origin: OAK, dest: SF, slaHours: 8, status: ShipmentStatus.Enroute },
    // Delivered already (history)
    { customerIdx: 1, vehicleIdx: 2, origin: BERK, dest: OAK, slaHours: 4, status: ShipmentStatus.Delivered },
    // VIP, very tight
    { customerIdx: 0, vehicleIdx: 3, origin: SJ, dest: SF, slaHours: 1.5, status: ShipmentStatus.Enroute },
  ];

  for (const s of shipments) {
    await prisma.shipment.create({
      data: {
        customerId: customers[s.customerIdx]!.id,
        vehicleId: vehicles[s.vehicleIdx]!.id,
        originLat: s.origin.lat,
        originLng: s.origin.lng,
        destLat: s.dest.lat,
        destLng: s.dest.lng,
        status: s.status,
        slaDeadline: hoursFromNow(s.slaHours),
        currentEta: hoursFromNow(Math.max(0.5, s.slaHours - 0.5)),
        riskScore: 0,
        anomalyScore: 0,
        refundStatus: RefundStatus.None,
      },
    });
  }

  // eslint-disable-next-line no-console
  console.log(
    `Seeded: ${customers.length} customers (${customers.filter((c) => c.isVip).length} VIP), ` +
      `${vehicles.length} vehicles, ${shipments.length} shipments.`,
  );
}

main()
  .catch((e) => {
    // eslint-disable-next-line no-console
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
