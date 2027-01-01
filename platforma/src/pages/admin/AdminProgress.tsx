import { Fragment, useEffect, useMemo, useState } from 'react';
import { errMsg, supabase } from '../../lib/supabase';
import { ago, date } from '../../lib/format';
import type { Category, Profile } from '../../lib/types';
import { Alert, Avatar, Empty, Spinner } from '../../components/ui';
import { IconUsers } from '../../components/icons';

/* ── Napredak članova (samo admin; RLS dozvoljava adminu čitanje svih redova lesson_progress) ── */

interface L { id: string; title: string; category_id: string | null; position: number; duration_sec: number }
interface P { user_id: string; lesson_id: string; position_sec: number; completed: boolean; completed_at: string | null; last_viewed_at: string; view_count: number }
interface Section { id: string; name: string; lessons: L[] }
interface Row {
  p: Profile; pct: number; done: number; started: number; last: P | null;
  current: Section | null; finished: boolean; byLesson: Map<string, P>;
}
type F = 'all' | 'week' | 'none' | 'done';

const lessonPct = (l: L, pr?: P) =>
  !pr ? 0 : pr.completed ? 100 : l.duration_sec ? Math.min(99, Math.round((pr.position_sec / l.duration_sec) * 100)) : 0;

async function allProgress(): Promise<P[]> {
  const out: P[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('lesson_progress')
      .select('user_id, lesson_id, position_sec, completed, completed_at, last_viewed_at, view_count')
      .order('user_id').order('lesson_id').range(from, from + 999);
    if (error) throw error;
    out.push(...((data as P[]) ?? []));
    if (!data || data.length < 1000) return out;
  }
}

