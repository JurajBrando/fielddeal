/**
 * Map: where the business's customers are, who's on the clock and where (when the business has the
 * live map on and the person shares it: features/field/LiveLocation.tsx), its zones, and doors: each
 * knock logged with how it went, and turned into a contact or an estimate from here.
 */
import type { ZoneArea } from "@crewtavo/core/dispatch";
import { LIVE_PLACE_MINUTES, liveMapOn } from "@crewtavo/core/fieldTools";
import { haversineM } from "@crewtavo/core/geo";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field, FormError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { initials } from "@/features/documents/words";
import { api, supabase, unwrap } from "@/lib/api";
import { everyRow } from "@/lib/paging";
import { formatDate, timeAgo, todayIn } from "@/lib/format";
import { msg, T, t } from "@/lib/i18n";
import { hasRole, useSession } from "@/lib/session";
import { toast } from "@/lib/toast";
import type { CrewSpot, Spot } from "./BusinessMap";
import styles from "./map.module.css";

const BusinessMap = lazy(() => import("./BusinessMap").then((m) => ({ default: m.BusinessMap })));

type Result = "not_home" | "not_interested" | "come_back" | "interested" | "sold" | "do_not_knock";
const RESULTS: Record<Result, { label: string; color: string }> = {
  not_home: { label: msg("Not home"), color: "#9ca3af" },
  come_back: { label: msg("Come back"), color: "#f59e0b" },
  interested: { label: msg("Interested"), color: "#10b981" },
  sold: { label: msg("Sold"), color: "#047857" },
  not_interested: { label: msg("Not interested"), color: "#ef4444" },
  do_not_knock: { label: msg("Do not knock"), color: "#7f1d1d" },
};
const CLIENT_COLORS = { lead: "#f59e0b", active: "#1d4ed8", other: "#6b7280" };
const CREW_COLOR = "#0f766e";
/** Closer than this to a door that asked not to be knocked on, it's said before a new knock is saved. */
const NEAR_M = 20;

interface Customer { id: string; client_id: string; lat: number; lng: number; city: string | null; postal_code: string | null; client: { display_name: string; status: string } }
interface Door { id: string; lat: number; lng: number; address: string | null; result: string; note: string | null; come_back_on: string | null; created_at: string; client_id: string | null; user_id: string | null }
interface Editing { id?: string; lat: number; lng: number; address: string; result: Result; note: string; come_back_on: string; client_id: string | null }

