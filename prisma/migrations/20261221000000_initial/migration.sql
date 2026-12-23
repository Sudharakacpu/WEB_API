CREATE SCHEMA IF NOT EXISTS "public";

CREATE TYPE "UserRole" AS ENUM ('NATIONAL', 'PROVINCE', 'DISTRICT', 'METADATA_ADMIN');

CREATE TABLE "Province" (
  "id" SERIAL NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Province_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "District" (
  "id" SERIAL NOT NULL,
  "provinceId" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "District_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Substation" (
  "id" SERIAL NOT NULL,
  "districtId" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 0,
  "capacityKw" DECIMAL(12,3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Substation_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "SolarInstallation" (
  "id" SERIAL NOT NULL,
  "substationId" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "meterId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 0,
  "deviceSecretHash" TEXT NOT NULL,
  "capacityKw" DECIMAL(10,3) NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SolarInstallation_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "GenerationReading" (
  "id" BIGSERIAL NOT NULL,
  "installationId" INTEGER NOT NULL,
  "timestamp" TIMESTAMPTZ(3) NOT NULL,
  "powerKw" DECIMAL(12,4) NOT NULL,
  "energyKwh" DECIMAL(14,4) NOT NULL,
  "voltageV" DECIMAL(9,3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GenerationReading_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "User" (
  "id" SERIAL NOT NULL,
  "username" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "role" "UserRole" NOT NULL,
  "provinceId" INTEGER,
  "districtId" INTEGER,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Province_name_key" ON "Province"("name");
CREATE UNIQUE INDEX "Province_code_key" ON "Province"("code");
CREATE UNIQUE INDEX "District_code_key" ON "District"("code");
CREATE UNIQUE INDEX "District_provinceId_name_key" ON "District"("provinceId", "name");
CREATE INDEX "District_provinceId_idx" ON "District"("provinceId");
CREATE UNIQUE INDEX "Substation_code_key" ON "Substation"("code");
CREATE INDEX "Substation_districtId_idx" ON "Substation"("districtId");
CREATE UNIQUE INDEX "SolarInstallation_meterId_key" ON "SolarInstallation"("meterId");
CREATE INDEX "SolarInstallation_substationId_idx" ON "SolarInstallation"("substationId");
CREATE UNIQUE INDEX "GenerationReading_installationId_timestamp_key" ON "GenerationReading"("installationId", "timestamp");
CREATE INDEX "GenerationReading_installationId_timestamp_idx" ON "GenerationReading"("installationId", "timestamp" DESC);
CREATE INDEX "GenerationReading_timestamp_idx" ON "GenerationReading"("timestamp");
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
CREATE INDEX "User_provinceId_idx" ON "User"("provinceId");
CREATE INDEX "User_districtId_idx" ON "User"("districtId");

ALTER TABLE "District" ADD CONSTRAINT "District_provinceId_fkey" FOREIGN KEY ("provinceId") REFERENCES "Province"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Substation" ADD CONSTRAINT "Substation_districtId_fkey" FOREIGN KEY ("districtId") REFERENCES "District"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SolarInstallation" ADD CONSTRAINT "SolarInstallation_substationId_fkey" FOREIGN KEY ("substationId") REFERENCES "Substation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "GenerationReading" ADD CONSTRAINT "GenerationReading_installationId_fkey" FOREIGN KEY ("installationId") REFERENCES "SolarInstallation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "User" ADD CONSTRAINT "User_provinceId_fkey" FOREIGN KEY ("provinceId") REFERENCES "Province"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "User" ADD CONSTRAINT "User_districtId_fkey" FOREIGN KEY ("districtId") REFERENCES "District"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION prevent_generation_reading_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Generation readings are append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER generation_readings_are_append_only
BEFORE UPDATE OR DELETE ON "GenerationReading"
FOR EACH ROW EXECUTE FUNCTION prevent_generation_reading_mutation();
