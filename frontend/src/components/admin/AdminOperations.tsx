import { useCallback, useEffect, useState } from 'react'
import axiosInstance, { apiGet } from '@/utils/axiosConfig'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Link } from 'react-router-dom'
import { Trash2 } from 'lucide-react'

type Section = 'users' | 'reports' | 'analytics'
type User = { id: string; fullName: string; email: string; role: string; status: string }
type Blog = { id: string; content: string; dateCreated: string; owner?: { fullName: string }; tags?: { name: string }[] }
type Report = { id: string; type: string; reason: string; status: string; reporterId: string; reporterName: string; reporterEmail: string; blogId?: string; blogContent?: string; commentId?: string; commentType?: string; commentContent?: string; contentOwnerId?: string; contentOwnerName?: string; contentOwnerEmail?: string; parentBlogId?: string; parentBlogContent?: string; movieTargetId?: string; movieTitle?: string; deletionReason?: string }
type Analytics = {
  totals: Record<string, number>
  period: Record<string, number>
  interactions: { action: string; count: number }[]
  activityTrend: { date: string; blogsCreated: number; commentsCreated: number; interactions: number }[]
  moderation: { status: string; count: number }[]
  reportStatuses: { status: string; count: number }[]
  topGenres: { name: string; interactionCount: number }[]
  trendingMovies: { id: string; title: string; score: number }[]
  trendingBlogs: { id: string; content: string; score: number }[]
  userGrowthUnavailableReason: string
  reportsInRangeUnavailableReason: string
}
const today = new Date().toISOString().slice(0, 10)
const monthAgo = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10)

