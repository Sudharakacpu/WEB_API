import { mkdir, writeFile } from "node:fs/promises";
import openapi from "../src/docs/openapi.js";

const outputDirectory = new URL("../docs/", import.meta.url);
await mkdir(outputDirectory, { recursive: true });
await writeFile(new URL("openapi.json", outputDirectory), `${JSON.stringify(openapi, null, 2)}\n`);
console.log("Exported OpenAPI to docs/openapi.json");
