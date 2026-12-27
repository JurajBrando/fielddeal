/** What the finder page and its route pass each other (src/lib/suite/finder.ts). */
export const FINDER_ACTIONS = ["save", "install", "run", "stop", "forget"] as const;
export type FinderAction = (typeof FINDER_ACTIONS)[number];

export type FoundPerson = {
  lead_id?: string | number | null;
  full_name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  title?: string | null;
  company?: string | null;
  website?: string | null;
  linkedin_url?: string | null;
  email?: string | null;
  reason?: string | null;
};

export type FinderConfig = {
  ai_model: string;
  llm_api_base: string;
  product_docs: string;
  campaign_target: string;
  max_per_company: string;
  has_llm_api_key: boolean;
  has_bettercontact_api_key: boolean;
};

export type FinderState = {
  config: FinderConfig;
  installed: boolean;
  state: { running: boolean; what: string; log: string[]; error: string };
  leads: FoundPerson[];
};
