/**
 * Slovak. Where a line isn't here yet it shows in English, so what clients read and what the office and
 * crews use every day come first. A line in a context ("client::…") is only here when its words differ.
 */
import { addCatalog } from "../index";
import client from "./client.json";
import office from "./office.json";
import server from "./server.json";

export const parts = { client, office, server };

export function installSlovak() {
  for (const lines of Object.values(parts)) addCatalog("sk", lines);
}
