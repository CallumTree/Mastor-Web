import { useWide } from '../lib/useWide'

export type AppTab = 'site' | 'jobs' | 'plan'

/**
 * A phone's bottom tabs: Site (the last job's capture screen), Jobs (the list), Plan (the week across all jobs).
 * The same three for everyone; on the office's wide screen there are none (the jobs list holds the week there).
 * A job's own detail tabs keep the job's dock instead.
 */
export function AppTabs({ at, onSite, onJobs, onPlan }: { at: AppTab; onSite: () => void; onJobs: () => void; onPlan: () => void }) {
  const wide = useWide()
  if (wide) return null
  const tabs: [AppTab, string, () => void][] = [['site', 'Site', onSite], ['jobs', 'Jobs', onJobs], ['plan', 'Plan', onPlan]]
  return (
    <nav className="app-tabs" aria-label="Mastor">
      {tabs.map(([t, label, go]) => (
        <button key={t} className={at === t ? 'on' : ''} aria-current={at === t ? 'page' : undefined} onClick={go}>{label}</button>
      ))}
    </nav>
  )
}
