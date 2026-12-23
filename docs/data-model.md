# Data model

`Province → District → Substation → SolarInstallation → GenerationReading` forms the geographic asset hierarchy. `meterId` and a password hash for the device credential are attributes of `SolarInstallation`, not a separate device entity. `GenerationReading` is a time-series row with timestamp, instantaneous kW, cumulative kWh, voltage, and a foreign key to its installation.

Province and district users carry a jurisdiction reference; national readers have no geographic restriction. Metadata administrators have no telemetry read permission. All foreign keys use restrictive deletion behavior. A PostgreSQL trigger makes readings append-only even if a future route accidentally tries to mutate history.

Energy readings are assumed to be cumulative meter counters. The district summary reports current power by summing each installation's last known reading, counts recent reports, and estimates today's observed energy from the available cumulative-counter difference, using Sri Lanka local time (UTC+05:30) for the reporting day. The dataset uses synthetic site/substation measurements and plausible district/province labels.