export function MapPage() {
  const session = useSession();
  const { company } = session;
  const queryClient = useQueryClient();
  const office = hasRole(session, "admin", "office");
  const live = liveMapOn(company.settings);
  const [show, setShow] = useState({ customers: true, crew: true, doors: true, zones: true });
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [go, setGo] = useState<{ lat: number; lng: number; zoom: number } | null>(null);

  const customers = useQuery({
    queryKey: ["map", company.id, "customers"],
    queryFn: () =>
      everyRow<Customer>(() => supabase().from("properties").select("id, client_id, lat, lng, city, postal_code, client:clients!inner(display_name, status)").eq("company_id", company.id).not("lat", "is", null).neq("client.status", "archived") as never),
  });
  const missing = useQuery({
    queryKey: ["map", company.id, "missing"],
    queryFn: async () => (await supabase().from("properties").select("id", { count: "exact", head: true }).eq("company_id", company.id).is("lat", null)).count ?? 0,
  });
  const doors = useQuery({
    queryKey: ["map", company.id, "doors"],
    queryFn: () => everyRow<Door>(() => supabase().from("door_knocks").select("id, lat, lng, address, result, note, come_back_on, created_at, client_id, user_id").eq("company_id", company.id) as never, { order: { column: "created_at", ascending: false } }),
  });
  const zones = useQuery({
    queryKey: ["map", company.id, "zones"],
    queryFn: async () => unwrap(await supabase().from("zones").select("name, color, area").eq("company_id", company.id)) as Array<{ name: string; color: string | null; area: ZoneArea | null }>,
  });
  const crew = useQuery({
    queryKey: ["map", company.id, "crew"],
    enabled: live && office,
    refetchInterval: 30_000,
    queryFn: async () => {
      const [places, clocks] = await Promise.all([
        supabase().from("crew_locations").select("user_id, lat, lng, accuracy_m, at").eq("company_id", company.id),
        supabase().from("time_entries").select("user_id, category, started_at, job:jobs(id, number, title)").eq("company_id", company.id).is("ended_at", null),
      ]);
      const on = unwrap(clocks) as unknown as Array<{ user_id: string; category: string; started_at: string; job: { id: string; number: number; title: string } | null }>;
      const ids = on.map((e) => e.user_id);
      const names = ids.length ? unwrap(await supabase().from("profiles").select("user_id, full_name").in("user_id", ids)) : [];
      return on.map((e) => ({ ...e, name: names.find((n) => n.user_id === e.user_id)?.full_name ?? t("Someone"), place: unwrap(places).find((p) => p.user_id === e.user_id) ?? null }));
    },
  });

  const customerSpots = useMemo((): Spot[] => (show.customers ? (customers.data ?? []).map((c) => ({ id: c.id, lat: c.lat, lng: c.lng, title: c.client.display_name, color: c.client.status === "lead" ? CLIENT_COLORS.lead : c.client.status === "active" ? CLIENT_COLORS.active : CLIENT_COLORS.other })) : []), [customers.data, show.customers]);
  const doorSpots = useMemo((): Spot[] => (show.doors ? (doors.data ?? []).map((d) => ({ id: d.id, lat: d.lat, lng: d.lng, color: RESULTS[d.result as Result].color, title: [t(RESULTS[d.result as Result].label), d.address].filter(Boolean).join(" · ") })) : []), [doors.data, show.doors]);
  const crewSpots = useMemo(
    (): CrewSpot[] => (show.crew ? (crew.data ?? []).flatMap((c) => (c.place ? [{ id: c.user_id, lat: c.place.lat, lng: c.place.lng, color: CREW_COLOR, initials: initials(c.name), old: Date.now() - Date.parse(c.place.at) > 5 * 60_000, title: `${c.name} · ${timeAgo(c.place.at)}` }] : [])) : []),
    [crew.data, show.crew],
  );
  const zoneShapes = useMemo(() => (show.zones ? (zones.data ?? []) : []), [zones.data, show.zones]);
  const places = useMemo(() => {
    const by = new Map<string, Set<string>>();
    for (const c of customers.data ?? []) {
      const where = c.city?.trim() || c.postal_code?.trim();
      if (where) by.set(where, (by.get(where) ?? new Set()).add(c.client_id));
    }
    return [...by].map(([name, ids]) => ({ name, count: ids.size })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 8);
  }, [customers.data]);

  const today = todayIn(company.timezone);
  const due = (doors.data ?? []).filter((d) => d.result === "come_back").sort((a, b) => (a.come_back_on ?? "9").localeCompare(b.come_back_on ?? "9"));
  const todays = (doors.data ?? []).filter((d) => d.created_at.slice(0, 10) === today);
  const edit = (d: Door) => setEditing({ id: d.id, lat: d.lat, lng: d.lng, address: d.address ?? "", result: d.result as Result, note: d.note ?? "", come_back_on: d.come_back_on ?? "", client_id: d.client_id });
  const start = (at: { lat: number; lng: number }) => {
    setPicking(false);
    setEditing({ ...at, address: "", result: "not_home", note: "", come_back_on: "", client_id: null });
  };
  const here = () => {
    if (!navigator.geolocation) return void toast.error(t("This device can't say where it is. Tap the map instead."));
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setGo({ lat: p.coords.latitude, lng: p.coords.longitude, zoom: 18 });
        start({ lat: p.coords.latitude, lng: p.coords.longitude });
      },
      () => toast.error(t("Couldn't tell where you are. Tap the map instead.")),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };
  const depot = (company.settings as { depot?: { lat: number; lng: number } | null } | null)?.depot ?? null;
  const layer = (key: keyof typeof show, label: string, color: string, count?: number) => (
    <button type="button" className="btn btn-sm" aria-pressed={show[key]} onClick={() => setShow({ ...show, [key]: !show[key] })} style={{ ["--dot" as string]: color }}><i aria-hidden="true" />{label}{count !== undefined && ` · ${count}`}</button>
  );

  return (
    <div className="page">
      <PageHeader
        title={t("Map")}
        actions={
          <>
            <Button icon="navigation" onClick={here}>{t("Log the door I'm at")}</Button>
            <Button variant="primary" icon="plus" onClick={() => setPicking(true)}>{t("Log a door")}</Button>
          </>
        }
      />
      {customers.error && <ErrorState error={customers.error} onRetry={() => customers.refetch()} />}
      <div className={styles.layers} role="group" aria-label={t("Show on the map")}>
        {layer("customers", t("Customers"), CLIENT_COLORS.active, customers.data?.length)}
        {live && office && layer("crew", t("Crew"), CREW_COLOR, crewSpots.length)}
        {layer("doors", t("Doors"), RESULTS.interested.color, doors.data?.length)}
        {Boolean(zones.data?.some((z) => z.area)) && layer("zones", t("Zones"), "#57534e")}
      </div>
      <div className={styles.layout}>
        <div className={styles.frame}>
          <Suspense fallback={<Skeleton height="100%" radius={0} />}>
            <BusinessMap
              customers={customerSpots} doors={doorSpots} crew={crewSpots} zones={zoneShapes} center={depot} picking={picking} go={go}
              onCustomer={(id) => setCustomer(customers.data?.find((c) => c.id === id) ?? null)}
              onDoor={(id) => { const d = doors.data?.find((x) => x.id === id); if (d) edit(d); }}
              onCrew={(id) => { const c = crew.data?.find((x) => x.user_id === id); if (c?.place) setGo({ lat: c.place.lat, lng: c.place.lng, zoom: 16 }); }}
              onSpot={start}
            />
          </Suspense>
          {picking && <div className={styles.banner} role="status">{t("Tap the door on the map.")}<Button size="sm" variant="ghost" onClick={() => setPicking(false)}>{t("Cancel")}</Button></div>}
          {customer && !picking && (
            <div className={styles.banner}>
              <Link to={`/clients/${customer.client_id}`}>{customer.client.display_name}</Link>
              <Button size="sm" variant="ghost" icon="x" aria-label={t("Close")} onClick={() => setCustomer(null)} />
            </div>
          )}
        </div>
        <div className={styles.side}>
          {office && (
            <Section title={t("On the clock now")}>
              {!live ? (
                <p className="muted small">
                  {hasRole(session, "admin") ? <T text="The live map is off. Turn it on in <link>Settings → Maps</link>: it shows people only while they're clocked in, and each of them is told first." link={(s) => <Link to="/settings?tab=maps">{s}</Link>} /> : t("The live map is off. An admin can turn it on in Settings.")}
                </p>
              ) : crew.data?.length ? (
                <ul className={styles.rows}>
                  {crew.data.map((c) => (
                    <li key={c.user_id}>
                      <span>{c.name}<small>{c.job ? `#${c.job.number} ${c.job.title}` : t("Clocked in {when}", { when: timeAgo(c.started_at) })}</small></span>
                      {c.place ? <Button size="sm" variant="ghost" onClick={() => setGo({ lat: c.place!.lat, lng: c.place!.lng, zoom: 16 })}>{timeAgo(c.place.at)}</Button> : <span className="muted small">{t("Not shared")}</span>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted small">{t("Nobody is clocked in.")}</p>
              )}
              {live && <p className="muted small">{t("A place shows for up to {minutes} minutes after it was last shared, and goes when the clock stops. No history is kept.", { minutes: LIVE_PLACE_MINUTES })}</p>}
            </Section>
          )}
          <Section title={t("Where your customers are")}>
            {customers.isPending ? <Skeleton height={120} radius={10} /> : places.length ? (
              <ul className={styles.rows}>{places.map((p) => <li key={p.name}><span>{p.name}</span><b>{p.count}</b></li>)}</ul>
            ) : <p className="muted small">{t("Customers show here once their address is on the map.")}</p>}
            {Boolean(missing.data) && <p className="muted small">{t.plural(missing.data!, { one: "{count} address isn't on the map yet.", other: "{count} addresses aren't on the map yet." })}</p>}
          </Section>
          <Section title={t("Doors")}>
            <p className="muted small">{todays.length ? t("Today: {count} knocked, {good} interested or sold.", { count: todays.length, good: todays.filter((d) => d.result === "interested" || d.result === "sold").length }) : t("No doors logged today.")}</p>
            {due.length > 0 && (
              <ul className={styles.rows}>
                {due.slice(0, 8).map((d) => (
                  <li key={d.id}>
                    <span>{d.address || t("A door on the map")}<small>{d.come_back_on ? t("Come back {date}", { date: formatDate(d.come_back_on) }) : t("Come back")}</small></span>
                    <Button size="sm" variant="ghost" onClick={() => { setGo({ lat: d.lat, lng: d.lng, zoom: 17 }); edit(d); }}>{t("Open")}</Button>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>
      {editing && (
        <DoorDialog
          key={editing.id ?? "new"}
          start={editing}
          warn={!editing.id && (doors.data ?? []).some((d) => d.result === "do_not_knock" && haversineM([d.lng, d.lat], [editing.lng, editing.lat]) < NEAR_M)}
          onClose={() => setEditing(null)}
          onSaved={() => void queryClient.invalidateQueries({ queryKey: ["map", company.id] })}
        />
      )}
    </div>
  );
}

function DoorDialog({ start, warn, onClose, onSaved }: { start: Editing; warn: boolean; onClose: () => void; onSaved: () => void }) {
  const session = useSession();
  const { company } = session;
  const navigate = useNavigate();
  const [f, setF] = useState(start);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [typed, setTyped] = useState(Boolean(start.address));
  const at = useQuery({
    queryKey: ["map-address", start.lat, start.lng],
    enabled: !start.id && !start.address,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => (await api.get<{ address: { line1: string; city: string | null; postal_code: string | null } | null }>(`/map/address?lat=${start.lat}&lng=${start.lng}`)).address,
  });
  const address = typed || !at.data ? f.address : [at.data.line1, at.data.postal_code, at.data.city].filter(Boolean).join(", ");
  const save = useMutation({
    meta: { inline: true },
    mutationFn: async (then: "close" | "contact" | "estimate") => {
      let client = f.client_id;
      const db = supabase();
      let property: string | null = null;
      if (then !== "close" && !client) {
        if (name.trim().length < 2) throw new Error(t("Enter their name first."));
        // i18n-ignore: stored as where the client came from
        client = unwrap(await db.from("clients").insert({ company_id: company.id, display_name: name.trim(), phone: phone.trim() || null, status: "lead", lead_source: "Door knocking" }).select("id").single()).id;
        if (address.trim()) {
          const known = !typed && at.data ? { line1: at.data.line1, city: at.data.city, postal_code: at.data.postal_code } : { line1: address.trim().slice(0, 200) };
          property = unwrap(await db.from("properties").insert({ company_id: company.id, client_id: client, ...known, ...(company.country && { country: company.country }), lat: f.lat, lng: f.lng }).select("id").single()).id;
        }
      }
      const row = { address: address.trim() || null, result: f.result, note: f.note.trim() || null, come_back_on: f.result === "come_back" && f.come_back_on ? f.come_back_on : null, client_id: client };
      unwrap(await (f.id ? db.from("door_knocks").update(row).eq("id", f.id).select("id") : db.from("door_knocks").insert({ ...row, company_id: company.id, lat: f.lat, lng: f.lng }).select("id")));
      if (then !== "estimate" || !client) return { to: then === "contact" ? `/clients/${client}` : null };
      if (!property) property = unwrap(await db.from("properties").select("id").eq("client_id", client).order("created_at").limit(1))[0]?.id ?? null;
      const tax = Number((company.settings as { default_tax_rate?: number } | null)?.default_tax_rate ?? 0);
      const quote = unwrap(await db.from("quotes").insert({ company_id: company.id, client_id: client, property_id: property, title: t("Estimate"), tax_rate: tax }).select("id").single());
      return { to: `/quotes/${quote.id}` };
    },
    onSuccess: (res) => {
      onSaved();
      onClose();
      if (res.to) navigate(res.to);
    },
  });
  const remove = useMutation({
    mutationFn: async () => unwrap(await supabase().from("door_knocks").delete().eq("id", f.id!).select("id")),
    onSuccess: () => { onSaved(); onClose(); },
  });
  const linked = useQuery({ queryKey: ["map-client", f.client_id], enabled: Boolean(f.client_id), queryFn: async () => unwrap(await supabase().from("clients").select("id, display_name").eq("id", f.client_id!).maybeSingle()) });
  return (
    <Dialog open onClose={onClose} title={f.id ? t("Door") : t("Log a door")} size="sm" focusField={false}>
      <form className="stack-sm" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate("close"); }}>
        {warn && <div className="callout callout-danger" role="alert"><Icon name="alert" size={16} /><div className="grow">{t("Someone here asked not to be knocked on.")}</div></div>}
        <Field label={t("Address")}><input className="input" value={address} placeholder={at.isFetching ? t("Looking it up…") : undefined} maxLength={300} onChange={(e) => { setTyped(true); setF({ ...f, address: e.target.value }); }} /></Field>
        <div className="field">
          <span className="field-label" id="door-result">{t("How did it go?")}</span>
          <div className={styles.results} role="group" aria-labelledby="door-result">
            {(Object.keys(RESULTS) as Result[]).map((r) => <button key={r} type="button" className="btn btn-sm" aria-pressed={f.result === r} style={{ ["--dot" as string]: RESULTS[r].color }} onClick={() => setF({ ...f, result: r })}><i aria-hidden="true" />{t(RESULTS[r].label)}</button>)}
          </div>
        </div>
        {f.result === "come_back" && <Field label={t("Come back on")} optional><input type="date" className="input" value={f.come_back_on} onChange={(e) => setF({ ...f, come_back_on: e.target.value })} /></Field>}
        <Field label={t("Note")} optional><textarea className="textarea" rows={2} value={f.note} maxLength={1000} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        {f.client_id ? (
          linked.data && <p className="small"><T text="Contact: <link>{name}</link>" link={(s) => <Link to={`/clients/${f.client_id}`}>{s}</Link>} name={linked.data.display_name} /></p>
        ) : (f.result === "interested" || f.result === "sold" || f.result === "come_back") && (
          <div className="form-grid">
            <Field label={t("Their name")} optional><input className="input" value={name} maxLength={200} autoComplete="off" onChange={(e) => setName(e.target.value)} /></Field>
            <Field label={t("Phone")} optional><input className="input" type="tel" value={phone} maxLength={30} autoComplete="off" onChange={(e) => setPhone(e.target.value)} /></Field>
          </div>
        )}
        <FormError error={save.error} />
        <div className="row wrap" style={{ gap: 8 }}>
          <Button type="submit" variant="primary" loading={save.isPending && save.variables === "close"}>{t("Save")}</Button>
          {(f.client_id || name.trim().length > 1) && (
            <>
              {!f.client_id && <Button loading={save.isPending && save.variables === "contact"} onClick={() => save.mutate("contact")}>{t("Save as a contact")}</Button>}
              <Button loading={save.isPending && save.variables === "estimate"} onClick={() => save.mutate("estimate")}>{t("Start an estimate")}</Button>
            </>
          )}
          {f.id && <Button variant="ghost" icon="trash" loading={remove.isPending} onClick={() => remove.mutate()}>{t("Delete")}</Button>}
        </div>
      </form>
    </Dialog>
  );
}
