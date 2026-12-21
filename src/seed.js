import db, { initializeDatabase } from "./db.js";

initializeDatabase();

const provinceNames = [
  ["Western", "WP"], ["Central", "CP"], ["Southern", "SP"], ["Northern", "NP"],
  ["Eastern", "EP"], ["North Western", "NWP"], ["North Central", "NCP"], ["Uva", "UP"], ["Sabaragamuwa", "SGP"]
];

const districtNames = [
  "Colombo", "Gampaha", "Kalutara", "Kandy", "Matale", "Nuwara Eliya", "Galle", "Matara",
  "Hambantota", "Jaffna", "Kilinochchi", "Mannar", "Vavuniya", "Batticaloa", "Trincomalee",
  "Ampara", "Kurunegala", "Puttalam", "Anuradhapura", "Polonnaruwa", "Badulla", "Monaragala",
  "Ratnapura", "Kegalle", "Mullaitivu"
];

db.exec("DELETE FROM readings");
db.exec("DELETE FROM installations");
db.exec("DELETE FROM substations");
db.exec("DELETE FROM districts");
db.exec("DELETE FROM users");
db.exec("DELETE FROM provinces");

const timestamp = new Date().toISOString();
const insertProvince = db.prepare("INSERT INTO provinces (id, name, code, updated_at) VALUES (?, ?, ?, ?)");
provinceNames.forEach(([name, code], index) => insertProvince.run(index + 1, name, code, timestamp));

const insertDistrict = db.prepare("INSERT INTO districts (id, province_id, name, code, updated_at) VALUES (?, ?, ?, ?, ?)");
districtNames.forEach((name, index) => {
  const provinceId = (index % 9) + 1;
  insertDistrict.run(index + 1, provinceId, name, `D${String(index + 1).padStart(2, "0")}`, timestamp);
});

const insertSubstation = db.prepare("INSERT INTO substations (id, district_id, name, code, capacity_kw, updated_at) VALUES (?, ?, ?, ?, ?, ?)");
for (let i = 1; i <= 20; i++) {
  const districtId = ((i - 1) % 25) + 1;
  insertSubstation.run(i, districtId, `Grid Substation ${i}`, `GS${String(i).padStart(3, "0")}`, 2000 + i * 125, timestamp);
}

const insertInstallation = db.prepare("INSERT INTO installations (id, substation_id, name, meter_id, device_key, capacity_kw, status, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'active', ?)");
const seedDeviceKeys = [];
for (let i = 1; i <= 200; i++) {
  const substationId = ((i - 1) % 20) + 1;
  const meterId = `METER-SL-${String(i).padStart(4, "0")}`;
  const deviceKey = `device-${String(i).padStart(4, "0")}-secret`;
  seedDeviceKeys.push([i, meterId, deviceKey]);
  insertInstallation.run(i, substationId, `Solar Installation ${i}`, meterId, deviceKey, 5 + (i % 12) * 0.5, timestamp);
}

const insertReading = db.prepare("INSERT OR IGNORE INTO readings (installation_id, timestamp, power_kw, energy_kwh, voltage_v, updated_at) VALUES (?, ?, ?, ?, ?, ?)");
const start = new Date();
start.setUTCDate(start.getUTCDate() - 7);
start.setUTCHours(0, 0, 0, 0);

const seedAll = db.transaction(() => {
  for (let installationId = 1; installationId <= 200; installationId++) {
    let cumulativeEnergy = 1200 + installationId * 2;
    for (let step = 0; step < 672; step++) {
      const readingTime = new Date(start.getTime() + step * 15 * 60 * 1000);
      const hour = readingTime.getUTCHours() + readingTime.getUTCMinutes() / 60;
      const daylight = hour >= 6 && hour <= 18 ? Math.sin(((hour - 6) / 12) * Math.PI) : 0;
      const capacity = 5 + (installationId % 12) * 0.5;
      const weatherFactor = 0.82 + ((installationId + step) % 18) / 100;
      const power = Math.round(capacity * daylight * weatherFactor * 100) / 100;
      cumulativeEnergy += power * 0.25;
      const voltage = 228 + ((installationId + step) % 9) * 0.7;
      insertReading.run(installationId, readingTime.toISOString(), power, Math.round(cumulativeEnergy * 100) / 100, Math.round(voltage * 10) / 10, timestamp);
    }
  }
});
seedAll();

db.prepare("INSERT OR IGNORE INTO users (id, username, role, province_id, district_id, api_key) VALUES (?, ?, ?, ?, ?, ?)").run(1, "national-user", "national", null, null, "national-demo-key");
db.prepare("INSERT OR IGNORE INTO users (id, username, role, province_id, district_id, api_key) VALUES (?, ?, ?, ?, ?, ?)").run(2, "western-user", "province", 1, null, "province-demo-key");
db.prepare("INSERT OR IGNORE INTO users (id, username, role, province_id, district_id, api_key) VALUES (?, ?, ?, ?, ?, ?)").run(3, "colombo-user", "district", null, 1, "district-demo-key");

console.log("Seed complete:");
console.log("- 9 provinces");
console.log("- 25 districts");
console.log("- 20 substations");
console.log("- 200 installations");
console.log("- 134,400 readings");
console.log("- Demo API keys: national-demo-key, province-demo-key, district-demo-key");
console.log("- Example device key:", seedDeviceKeys[0][2]);
