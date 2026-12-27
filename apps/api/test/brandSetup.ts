/** A white-label version sends no usage reports (brand.data.json). Their code is tested all the same, as the original has them. */
import { BRAND } from "@crewtavo/core/brand";

BRAND.telemetry = true;
