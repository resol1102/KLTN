import { useEffect, useState } from 'react'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/ui/button'
import { X, Image, Loader2 } from 'lucide-react'
import { TagType, MediaItem } from '@/types'
import { uploadMediasToCloud } from '@/services/cloudService'
import TagInput from './BlogTagInput'
import { Dialog, DialogFooter, DialogHeader } from './ui/dialog'
import { DialogContent, DialogTrigger } from '@/components/ui/dialog'
import { Text } from './ui/typography'
import { Avatar, AvatarFallback } from './ui/avatar'
import { format } from 'date-fns'
import { tagService } from '@/services/tagService'
import { DialogTitle } from '@radix-ui/react-dialog'
import BlogService from '@/services/BlogService'
import { toast } from 'sonner'

type WriteBlogTextEditorProps = {
  userFullName?: string
}

const MAX_BLOG_CONTENT_LENGTH = 1500
const MAX_BLOG_IMAGES = 4
const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024 // 5MB

export default function WriteBlogTextEditor({ userFullName }: WriteBlogTextEditorProps) {
  const [content, setContent] = useState('')
  const [media, setMedia] = useState<MediaItem[]>([])
  const [dbTags, setDbTags] = useState<TagType[]>([])
  const [isSubmitting, setIsSubmitingBlog] = useState<boolean>(false)
  const [openEditor, setOpenEditor] = useState<boolean>(false)
  const [selectedTag, setSelectedTags] = useState<TagType[]>([])

  useEffect(() => {
    const fetchTags = async () => {
      try {
        const data = await tagService.getTags()
        setDbTags(data)
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Cannot load tags')
      }
    }
    fetchTags()
  }, [])

  // Handle image upload (images only, max 4 images, max 5MB each)
  const handleMediaUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0) return

    const remainingSlots = MAX_BLOG_IMAGES - media.length
    if (remainingSlots <= 0) {
      toast.error(`You can attach at most ${MAX_BLOG_IMAGES} images per blog.`)
      e.target.value = ''
      return
    }

    const validFiles: File[] = []
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) {
        toast.error(`"${file.name}" is not an image. Only image files are allowed.`)
        continue
      }
      if (file.size > MAX_IMAGE_SIZE_BYTES) {
        toast.error(`"${file.name}" exceeds the 5MB limit.`)
        continue
      }
      validFiles.push(file)
    }

    if (validFiles.length > remainingSlots) {
      toast.error(`You can only attach up to ${MAX_BLOG_IMAGES} images per blog.`)
    }

    const acceptedFiles = validFiles.slice(0, remainingSlots)
    const newMedias: MediaItem[] = acceptedFiles.map((file) => ({
      index: Date.now() + Math.random(),
      file,
      type: 'image',
      url: URL.createObjectURL(file),
    }))

    if (newMedias.length > 0) {
      setMedia((prev) => [...prev, ...newMedias])
    }
    e.target.value = ''
  }

  // Handle tag input
  const handleSelectedTagChanged = (tags: TagType[]) => {
    setSelectedTags(tags)
  }

  const handleSubmit = async () => {
    const trimmedContent = content.trim()
    if (!trimmedContent) {
      toast.error('Content is required!')
      return
    }
    if (trimmedContent.length > MAX_BLOG_CONTENT_LENGTH) {
      toast.error(`Blog content must not exceed ${MAX_BLOG_CONTENT_LENGTH} characters.`)
      return
    }
    if (media.length > MAX_BLOG_IMAGES) {
      toast.error(`You can attach at most ${MAX_BLOG_IMAGES} images per blog.`)
      return
    }

    try {
      setIsSubmitingBlog(true)
      const mediaCloudUrls = await uploadMediasToCloud(media)
      await BlogService.createBlog({
        content: trimmedContent,
        images: mediaCloudUrls.map((url) => ({ url })),
        tags: selectedTag.flatMap((tag) => (tag.id ? [{ id: tag.id }] : [])),
      })
      toast.success('Blog posted and visible while awaiting admin review.')
      setOpenEditor(false)
      setContent('')
      setMedia([])
      setSelectedTags([])
      window.location.reload()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setIsSubmitingBlog(false)
    }
  }

  return (
    <>
      <Dialog
        open={openEditor}
        onOpenChange={(isOpen) => {
          if (isSubmitting) return
          setOpenEditor(isOpen)
        }}
      >
        <DialogTrigger asChild>
          <div className='relative w-full'>
            <div
              className={`w-full bg-secondary-dark border-tertiary-dark border-b flex flex-row gap-x-4 items-center py-5 px-5 cursor-pointer ${
                isSubmitting ? 'opacity-50 pointer-events-none' : ''
              }`}
            >
              <div onClick={(e) => e.stopPropagation()}>
                <a href='/profile' onClick={(e) => e.stopPropagation()}>
                  <Avatar>
                    <AvatarFallback className='bg-white text-primary-dark'>
                      {userFullName?.slice(0, 2) ?? 'US'}
                    </AvatarFallback>
                  </Avatar>
                </a>
              </div>
              <Text body={4} className='text-gray-500 cursor-text w-full text-left'>
                What's news?
              </Text>
            </div>

            {/* Loader overlay */}
            {isSubmitting && (
              <div className='absolute inset-0 z-10 flex items-center justify-center bg-transparent rounded'>
                <Loader2 className='w-5 h-5 text-white animate-spin' />
              </div>
            )}
          </div>
        </DialogTrigger>

        <DialogContent className='gap-0 bg-secondary-dark border-tertiary-dark custom-sheet p-0 max-w-[700px]'>
          <DialogHeader className='flex items-center text-lg text-white font-bold p-3 border-b border-tertiary-dark'>
            <DialogTitle>New Blog</DialogTitle>
          </DialogHeader>

          <div className='w-full px-3 py-4 space-y-6 bg-secondary-dark rounded-lg shadow-lg'>
            {/*User information*/}
            <div className='pl-2 flex flex-row items-center gap-x-3 mb-1'>
              <Avatar>
                <AvatarFallback className='bg-white text-primary-dark'>
                  {userFullName?.slice(0, 2) ?? 'US'}
                </AvatarFallback>
              </Avatar>
              <div className='flex flex-col'>
                <Text body={4} className='text-white'>
                  {userFullName ?? 'Unknown'}
                </Text>
                <Text body={5} className='text-gray-500'>
                  {format(new Date(), 'dd/MM/yyyy')}
                </Text>
              </div>
            </div>

            <div className='flex flex-row items-center mt-1 mb-0 gap-y-2'>
              {/* Tag Selector */}
              <TagInput dbTags={dbTags} onChange={handleSelectedTagChanged} />
            </div>

            {/* Blog Content Textarea */}
            <Textarea
              className='resize-none min-h-15 text-white border-1 border-tertiary-dark focus:outline-none focus-visible:ring-0 mt-2 mb-0'
              placeholder="What's new?"
              value={content}
              maxLength={MAX_BLOG_CONTENT_LENGTH}
              autoFocus={true}
              onChange={(e) => setContent(e.target.value)}
            />

            <div className='mt-2 flex items-center justify-between mb-0'>
              <span className='text-xs text-gray-400'>
                {content.length}/{MAX_BLOG_CONTENT_LENGTH} characters · {media.length}/{MAX_BLOG_IMAGES} images (max 5MB each)
              </span>
              {/* Upload Input */}
              <label
                className={`text-gray-300 hover:text-white ml-auto ${
                  media.length >= MAX_BLOG_IMAGES ? 'opacity-40 pointer-events-none' : 'cursor-pointer'
                }`}
                title={`Attach up to ${MAX_BLOG_IMAGES} images (max 5MB each)`}
              >
                <Image className='w-5 h-5' />
                <input type='file' accept='image/*' multiple hidden onChange={handleMediaUpload} />
              </label>
            </div>

            {/* Media Preview */}
            <div className={`flex flex-wrap gap-4 m-0 ${media.length !== 0 ? 'mt-3' : ''}`}>
              {media.map((item) => (
                <div key={item.index} className='relative'>
                  <img src={item.url} className='h-20 object-cover rounded' />
                  <button
                    className='absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1 cursor-pointer'
                    onClick={() => setMedia((prev) => prev.filter((m) => m.index !== item.index))}
                  >
                    <X className='w-3 h-3' />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <DialogFooter className='p-3 pt-0'>
            {/* Submit Button */}
            <Button
              className='w-full bg-tertiary-yellow cursor-pointer text-black hover:[box-shadow:0_0_5px_#fff]'
              onClick={() => {
                handleSubmit()
              }}
            >
              Post blog
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}


