import { useRef, useState, useEffect } from 'react'
import { Card, CardHeader, CardContent, CardFooter } from '@/components/ui/card'
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { MessageCircle, Heart, MessageSquareWarning, X, Pencil } from 'lucide-react'
import { Text } from './ui/typography'
import { cn } from '@/lib/utils'
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from '@/components/ui/carousel'
import ReportDialog from './ReportModal'
import { BlogPost } from '@/types'
import { Dialog, DialogContent, DialogTrigger, DialogHeader, DialogFooter } from './ui/dialog'
import BlogService from '@/services/BlogService'
import LikeService from '@/services/likeService'
import EditBlogModal from './EditBlogModal'
import { toast } from 'sonner'
export interface BlogCardProps {
  blog: BlogPost
  className?: string
  isFirst?: boolean
  isLast?: boolean
  isShowCommentDivider?: boolean
  isDetailView?: boolean
  userId?: string
}

export default function BlogCard({
  blog,
  className,
  isFirst = false,
  isLast = false,
  isShowCommentDivider = false,
  isDetailView = false,
  userId,
}: BlogCardProps) {
  const [currentBlog, setCurrentBlog] = useState<BlogPost>(blog)
  const [openEdit, setOpenEdit] = useState<boolean>(false)
  const [isLiked, setIsLiked] = useState(blog.isLiked)
  const [likeCount, setLikeCount] = useState(blog.likeCount)
  const [isExpanded, setIsExpanded] = useState(false)
  const [isClamped, setIsClamped] = useState(false)
  const contentRef = useRef<HTMLParagraphElement>(null)
  // Dialog to confirm user action: DELETE BLOG
  const [open, setOpen] = useState<boolean>(false)

  useEffect(() => {
    setCurrentBlog(blog)
    setIsLiked(blog.isLiked)
    setLikeCount(blog.likeCount)
  }, [blog])

  const handleDelete = async () => {
    try {
      await BlogService.deleteBlog(currentBlog.id)
      toast.success('Blog deleted!')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Error occurs')
    } finally {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      window.location.reload()
    }
  }

  const handleLike = async (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    //the value respone is the like count of the blog
    const response = await LikeService.likeOrUnlikePost(currentBlog.id)
    setIsLiked(!isLiked)
    setLikeCount(response)
  }

  useEffect(() => {
    const el = contentRef.current
    if (el) {
      const lineHeight = parseFloat(getComputedStyle(el).lineHeight)
      const maxHeight = lineHeight * 3
      setIsClamped(el.scrollHeight > maxHeight)
    }
  }, [currentBlog.content])

  const hasImages = currentBlog.imageUrls && currentBlog.imageUrls.length > 0

  const BlogContent = (
    <>
      <div className='mb-2'>
        <Text body={4} ref={contentRef} className={`transition-all duration-300 ${!isExpanded && 'line-clamp-3'}`}>
          {currentBlog.content}
        </Text>
        {isClamped && (
          <button
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              setIsExpanded(!isExpanded)
            }}
            className='text-sm text-blue-300 hover:underline mt-1 block'
          >
            {isExpanded ? 'Show less' : 'Show more'}
          </button>
        )}
      </div>

    </>
  )

  const CommentButton = (
    <Button
      variant='ghost'
      size='lg'
      className='p-1 h-auto flex items-center gap-1 text-primary-yellow hover:text-yellow-300 hover:bg-tertiary-dark transition-colors'
    >
      <MessageCircle size={18} />
      <Text>{currentBlog.commentCount}</Text>
    </Button>
  )

  const cardContent = (
    <Card
      className={cn(
        'w-full overflow-hidden bg-secondary-dark border-0 border-tertiary-dark hover:shadow-md py-0 gap-0 rounded-none',
        !isFirst && 'border-t',
        isFirst && isLast && 'border-none',
        isShowCommentDivider ? '' : '',
        className,
      )}
    >
      <CardHeader className='px-5 pt-4 pb-1 space-y-0'>
        <div className='flex items-center justify-between'>
          <div className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2'>
            <a href={`/profile/${currentBlog.owner.id}`} className='flex items-center gap-2'>
              <Avatar className='h-8 w-8'>
                <AvatarImage src={`/api/placeholder/50/50`} />
                <AvatarFallback>{currentBlog.owner.fullName.slice(0, 2)}</AvatarFallback>
              </Avatar>
              <div className='flex flex-col ml-2'>
                <Text className='text-sm text-white'>{currentBlog.owner.fullName}</Text>
                <Text className='text-muted-foreground text-xs'>{new Date(currentBlog.dateCreated).toLocaleString()}</Text>
              </div>
            </a>
            {currentBlog.tags?.length > 0 && (
              <div className='flex flex-wrap items-center gap-1.5'>
                {currentBlog.tags.map((tag) => (
                  <Badge key={tag.id} variant='outline' className='px-2 py-0.5 text-xs text-primary-yellow'>
                    #{tag.name}
                  </Badge>
                ))}
              </div>
            )}
          </div>
          {userId === currentBlog.owner?.id && (
            <div className='flex items-center gap-1'>
              <button
                type='button'
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setOpenEdit(true)
                }}
                className='text-gray-400 cursor-pointer rounded-lg p-1 hover:bg-tertiary-dark hover:text-primary-yellow transition-colors'
                title='Edit blog'
              >
                <Pencil size={16} />
              </button>

              <Dialog open={open} onOpenChange={setOpen}>
                <DialogTrigger asChild>
                  <button
                    type='button'
                    className='text-gray-400 cursor-pointer rounded-lg p-1 hover:bg-tertiary-dark hover:text-red-400 transition-colors'
                    title='Delete blog'
                  >
                    <X size={18} />
                  </button>
                </DialogTrigger>
                <DialogContent className='sm:max-w-md bg-secondary-dark border-tertiary-dark'>
                  <DialogHeader>
                    <Text className='text-lg font-semibold text-white'>Are you sure?</Text>
                    <Text className='text-sm text-muted-foreground'>
                      This action will permanently delete your blog post. You cannot undo this.
                    </Text>
                  </DialogHeader>

                  <DialogFooter className='mt-4 flex justify-end gap-2'>
                    <Button
                      variant='ghost'
                      className='text-white hover:text-white bg-tertiary-dark'
                      onClick={() => setOpen(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant='destructive'
                      onClick={() => {
                        handleDelete()
                        setOpen(false)
                      }}
                    >
                      Delete
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              <EditBlogModal
                blog={currentBlog}
                open={openEdit}
                onOpenChange={setOpenEdit}
                onSuccess={(updatedBlog) => {
                  setCurrentBlog(updatedBlog)
                }}
              />
            </div>
          )}
        </div>
      </CardHeader>

      <CardContent className='px-5 mb-1'>
        {!isDetailView ? <a href={`/blog/${currentBlog.id}`}>{BlogContent}</a> : BlogContent}

        {hasImages && (
          <Carousel opts={{ dragFree: true }} className='w-[90%] flex justify-center mx-auto mt-3 my-1 px-1'>
            <CarouselContent className='px-1 -ml-2'>
              {currentBlog.imageUrls!.map((image, index) => (
                <>
                  <CarouselItem key={index} className='basis-auto pl-2 w-auto'>
                    <div className=' rounded-sm overflow-hidden h-auto   '>
                      <img
                        src={image.url}
                        alt={`Blog image ${index + 1}`}
                        className='object-cover object-center h-[280px] w-[300px]'
                        onError={(e) => {
                          ;(e.target as HTMLImageElement).src =
                            'https://makerworld.bblmw.com/makerworld/model/US2ab61bb7d3000c/design/2024-01-30_029b2304056c.png?x-oss-process=image/resize,w_1000/format,webp'
                        }}
                      />
                    </div>
                  </CarouselItem>
                </>
              ))}
            </CarouselContent>
            <CarouselPrevious />
            <CarouselNext />
          </Carousel>
        )}
      </CardContent>

      <CardFooter className='flex items-center px-1 py-1'>
        <Button
          variant='ghost'
          size='lg'
          className={`p-1 h-auto flex items-center gap-1 hover:bg-tertiary-dark transition-colors ${
            isLiked ? 'text-red-500 hover:text-red-400' : 'text-primary-yellow hover:text-yellow-300'
          }`}
          onClick={handleLike}
        >
          <Heart size={18} fill={isLiked ? 'currentColor' : 'none'} />
          <Text>{likeCount ?? 0}</Text>
        </Button>

        {!isDetailView ? <a href={`/blog/${currentBlog.id}`}>{CommentButton}</a> : CommentButton}

        <Button
          variant='ghost'
          size='lg'
          className='p-1 h-auto flex items-center gap-1 text-primary-yellow hover:text-yellow-300 hover:bg-tertiary-dark transition-colors'
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
          }}
        >
          <ReportDialog type='blog' targetId={currentBlog.id}>
            <MessageSquareWarning size={18} />
          </ReportDialog>
        </Button>
      </CardFooter>

      {isShowCommentDivider && <div className='border-t border-tertiary-dark' />}
    </Card>
  )

  return cardContent
}