export default function AdminOperations({ section }: { section: Section }) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [users, setUsers] = useState<User[]>([])
  const [blogs, setBlogs] = useState<Blog[]>([])
  const [reports, setReports] = useState<Report[]>([])
  const [reportMode, setReportMode] = useState('ALL')
  const [selectedReportIds, setSelectedReportIds] = useState<string[]>([])
  const [analytics, setAnalytics] = useState<Analytics | null>(null)
  const [from, setFrom] = useState(monthAgo)
  const [to, setTo] = useState(today)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async (search = query) => {
    setLoading(true)
    setError('')
    try {
      if (section === 'users') {
        const response = await apiGet<{ data: User[] }>('/admin/users', { params: { q: search, status: status || undefined } })
        setUsers(response.data.data ?? [])
      } else if (section === 'reports' && reportMode === 'MODERATION') {
        const response = await apiGet<{ data: Blog[] }>('/admin/moderation', { params: { q: search } })
        setBlogs(response.data.data ?? [])
        setReports([])
      } else if (section === 'reports') {
        const response = await apiGet<{ data: Report[] }>('/admin/reports', { params: { q: search, status: status || undefined, type: reportMode === 'ALL' ? undefined : reportMode } })
        setReports(response.data.data ?? [])
        setBlogs([])
      } else {
        const response = await apiGet<{ data: Analytics }>('/admin/analytics', { params: { from, to } })
        setAnalytics(response.data.data)
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not load admin data')
    } finally {
      setLoading(false)
    }
  }, [section, query, status, from, to, reportMode])

  useEffect(() => {
    void load()
  }, [load])

  const toggleUser = async (user: User) => {
    const nextStatus = user.status === 'ACTIVE' ? 'DEACTIVATED' : 'ACTIVE'
    const action = nextStatus === 'ACTIVE' ? 'Reactivate' : 'Deactivate'
    if (!window.confirm(action + ' ' + user.fullName + '?')) return
    try {
      await axiosInstance.patch('/admin/users/' + user.id + '/status', { status: nextStatus })
      await load()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not update user status')
    }
  }

  const reviewBlog = async (blog: Blog, decision: 'APPROVE' | 'REJECT') => {
    let reason: string | undefined
    if (decision === 'REJECT') {
      reason = window.prompt('Reason for rejection (required):')?.trim()
      if (!reason || !window.confirm('Reject and hide this blog?')) return
    }
    try {
      await axiosInstance.patch('/admin/moderation/' + blog.id, { decision, reason })
      await load()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not review blog')
    }
  }

  const resolveReport = async (report: Report, deleteContent: boolean) => {
    let reason: string | undefined
    if (deleteContent) {
      reason = window.prompt('Reason for deleting content (required):')?.trim()
      if (!reason) return
    }
    const prompt = deleteContent ? 'Delete the reported content and resolve this report?' : 'Resolve this report?'
    if (!window.confirm(prompt)) return
    try {
      await axiosInstance.patch('/admin/reports/' + report.id + '/resolve', { deleteContent, reason })
      await load()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not resolve report')
    }
  }

  const deleteSelectedReports = async () => {
    if (selectedReportIds.length === 0) return
    const pendingCount = reports.filter((report) => selectedReportIds.includes(report.id) && report.status === 'PENDING').length
    const resolvedCount = selectedReportIds.length - pendingCount
    const detail = [
      pendingCount ? pendingCount + ' pending report(s) have not been reviewed and their evidence/history will be lost.' : '',
      resolvedCount ? resolvedCount + ' resolved report(s) have already been reviewed.' : '',
    ].filter(Boolean).join('\n')
    if (!window.confirm('Permanently delete ' + selectedReportIds.length + ' selected report(s)?\n\n' + detail)) return
    try {
      await axiosInstance.delete('/admin/reports', { data: { reportIds: selectedReportIds } })
      setSelectedReportIds([])
      await load()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not delete selected reports')
    }
  }

  const toggleReportSelection = (reportId: string, checked: boolean) => {
    setSelectedReportIds((current) => checked ? [...new Set([...current, reportId])] : current.filter((id) => id !== reportId))
  }

  const title = {
    users: 'Manage Users',
    moderation: 'Reports',
    reports: 'Reports',
    analytics: 'Analytics Dashboard',
  }[section]

  return (
    <main className='space-y-5 overflow-y-auto p-6'>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <h1 className='text-2xl font-bold'>{title}</h1>
        <Button variant='outline' onClick={() => void load()} disabled={loading}>
          {loading ? 'Loading...' : 'Refresh'}
        </Button>
      </div>
      {error && <p role='alert' className='rounded border border-red-300 bg-red-50 p-3 text-red-700'>{error}</p>}

      {(section === 'users' || section === 'reports') && (
        <div className='flex flex-wrap gap-2'>
          <Input
            className='max-w-md'
            placeholder='Search name, email, content, or ID'
            value={query}
            onChange={(event) => { setQuery(event.target.value); setSelectedReportIds([]) }}
          />
          {section === 'reports' && (
            <select className='rounded-md border px-3' value={reportMode} onChange={(event) => { setReportMode(event.target.value); setSelectedReportIds([]); setStatus('') }}>
              <option value='ALL'>All reports</option>
              <option value='BLOG_REPORT'>Blog reports</option>
              <option value='MOVIE_COMMENT'>Comments on movies</option>
              <option value='BLOG_COMMENT'>Comments on blogs</option>
              <option value='MODERATION'>Moderation queue</option>
            </select>
          )}
          {(section === 'users' || (section === 'reports' && reportMode !== 'MODERATION')) && (
            <select className='rounded-md border px-3' value={status} onChange={(event) => { setStatus(event.target.value); setSelectedReportIds([]) }}>
              <option value=''>All statuses</option>
              {section === 'users' ? (
                <>
                  <option value='ACTIVE'>Active</option>
                  <option value='DEACTIVATED'>Deactivated</option>
                </>
              ) : (
                <>
                  <option value='PENDING'>Pending</option>
                  <option value='RESOLVED'>Resolved</option>
                </>
              )}
            </select>
          )}
          <Button variant='outline' onClick={() => { setSelectedReportIds([]); void load(query) }}>Search</Button>
        </div>
      )}

      {section === 'users' && (
        <div className='overflow-x-auto rounded border'>
          <table className='w-full text-sm'>
            <thead>
              <tr className='border-b bg-muted/50 text-left'>
                <th className='p-3'>Name</th><th className='p-3'>Email</th><th className='p-3'>Role</th><th className='p-3'>Status</th><th className='p-3'>Action</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr className='border-b' key={user.id}>
                  <td className='p-3'>{user.fullName}</td><td className='p-3'>{user.email}</td><td className='p-3'>{user.role}</td><td className='p-3'>{user.status}</td>
                  <td className='p-3'>{user.role !== 'ADMIN' && <Button size='sm' variant='outline' onClick={() => void toggleUser(user)}>{user.status === 'ACTIVE' ? 'Deactivate' : 'Reactivate'}</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && users.length === 0 && <p className='p-5 text-center text-muted-foreground'>No users found.</p>}
        </div>
      )}

      {section === 'reports' && (
        <div className='space-y-4'>
          {reportMode === 'MODERATION' && <div className='space-y-3'>
              {blogs.map((blog) => (
                <article className='space-y-3 rounded border p-4' key={blog.id}>
                  <div className='flex justify-between gap-3'>
                    <div><p className='font-semibold'>{blog.owner?.fullName ?? 'Unknown author'}</p><p className='text-xs text-muted-foreground'>{new Date(blog.dateCreated).toLocaleString()} · {blog.id}</p></div>
                    <span>Review failed</span>
                  </div>
                  <p className='whitespace-pre-wrap'>{blog.content}</p>
                  <p className='text-sm text-muted-foreground'>Tags: {blog.tags?.map((tag) => tag.name).join(', ') || 'None'}</p>
                  <div className='flex gap-2'>
                    <Button size='sm' onClick={() => void reviewBlog(blog, 'APPROVE')}>Approve</Button>
                    <Button size='sm' variant='destructive' onClick={() => void reviewBlog(blog, 'REJECT')}>Reject and hide</Button>
                  </div>
                </article>
              ))}
          {!loading && blogs.length === 0 && <p className='rounded border p-8 text-center text-muted-foreground'>No blogs are awaiting manual review.</p>}
          </div>}
          {reportMode !== 'MODERATION' && <>
          <div className='flex flex-wrap items-center gap-3'>
            <label className='flex cursor-pointer items-center gap-2 text-sm'><input aria-label='Select all reports' type='checkbox' checked={reports.length > 0 && reports.every((report) => selectedReportIds.includes(report.id))} onChange={(event) => setSelectedReportIds(event.target.checked ? reports.map((report) => report.id) : [])} /><span>Select all {reports.length} visible reports</span></label>
            {selectedReportIds.length > 0 && <Button size='icon' variant='destructive' title={'Delete selected ' + selectedReportIds.length + ' reports'} aria-label={'Delete selected ' + selectedReportIds.length + ' reports'} onClick={() => void deleteSelectedReports()}><Trash2 /></Button>}
          </div>
          <div className='space-y-3'>
          {reports.map((report) => (
            <article className='space-y-3 rounded border p-4' key={report.id}>
              <div className='flex flex-wrap items-start justify-between gap-3'><div className='flex items-start gap-3'><input aria-label={'Select report ' + report.id} type='checkbox' checked={selectedReportIds.includes(report.id)} onChange={(event) => toggleReportSelection(report.id, event.target.checked)} /><div><strong>{report.type === 'BLOG_REPORT' ? 'Blog report' : report.commentType === 'MOVIE' ? 'Comment on movie' : 'Comment on blog'} · {report.status}</strong><p className='text-xs text-muted-foreground'>Report ID: {report.id}</p></div></div><span className='rounded bg-muted px-2 py-1 text-xs'>{report.status === 'PENDING' ? 'Awaiting review' : 'Reviewed'}</span></div>
              <div className='grid gap-2 text-sm sm:grid-cols-2'><p><strong>Reported by:</strong> {report.reporterName} · {report.reporterEmail}</p><p><strong>Reported user:</strong> {report.contentOwnerName ?? 'Unavailable'}{report.contentOwnerEmail ? ' · ' + report.contentOwnerEmail : ''}</p></div>
              <p><strong>Reason:</strong> {report.reason}</p>
              <p className='whitespace-pre-wrap text-sm'><strong>Reported content:</strong> {report.blogContent || report.commentContent || 'Reported content unavailable'}</p>
              <div className='flex flex-wrap gap-3 text-sm'>{report.blogId && <Link className='text-primary underline' to={'/blog/' + report.blogId}>Open reported blog</Link>}{report.commentType === 'MOVIE' && report.movieTargetId && <Link className='text-primary underline' to={'/movie/' + report.movieTargetId + '#' + report.commentId}>Open movie and comment</Link>}{report.commentType === 'BLOG' && report.parentBlogId && <Link className='text-primary underline' to={'/blog/' + report.parentBlogId + '#comment-' + report.commentId}>Open blog and comment</Link>}</div>
              {report.status === 'PENDING' && (
                <div className='flex gap-2'>
                  <Button size='sm' variant='outline' onClick={() => void resolveReport(report, false)}>Resolve</Button>
                  <Button size='sm' variant='destructive' onClick={() => void resolveReport(report, true)}>Delete content and resolve</Button>
                </div>
              )}
              {report.deletionReason && <p className='text-sm text-muted-foreground'>Action reason: {report.deletionReason}</p>}
            </article>
          ))}
          {!loading && reports.length === 0 && <p className='rounded border p-8 text-center text-muted-foreground'>No reports found.</p>}
          </div>
          </>}
        </div>
      )}

      {section === 'analytics' && (
        <div className='space-y-5'>
          <div className='flex flex-wrap items-end gap-3'>
            <label className='grid gap-1 text-sm'>From<Input type='date' value={from} onChange={(event) => setFrom(event.target.value)} /></label>
            <label className='grid gap-1 text-sm'>To<Input type='date' value={to} onChange={(event) => setTo(event.target.value)} /></label>
            <Button variant='outline' onClick={() => void load()}>Apply range</Button>
            <Button onClick={() => window.print()}>Export / Print PDF</Button>
          </div>
          {analytics && (
            <>
              <div className='grid gap-3 sm:grid-cols-2 lg:grid-cols-3'>
                {Object.entries(analytics.totals).map(([key, value]) => (
                  <div className='rounded-xl border bg-card p-4 shadow-sm' key={key}><p className='text-sm capitalize text-muted-foreground'>{key.replace(/([A-Z])/g, ' $1')}</p><p className='mt-1 text-2xl font-semibold'>{Number(value).toLocaleString()}</p></div>
                ))}
              </div>
              <section className='rounded-xl border bg-card p-4 shadow-sm'><h2 className='font-semibold'>Activity in selected period</h2><p className='mt-1 text-sm text-muted-foreground'>Blogs: {analytics.period.blogsCreated} · Comments: {analytics.period.commentsCreated} · Interactions: {analytics.period.interactions}</p><p className='mt-2 text-xs text-muted-foreground'>{analytics.userGrowthUnavailableReason} {analytics.reportsInRangeUnavailableReason}</p></section>
              <div className='grid gap-4 xl:grid-cols-2'>
                <LineChart title='Daily interactions' data={analytics.activityTrend} field='interactions' color='#7c3aed' />
                <LineChart title='Daily blog and comment activity' data={analytics.activityTrend} field='content' />
                <BarChart title='Most-interacted genres' items={analytics.topGenres.map((item) => [item.name, Number(item.interactionCount)])} color='#0891b2' />
                <DonutChart title='Report status' items={analytics.reportStatuses.map((item) => [item.status, Number(item.count)])} />
                <BarChart title='Trending movies' items={analytics.trendingMovies.map((item) => [item.title, Number(item.score)])} color='#ea580c' />
                <BarChart title='Trending blogs' items={analytics.trendingBlogs.map((item) => [item.content, Number(item.score)])} color='#16a34a' />
              </div>            </>
          )}
        </div>
      )}
    </main>
  )
}

