import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.ts";
import { UserRole } from "../src/generated/prisma/enums.ts";
import "dotenv/config";
import bcrypt from "bcryptjs";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

const provinces = [
  ["Western", "WP"], ["Central", "CP"], ["Southern", "SP"], ["Northern", "NP"],
  ["Eastern", "EP"], ["North Western", "NWP"], ["North Central", "NCP"], ["Uva", "UP"], ["Sabaragamuwa", "SGP"]
];
const districts = [
  ["Colombo", 0], ["Gampaha", 0], ["Kalutara", 0], ["Kandy", 1], ["Matale", 1], ["Nuwara Eliya", 1],
  ["Galle", 2], ["Matara", 2], ["Hambantota", 2], ["Jaffna", 3], ["Kilinochchi", 3], ["Mannar", 3],
  ["Vavuniya", 3], ["Mullaitivu", 3], ["Batticaloa", 4], ["Trincomalee", 4], ["Ampara", 4],
  ["Kurunegala", 5], ["Puttalam", 5], ["Anuradhapura", 6], ["Polonnaruwa", 6],
  ["Badulla", 7], ["Monaragala", 7], ["Ratnapura", 8], ["Kegalle", 8]
];

async function seed() {
  const provincesByName = new Map();
  for (const [name, code] of provinces) {
    const row = await prisma.province.upsert({
      where: { code },
      update: {},
      create: { name, code }
    });
    provincesByName.set(name, row);
  }

  const districtRows = [];
  for (const [index, [name, provinceIndex]] of districts.entries()) {
    const province = provinces[provinceIndex];
    const row = await prisma.district.upsert({
      where: { code: `D${String(index + 1).padStart(2, "0")}` },
      update: {},
      create: {
        name,
        code: `D${String(index + 1).padStart(2, "0")}`,
        provinceId: provincesByName.get(province[0]).id
      }
    });
    districtRows.push(row);
  }

  const substationRows = [];
  for (const [index, district] of districtRows.entries()) {
    const row = await prisma.substation.upsert({
      where: { code: `GS${String(index + 1).padStart(3, "0")}` },
      update: {},
      create: {
        districtId: district.id,
        name: `${district.name} Grid Substation`,
        code: `GS${String(index + 1).padStart(3, "0")}`,
        capacityKw: 2500 + index * 75
      }
    });
    substationRows.push(row);
  }

  const deviceHash = await bcrypt.hash(process.env.SEED_DEVICE_SECRET ?? "device-demo-secret-change-me", 12);
  const installations = [];
  for (let index = 0; index < 200; index++) {
    const substation = substationRows[index % substationRows.length];
    const meterId = `METER-SL-${String(index + 1).padStart(4, "0")}`;
    const installation = await prisma.solarInstallation.upsert({
      where: { meterId },
      update: {},
      create: {
        substationId: substation.id,
        name: `Solar Installation ${index + 1}`,
        meterId,
        deviceSecretHash: deviceHash,
        capacityKw: 5 + (index % 12) * 0.5
      }
    });
    installations.push(installation);
  }

  const nationalPassword = await bcrypt.hash(process.env.SEED_NATIONAL_PASSWORD ?? "national-demo-password", 12);
  const provincePassword = await bcrypt.hash(process.env.SEED_PROVINCE_PASSWORD ?? "province-demo-password", 12);
  const districtPassword = await bcrypt.hash(process.env.SEED_DISTRICT_PASSWORD ?? "district-demo-password", 12);
  const adminPassword = await bcrypt.hash(process.env.SEED_ADMIN_PASSWORD ?? "admin-demo-password", 12);
  await prisma.user.upsert({
    where: { username: "national-reader" },
    update: {},
    create: { username: "national-reader", passwordHash: nationalPassword, role: UserRole.NATIONAL }
  });
  await prisma.user.upsert({
    where: { username: "western-reader" },
    update: {},
    create: { username: "western-reader", passwordHash: provincePassword, role: UserRole.PROVINCE, provinceId: provincesByName.get("Western").id }
  });
  await prisma.user.upsert({
    where: { username: "colombo-reader" },
    update: {},
    create: { username: "colombo-reader", passwordHash: districtPassword, role: UserRole.DISTRICT, districtId: districtRows[0].id }
  });
  await prisma.user.upsert({
    where: { username: "metadata-admin" },
    update: {},
    create: { username: "metadata-admin", passwordHash: adminPassword, role: UserRole.METADATA_ADMIN }
  });

  const latest = await prisma.generationReading.findFirst({ orderBy: { timestamp: "desc" }, select: { id: true } });
  if (!latest) {
    const intervalMs = 15 * 60 * 1000;
    const end = Math.floor(Date.now() / intervalMs) * intervalMs;
    const start = end - 671 * intervalMs;
    const batch = [];
    for (const installation of installations) {
      let energy = 1200 + installation.id * 2;
      const capacity = Number(installation.capacityKw);
      for (let step = 0; step < 672; step++) {
        const time = new Date(start + step * intervalMs);
        const sriLankaTime = new Date(time.getTime() + 330 * 60 * 1000);
        const hour = sriLankaTime.getUTCHours() + sriLankaTime.getUTCMinutes() / 60;
        const daylight = hour >= 6 && hour <= 18 ? Math.sin(((hour - 6) / 12) * Math.PI) : 0;
        const power = Math.round(capacity * daylight * (0.82 + ((installation.id + step) % 18) / 100) * 10000) / 10000;
        energy += power * 0.25;
        batch.push({
          installationId: installation.id,
          timestamp: time,
          powerKw: power,
          energyKwh: Math.round(energy * 10000) / 10000,
          voltageV: 228 + ((installation.id + step) % 9) * 0.7
        });
      }
    }
    for (let offset = 0; offset < batch.length; offset += 5000) {
      await prisma.generationReading.createMany({ data: batch.slice(offset, offset + 5000), skipDuplicates: true });
    }
  }

  console.log("Seed complete: 9 provinces, 25 districts, 25 substations, 200 installations.");
  console.log("Demo accounts: national-reader, western-reader, colombo-reader, metadata-admin.");
  console.log("Passwords are read from SEED_*_PASSWORD; change them before deployment.");
}

seed()
  .catch((error) => {
    console.error("Database seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