export function AdminProgress() {
  const [data, setData] = useState<{ members: Profile[]; sections: Section[]; progress: P[] } | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<F>('all');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [m, c, l, pr] = await Promise.all([
          supabase.from('profiles').select('*').eq('status', 'active').limit(2000),
          supabase.from('categories').select('*').order('sort_order'),
          supabase.from('lessons').select('id, title, category_id, position, duration_sec').eq('is_published', true).order('position'),
          allProgress(),
        ]);
        const e = m.error || c.error || l.error;
        if (e) throw e;
        const lessons = (l.data as L[]) ?? [];
        const sections: Section[] = ((c.data as Category[]) ?? [])
          .map((cat) => ({ id: cat.id, name: cat.name, lessons: lessons.filter((x) => x.category_id === cat.id) }))
          .filter((s) => s.lessons.length > 0);
        const orphan = lessons.filter((x) => !x.category_id || !sections.some((s) => s.id === x.category_id));
        if (orphan.length) sections.push({ id: '_', name: 'Bez sekcije', lessons: orphan });
        setData({ members: (m.data as Profile[]) ?? [], sections, progress: pr });
      } catch (e) { setErr(errMsg(e)); }
    })();
  }, []);

  const rows = useMemo<Row[]>(() => {
    if (!data) return [];
    const all = data.sections.flatMap((s) => s.lessons);
    const ids = new Set(all.map((l) => l.id));
    const byUser = new Map<string, Map<string, P>>();
    for (const pr of data.progress) {
      if (!ids.has(pr.lesson_id)) continue;
      if (!byUser.has(pr.user_id)) byUser.set(pr.user_id, new Map());
      byUser.get(pr.user_id)!.set(pr.lesson_id, pr);
    }
    return data.members.map((p) => {
      const byLesson = byUser.get(p.id) ?? new Map<string, P>();
      const done = all.filter((l) => byLesson.get(l.id)?.completed).length;
      const pct = all.length ? Math.round(all.reduce((a, l) => a + lessonPct(l, byLesson.get(l.id)), 0) / all.length) : 0;
      let last: P | null = null;
      for (const pr of byLesson.values()) if (!last || pr.last_viewed_at > last.last_viewed_at) last = pr;
      const current = data.sections.find((s) => s.lessons.some((l) => !byLesson.get(l.id)?.completed)) ?? null;
      return { p, pct, done, started: byLesson.size, last, current, finished: all.length > 0 && done === all.length, byLesson };
    }).sort((a, b) => (b.last?.last_viewed_at ?? '').localeCompare(a.last?.last_viewed_at ?? '') || a.p.full_name.localeCompare(b.p.full_name));
  }, [data]);

  if (err) return <Alert>{err}</Alert>;
  if (!data) return <Spinner />;

  const total = data.sections.reduce((a, s) => a + s.lessons.length, 0);
  const lessonTitle = (id: string) => data.sections.flatMap((s) => s.lessons).find((l) => l.id === id)?.title ?? '—';
  const week = Date.now() - 7 * 864e5;
  const counts = {
    all: rows.length,
    week: rows.filter((r) => r.last && new Date(r.last.last_viewed_at).getTime() > week).length,
    none: rows.filter((r) => r.started === 0).length,
    done: rows.filter((r) => r.finished).length,
  };
  const shown = rows.filter((r) =>
    (filter === 'all' || (filter === 'week' && r.last && new Date(r.last.last_viewed_at).getTime() > week)
      || (filter === 'none' && r.started === 0) || (filter === 'done' && r.finished))
    && `${r.p.full_name} ${r.p.email}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="stack">
      <p className="muted small">Napredak svih aktivnih članova kroz {total} objavljenih videa. Procenat je prosek odgledanog po svim videima
        (video se računa kao završen na 80% ili kad ga član označi). Klikni na člana za detalje po sekcijama.</p>
      <div className="spread">
        <div className="chips" role="group" aria-label="Filter">
          {([['all', 'Svi'], ['week', 'Aktivni (7 dana)'], ['none', 'Nisu počeli'], ['done', 'Završili kurs']] as [F, string][]).map(([k, l]) =>
            <button key={k} className="chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l} · {counts[k]}</button>)}
        </div>
        <input className="input" style={{ maxWidth: 300 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ime ili email" aria-label="Pretraži članove" />
      </div>
      {shown.length === 0 ? <div className="card"><Empty icon={<IconUsers />} title="Nema članova u ovoj grupi" /></div> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Član</th><th style={{ minWidth: 170 }}>Ukupno</th><th>Trenutno u sekciji</th><th>Poslednje gledao</th><th><span className="sr-only">Detalji</span></th></tr></thead>
          <tbody>{shown.map((r) => {
            const isOpen = open === r.p.id;
            return (
              <Fragment key={r.p.id}>
                <tr className="pr-row" onClick={() => setOpen(isOpen ? null : r.p.id)} aria-expanded={isOpen}>
                  <td><div className="row"><Avatar name={r.p.full_name || r.p.email} size="sm" /><div>
                    <div style={{ fontWeight: 600 }}>{r.p.full_name || '—'}{r.p.role === 'admin' && <span className="dim small"> · admin</span>}</div>
                    <div className="dim small">{r.p.email}</div></div></div></td>
                  <td><div className="stack" style={{ gap: 6 }}>
                    <span className="small"><strong className={r.finished ? 'green' : ''}>{r.pct}%</strong><span className="dim"> · {r.done} od {total}</span></span>
                    <div className="progress"><i style={{ width: `${r.pct}%` }} /></div></div></td>
                  <td className="small">{r.finished ? <span className="badge badge-green">Završio ceo kurs</span>
                    : r.started === 0 ? <span className="dim">Nije počeo</span> : r.current?.name ?? '—'}</td>
                  <td className="small">{r.last ? <><div>{lessonTitle(r.last.lesson_id)}</div><div className="dim tiny">{ago(r.last.last_viewed_at)}</div></> : <span className="dim">—</span>}</td>
                  <td><button className="btn btn-sm" onClick={(e) => { e.stopPropagation(); setOpen(isOpen ? null : r.p.id); }}>{isOpen ? 'Sakrij' : 'Detalji'}</button></td>
                </tr>
                {isOpen && (
                  <tr className="pr-detail"><td colSpan={5}>
                    <div className="pr-sections">
                      {data.sections.map((s, i) => {
                        const d = s.lessons.filter((l) => r.byLesson.get(l.id)?.completed).length;
                        const sp = Math.round(s.lessons.reduce((a, l) => a + lessonPct(l, r.byLesson.get(l.id)), 0) / s.lessons.length);
                        return (
                          <div key={s.id} className="pr-section">
                            <div className="spread" style={{ gap: 12 }}>
                              <strong>{i + 1}. {s.name}</strong>
                              <span className="small">{d === s.lessons.length ? <span className="green">Završeno · 100%</span> : <>{sp}% · <span className="dim">{d} od {s.lessons.length}</span></>}</span>
                            </div>
                            <div className="progress" style={{ margin: '8px 0 10px' }}><i style={{ width: `${sp}%` }} /></div>
                            <ul className="pr-lessons">
                              {s.lessons.map((l) => {
                                const pr = r.byLesson.get(l.id); const lp = lessonPct(l, pr);
                                return (
                                  <li key={l.id}>
                                    <span className={`pr-dot ${pr?.completed ? 'ok' : pr ? 'part' : ''}`} aria-hidden="true">{pr?.completed ? '✓' : ''}</span>
                                    <span className="grow">{l.title}</span>
                                    <span className="small mono">{pr?.completed ? <span className="green">Završeno</span> : pr ? `${lp}%` : <span className="dim">—</span>}</span>
                                    <span className="dim tiny pr-when">{pr?.completed && pr.completed_at ? date(pr.completed_at) : pr ? ago(pr.last_viewed_at) : ''}</span>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        );
                      })}
                    </div>
                  </td></tr>
                )}
              </Fragment>
            );
          })}</tbody>
        </table></div>
      )}
    </div>
  );
}