function LineChart({ title, data, field, color = '#2563eb' }: { title: string; data: Analytics['activityTrend']; field: 'interactions' | 'content'; color?: string }) {
  const width = 640, height = 240, left = 42, right = 12, top = 18, bottom = 34
  const values = data.map((point) => field === 'interactions' ? Number(point.interactions) : Number(point.blogsCreated) + Number(point.commentsCreated))
  const max = Math.max(1, ...values)
  const points = values.map((value, index) => ({ x: left + (data.length <= 1 ? 0 : index * (width - left - right) / (data.length - 1)), y: top + (height - top - bottom) * (1 - value / max), value }))
  const polyline = points.map((point) => point.x + ',' + point.y).join(' ')
  const ticks = [...new Set([0, Math.floor((data.length - 1) / 2), data.length - 1])]
  return <section className='min-w-0 rounded-xl border bg-card p-4 shadow-sm'><div className='mb-3 flex justify-between'><h2 className='font-semibold'>{title}</h2><span className='text-xs text-muted-foreground'>{field === 'content' ? 'Blogs + comments' : 'Count per day'}</span></div>{data.length === 0 ? <p className='py-12 text-center text-sm text-muted-foreground'>No activity in this date range.</p> : <svg viewBox={'0 0 ' + width + ' ' + height} className='w-full' role='img' aria-label={title}>{[0,1,2,3].map((step) => { const y=top+step*(height-top-bottom)/3; return <g key={step}><line x1={left} x2={width-right} y1={y} y2={y} stroke='currentColor' opacity='0.12' /><text x={left-8} y={y+4} textAnchor='end' className='fill-muted-foreground' fontSize='10'>{Math.round(max*(1-step/3))}</text></g> })}<polyline fill='none' stroke={color} strokeWidth='3' strokeLinejoin='round' strokeLinecap='round' points={polyline} />{points.map((point,index)=><circle key={index} cx={point.x} cy={point.y} r='3' fill={color}><title>{data[index].date}: {point.value}</title></circle>)}{ticks.map((index)=><text key={index} x={points[index]?.x??left} y={height-8} textAnchor={index===0?'start':index===data.length-1?'end':'middle'} className='fill-muted-foreground' fontSize='10'>{String(data[index]?.date??'').slice(5)}</text>)}</svg>}</section>
}

