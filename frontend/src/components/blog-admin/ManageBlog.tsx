import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  ColumnDef,
  ColumnFiltersState,
  SortingState,
  VisibilityState,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from '@tanstack/react-table'
import { ChevronDown, Eye, Trash2 } from 'lucide-react'
import * as React from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { blogService } from '@/services/BlogService'
import axiosInstance, { apiGet } from '@/utils/axiosConfig'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ConfirmAlertDialog } from '../shared/ConfirmAlertDialog'

type ModerationStatus = 'PENDING' | 'APPROVED' | 'VIOLATED' | 'REVIEW_FAILED'

type ModerationBlog = {
  id: string
  content: string
  dateCreated: string
  moderationStatus: ModerationStatus
  status: string
  moderationReason?: string
  moderationLabel?: string
  moderationScore?: number
  moderatedAt?: string
  moderatedBy?: { fullName?: string; email?: string }
  owner?: { id: string; fullName?: string }
  tags?: { id?: string; name: string }[]
}

function BlogContentPreview({ content, previewWords = 12 }: { content: string; previewWords?: number }) {
  const [stage, setStage] = React.useState<0 | 1 | 2>(0)
  const words = content.trim().split(/\s+/)
  const isLong = words.length > previewWords
  const halfCount = Math.ceil(words.length / 2)
  const visibleContent = stage === 2
    ? content
    : words.slice(0, stage === 1 ? Math.max(previewWords, halfCount) : previewWords).join(' ')

  return <div className='w-64 min-w-64 max-w-64 whitespace-normal break-words text-left [overflow-wrap:anywhere]'>
    <span>{visibleContent}{isLong && stage !== 2 ? '…' : ''}</span>
    {isLong && <div className='mt-1 flex gap-2 text-xs'>
      {stage === 0 && <button type='button' className='text-primary underline' onClick={() => setStage(1)}>Show more</button>}
      {stage === 1 && <button type='button' className='text-primary underline' onClick={() => setStage(2)}>Show more</button>}
      {stage > 0 && <button type='button' className='text-primary underline' onClick={() => setStage((current) => current === 2 ? 1 : 0)}>Show less</button>}
    </div>}
  </div>
}

