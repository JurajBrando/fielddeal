/** A white-label version sends no usage reports (brand.data.json). Their code is tested all the same, as the original has them. */
import { BRAND } from "../src/brand";

BRAND.telemetry = true;