function BarChart({ title, items, color }: { title: string; items: [string, number][]; color: string }) {
  const max=Math.max(1,...items.map(([,value])=>value))
  return <section className='min-w-0 rounded-xl border bg-card p-4 shadow-sm'><h2 className='mb-3 font-semibold'>{title}</h2>{items.length===0?<p className='py-8 text-center text-sm text-muted-foreground'>No data available.</p>:<div className='space-y-3'>{items.map(([label,value],index)=><div className='grid grid-cols-[minmax(0,1fr)_2fr_auto] items-center gap-3 text-sm' key={label+index}><span className='truncate' title={label}>{label}</span><div className='h-2 overflow-hidden rounded-full bg-muted'><div className='h-full rounded-full' style={{width:Math.max(2,value/max*100)+'%',backgroundColor:color}} /></div><span className='w-10 text-right tabular-nums text-muted-foreground'>{value}</span></div>)}</div>}</section>
}

function DonutChart({ title, items }: { title: string; items: [string, number][] }) {
  const colors=['#2563eb','#16a34a','#f59e0b','#dc2626','#7c3aed','#0891b2']
  const total=items.reduce((sum,[,value])=>sum+value,0)
  let offset=0
  return <section className='min-w-0 rounded-xl border bg-card p-4 shadow-sm'><h2 className='mb-3 font-semibold'>{title}</h2>{total===0?<p className='py-8 text-center text-sm text-muted-foreground'>No reports available.</p>:<div className='flex flex-wrap items-center justify-center gap-6'><svg viewBox='0 0 120 120' className='h-40 w-40 -rotate-90' role='img' aria-label={title}><circle cx='60' cy='60' r='44' fill='none' stroke='currentColor' strokeOpacity='0.1' strokeWidth='18' />{items.map(([label,value],index)=>{const length=value/total*276.46;const segment=<circle key={label} cx='60' cy='60' r='44' fill='none' stroke={colors[index%colors.length]} strokeWidth='18' strokeDasharray={length+' '+(276.46-length)} strokeDashoffset={-offset} />;offset+=length;return segment})}<text x='60' y='64' textAnchor='middle' dominantBaseline='middle' className='fill-foreground' fontSize='18' fontWeight='600' transform='rotate(90 60 60)'>{total}</text></svg><div className='space-y-2'>{items.map(([label,value],index)=><div className='flex items-center gap-2 text-sm' key={label}><span className='h-2.5 w-2.5 rounded-full' style={{backgroundColor:colors[index%colors.length]}} /><span>{label}</span><span className='ml-auto pl-4 tabular-nums text-muted-foreground'>{value} ({Math.round(value/total*100)}%)</span></div>)}</div></div>}</section>
}