export function ManageBlog() {
  const [data, setBlogs] = React.useState<ModerationBlog[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')
  const [moderationFilter, setModerationFilter] = React.useState('ALL')
  const [sorting, setSorting] = React.useState<SortingState>([])
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>([])
  const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>({ id: false })
  const [rowSelection, setRowSelection] = React.useState({})

  const refreshBlogs = React.useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await apiGet<{ data: ModerationBlog[] }>('/admin/moderation', { params: { status: moderationFilter } })
      setBlogs(response.data.data ?? [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load blogs')
    } finally {
      setLoading(false)
    }
  }, [moderationFilter])

  React.useEffect(() => {
    void refreshBlogs()
  }, [refreshBlogs])

  const reviewBlog = async (blog: ModerationBlog, decision: 'APPROVE' | 'REJECT') => {
    let reason: string | undefined
    if (decision === 'REJECT') {
      reason = window.prompt('Reason for hiding this blog (required):')?.trim()
      if (!reason || !window.confirm('Hide this blog from public pages? Its record will remain for review history.')) return
    } else if (!window.confirm('Confirm this blog does not violate the rules?')) return
    try {
      await axiosInstance.patch('/admin/moderation/' + blog.id, { decision, reason })
      toast.success(decision === 'APPROVE' ? 'Blog approved' : 'Blog hidden')
      await refreshBlogs()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not review blog'
      setError(message)
      toast.error(message)
    }
  }

  const tableColumns = React.useMemo<ColumnDef<ModerationBlog>[]>(() => [
    { accessorKey: 'id', header: 'ID', cell: ({ row }) => <span className='font-mono text-xs'>{row.original.id}</span> },
    { accessorKey: 'content', header: 'Content', cell: ({ row }) => <BlogContentPreview content={row.original.content} />, filterFn: (row, _id, value) => row.original.content.toLowerCase().includes(String(value).toLowerCase()) },
    { id: 'owner', accessorFn: (row) => row.owner?.fullName ?? '', header: 'Author' },
    { id: 'tags', accessorFn: (row) => row.tags?.map((tag) => tag.name).join(', ') ?? '', header: 'Tags' },
    { accessorKey: 'dateCreated', header: 'Created', cell: ({ row }) => new Date(row.original.dateCreated).toLocaleDateString() },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => {
        const status = row.original.status
        const color =
          status === 'PUBLISHED'
            ? 'text-green-400 bg-green-950/40 border-green-800'
            : status === 'HIDDEN'
              ? 'text-amber-400 bg-amber-950/40 border-amber-800'
              : 'text-red-400 bg-red-950/40 border-red-800'
        return <span className={`rounded border px-2 py-0.5 text-xs font-medium ${color}`}>{status}</span>
      },
    },
    { accessorKey: 'moderationStatus', header: 'Moderation status', cell: ({ row }) => <span className='rounded bg-muted px-2 py-1 text-xs'>{({ PENDING: 'Pending', APPROVED: 'Approved', VIOLATED: 'Violated', REVIEW_FAILED: 'Review Failed' } satisfies Record<ModerationStatus, string>)[row.original.moderationStatus]}</span> },
    { accessorKey: 'moderationReason', header: 'Reason', cell: ({ row }) => <span className='block max-w-xs whitespace-normal text-sm'>{row.original.moderationReason || (row.original.moderationStatus === 'APPROVED' ? '—' : 'Not recorded')}</span> },
    { id: 'moderatedBy', accessorFn: (row) => row.moderatedBy?.fullName ?? '', header: 'Handled by', cell: ({ row }) => row.original.moderatedBy?.fullName ?? (row.original.moderatedAt ? 'Unknown (not recorded)' : '—') },
    { accessorKey: 'moderatedAt', header: 'Handled at', cell: ({ row }) => row.original.moderatedAt ? new Date(row.original.moderatedAt).toLocaleString() : '—' },
    {
      id: 'actions', header: 'Actions', enableHiding: false,
      cell: ({ row }) => {
        const blog = row.original
        const awaitingReview: boolean = blog.moderationStatus === 'PENDING' || blog.moderationStatus === 'REVIEW_FAILED'
        return <div className='flex items-center justify-center gap-3'>
          <Link to={'/blog/' + blog.id} title='Open blog'><Eye className='h-4 w-4 text-primary' /></Link>
          {awaitingReview && <><Button size='sm' onClick={() => void reviewBlog(blog, 'APPROVE')}>Approve</Button><Button size='sm' variant='destructive' onClick={() => void reviewBlog(blog, 'REJECT')}>Hide</Button></>}
          <ConfirmAlertDialog title='Delete blog permanently' description='This permanently deletes the blog and cannot be undone.' onConfirm={async () => {
            try { await blogService.deleteBlog(blog.id); toast.success('Blog deleted'); await refreshBlogs() }
            catch { toast.error('Could not delete blog') }
          }} trigger={<Trash2 className='h-4 w-4 cursor-pointer text-destructive' />} cancelText='Cancel' confirmText='Delete' />
        </div>
      },
    },
  ], [refreshBlogs])

  const table = useReactTable({
    data,
    columns: tableColumns,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    state: { sorting, columnFilters, columnVisibility, rowSelection },
  })

  return <div className='flex w-full flex-col gap-3 px-1'>
    <div className='flex flex-wrap items-center gap-2 pt-4'>
      <select className='rounded-md border px-3 py-2 text-sm' value={moderationFilter} onChange={(event) => setModerationFilter(event.target.value)} aria-label='Filter moderation status'>
        <option value='ALL'>All statuses</option><option value='PENDING'>Pending</option><option value='APPROVED'>Approved</option><option value='VIOLATED'>Violated</option><option value='REVIEW_FAILED'>Review Failed</option>
      </select>
      <Input placeholder='Content Filter...' value={(table.getColumn('content')?.getFilterValue() as string) ?? ''} onChange={(event) => table.getColumn('content')?.setFilterValue(event.target.value)} className='max-w-sm text-xs' />
      <Input placeholder='Author Filter...' value={(table.getColumn('owner')?.getFilterValue() as string) ?? ''} onChange={(event) => table.getColumn('owner')?.setFilterValue(event.target.value)} className='max-w-sm text-xs' />
      <Input placeholder='Tag Filter...' value={(table.getColumn('tags')?.getFilterValue() as string) ?? ''} onChange={(event) => table.getColumn('tags')?.setFilterValue(event.target.value)} className='max-w-sm text-xs' />
      <Input placeholder='Reason Filter...' value={(table.getColumn('moderationReason')?.getFilterValue() as string) ?? ''} onChange={(event) => table.getColumn('moderationReason')?.setFilterValue(event.target.value)} className='max-w-sm text-xs' />
      <Button variant='outline' onClick={() => void refreshBlogs()} disabled={loading}>{loading ? 'Loading...' : 'Refresh'}</Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant='outline' className='ml-auto text-xs'>Columns <ChevronDown className='ml-2 h-4 w-4' /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align='end'>{table.getAllColumns().filter((column) => column.getCanHide()).map((column) => <DropdownMenuCheckboxItem key={column.id} className='capitalize' checked={column.getIsVisible()} onCheckedChange={(value) => column.toggleVisibility(!!value)}>{column.id}</DropdownMenuCheckboxItem>)}</DropdownMenuContent>
      </DropdownMenu>
    </div>
    {error && <p role='alert' className='text-sm text-red-600'>{error}</p>}
    <div className='overflow-x-auto rounded-md border'><Table>
      <TableHeader>{table.getHeaderGroups().map((headerGroup) => <TableRow key={headerGroup.id}>{headerGroup.headers.map((header) => <TableHead className={header.column.id === 'content' ? 'w-64 min-w-64 max-w-64 whitespace-normal text-left' : 'text-center'} key={header.id}>{header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}</TableHead>)}</TableRow>)}</TableHeader>
      <TableBody>{table.getRowModel().rows.length ? table.getRowModel().rows.map((row) => <TableRow key={row.id} data-state={row.getIsSelected() && 'selected'}>{row.getVisibleCells().map((cell) => <TableCell className={cell.column.id === 'content' ? 'w-64 min-w-64 max-w-64 whitespace-normal align-top text-left' : 'text-center'} key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>)}</TableRow>) : <TableRow><TableCell colSpan={tableColumns.length} className='h-24 text-center'>{loading ? 'Loading...' : 'No blogs found.'}</TableCell></TableRow>}</TableBody>
    </Table></div>
    <div className='flex items-center justify-end gap-2 py-3'><span className='mr-auto text-sm text-muted-foreground'>{table.getFilteredSelectedRowModel().rows.length} of {table.getFilteredRowModel().rows.length} selected</span><Button variant='outline' size='sm' onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>Previous</Button><Button variant='outline' size='sm' onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>Next</Button></div>
  </div>
}

export default ManageBlog
