/** Management → Tasks: one board. What happens in the three apps makes tasks by itself, and closes them once it's dealt with. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field, FormError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { supabase, unwrap } from "@/lib/api";
import { formatDate, todayIn } from "@/lib/format";
import { msg, t } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { APP_NAMES, type AppName } from "./data";
import { AppTag, Frame } from "./Frame";
import styles from "./management.module.css";

type Status = "todo" | "doing" | "done";
const COLUMNS: Array<[Status, string]> = [["todo", msg("To do")], ["doing", msg("In progress")], ["done", msg("Done this week")]];
interface Task { id: string; title: string; notes: string | null; status: Status; due_on: string | null; assigned_to: string | null; client_id: string | null; app: AppName; about: string | null; link: string | null; client: { display_name: string } | null }
interface Editing { id?: string; title: string; notes: string; due_on: string; assigned_to: string; about: string | null }

export function TasksPage() {
  const { company } = useSession();
  const queryClient = useQueryClient();
  const [only, setOnly] = useState<AppName | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<Status | null>(null);
  const key = ["management", company.id, "tasks"];
  const q = useQuery({
    queryKey: key,
    refetchInterval: 60_000,
    queryFn: async () => {
      unwrap(await supabase().rpc("management_refresh", { p_company: company.id }));
      const week = new Date(Date.now() - 7 * 86_400_000).toISOString();
      return unwrap(await supabase().from("management_tasks").select("id, title, notes, status, due_on, assigned_to, client_id, app, about, link, client:clients(display_name)").eq("company_id", company.id).or(`status.neq.done,done_at.gt.${week}`).order("due_on", { nullsFirst: false }).order("created_at").limit(500)) as unknown as Task[];
    },
  });
  const people = useQuery({
    queryKey: ["management", company.id, "people"],
    queryFn: async () => {
      const ids = unwrap(await supabase().from("memberships").select("user_id").eq("company_id", company.id).eq("active", true)).map((m) => m.user_id);
      return unwrap(await supabase().from("profiles").select("user_id, full_name").in("user_id", ids).order("full_name"));
    },
  });
  const again = () => queryClient.invalidateQueries({ queryKey: key });
  const move = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: Status }) => unwrap(await supabase().from("management_tasks").update({ status }).eq("id", id).select("id")),
    onMutate: ({ id, status }) => queryClient.setQueryData<Task[]>(key, (old) => old?.map((x) => (x.id === id ? { ...x, status } : x))),
    onSettled: again,
  });
  const save = useMutation({
    mutationFn: async (e: Editing) => {
      const values = { title: e.title.trim(), notes: e.notes.trim() || null, due_on: e.due_on || null, assigned_to: e.assigned_to || null };
      return unwrap(e.id ? await supabase().from("management_tasks").update(values).eq("id", e.id).select("id") : await supabase().from("management_tasks").insert({ ...values, company_id: company.id }).select("id"));
    },
    onSuccess: () => { setEditing(null); void again(); },
  });
  const remove = useMutation({ mutationFn: async (id: string) => unwrap(await supabase().from("management_tasks").delete().eq("id", id).select("id")), onSuccess: () => { setEditing(null); void again(); } });
  const today = todayIn(company.timezone);
  const tasks = (q.data ?? []).filter((x) => !only || x.app === only);
  const who = (id: string | null) => people.data?.find((p) => p.user_id === id)?.full_name;
  const submit = (e: FormEvent) => { e.preventDefault(); if (editing) save.mutate(editing); };

  return (
    <Frame>
      <PageHeader title={t("Tasks")} lede={t("Overdue invoices, accepted quotes, new requests, replies and bills become tasks here, and close once they're dealt with.")} actions={<Button variant="primary" onClick={() => setEditing({ title: "", notes: "", due_on: "", assigned_to: "", about: null })}><Icon name="plus" size={16} /> {t("New task")}</Button>} />
      <div className={styles.filters}>
        <button type="button" className="btn btn-sm" aria-pressed={!only} onClick={() => setOnly(null)}>{t("All")}</button>
        {(Object.keys(APP_NAMES) as AppName[]).map((a) => <button key={a} type="button" className="btn btn-sm" aria-pressed={only === a} onClick={() => setOnly(a)}>{t(APP_NAMES[a])}</button>)}
      </div>
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.isPending && <Skeleton height={320} />}
      {q.data && (
        <div className={styles.board}>
          {COLUMNS.map(([status, label]) => {
            const list = tasks.filter((x) => x.status === status);
            return (
              <section key={status} className={styles.col} data-over={over === status || undefined} aria-label={t(label)}
                onDragOver={(e) => { e.preventDefault(); setOver(status); }} onDragLeave={() => setOver(null)}
                onDrop={() => { setOver(null); if (drag) move.mutate({ id: drag, status }); setDrag(null); }}>
                <h2>{t(label)}<span>{list.length}</span></h2>
                {list.map((x) => (
                  <article key={x.id} className={styles.card} draggable onDragStart={() => setDrag(x.id)} onDragEnd={() => setDrag(null)}>
                    <p>{x.link ? <Link to={x.link}>{x.title}</Link> : x.title}</p>
                    {x.notes && <p className={styles.quiet}>{x.notes}</p>}
                    <div className={styles.meta}>
                      <AppTag app={x.app} />
                      {x.due_on && <span className={status !== "done" && x.due_on < today ? styles.late : undefined}>{formatDate(x.due_on)}</span>}
                      {who(x.assigned_to) && <span>{who(x.assigned_to)}</span>}
                      <button type="button" className="icon-btn" aria-label={t("Edit {title}", { title: x.title })} onClick={() => setEditing({ id: x.id, title: x.title, notes: x.notes ?? "", due_on: x.due_on ?? "", assigned_to: x.assigned_to ?? "", about: x.about })}><Icon name="edit" size={14} /></button>
                      <select className="input" style={{ width: "auto", marginLeft: 0 }} aria-label={t("Move {title}", { title: x.title })} value={x.status} onChange={(e) => move.mutate({ id: x.id, status: e.target.value as Status })}>
                        <option value="todo">{t("To do")}</option><option value="doing">{t("In progress")}</option><option value="done">{t("Done")}</option>
                      </select>
                    </div>
                  </article>
                ))}
              </section>
            );
          })}
        </div>
      )}
      {editing && (
        <Dialog open title={editing.id ? t("Task") : t("New task")} onClose={() => setEditing(null)}>
          <form onSubmit={submit} className="stack">
            <Field label={t("What needs doing")}><input className="input" required maxLength={300} autoFocus value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} /></Field>
            <Field label={t("Notes")}><textarea className="input" rows={3} maxLength={4000} value={editing.notes} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} /></Field>
            <Field label={t("Due")}><input className="input" type="date" value={editing.due_on} onChange={(e) => setEditing({ ...editing, due_on: e.target.value })} /></Field>
            <Field label={t("Who")}>
              <select className="input" value={editing.assigned_to} onChange={(e) => setEditing({ ...editing, assigned_to: e.target.value })}>
                <option value="">{t("No one yet")}</option>
                {(people.data ?? []).map((p) => <option key={p.user_id} value={p.user_id}>{p.full_name}</option>)}
              </select>
            </Field>
            <FormError error={save.error ?? remove.error} />
            <div className="actions">
              {editing.id && !editing.about && <Button type="button" disabled={remove.isPending} onClick={() => remove.mutate(editing.id!)}>{t("Delete")}</Button>}
              <Button type="submit" variant="primary" disabled={save.isPending}>{t("Save")}</Button>
            </div>
          </form>
        </Dialog>
      )}
    </Frame>
  );
}
