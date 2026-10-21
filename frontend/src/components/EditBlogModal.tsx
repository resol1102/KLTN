import { useEffect, useState } from 'react'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/ui/button'
import { X, Image as ImageIcon, Loader2 } from 'lucide-react'
import { TagType, MediaItem, BlogPost } from '@/types'
import { uploadMediasToCloud } from '@/services/cloudService'
import TagInput from './BlogTagInput'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { tagService } from '@/services/tagService'
import BlogService from '@/services/BlogService'
import { toast } from 'sonner'

type EditBlogModalProps = {
  blog: BlogPost
  open: boolean
  onOpenChange: (open: boolean) => void
  onSuccess?: (updatedBlog: BlogPost) => void
}

export default function EditBlogModal({ blog, open, onOpenChange, onSuccess }: EditBlogModalProps) {
  const [content, setContent] = useState(blog.content || '')
  const [existingImages, setExistingImages] = useState<string[]>([])
  const [newMedia, setNewMedia] = useState<MediaItem[]>([])
  const [dbTags, setDbTags] = useState<TagType[]>([])
  const [selectedTags, setSelectedTags] = useState<TagType[]>(blog.tags || [])
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Reset form when modal opens or blog changes
  useEffect(() => {
    if (open) {
      setContent(blog.content || '')
      setExistingImages(blog.imageUrls ? blog.imageUrls.map((img) => img.url) : [])
      setNewMedia([])
      setSelectedTags(blog.tags || [])
    }
  }, [open, blog])

  // Fetch all database tags for suggest list
  useEffect(() => {
    const fetchTags = async () => {
      try {
        const data = await tagService.getTags()
        setDbTags(data)
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Cannot load tags')
      }
    }
    void fetchTags()
  }, [])

  const handleMediaUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0) return
    const newItems: MediaItem[] = Array.from(files).map((file) => ({
      index: Date.now() + Math.random(),
      file,
      type: file.type.startsWith('video') ? 'video' : 'image',
      url: URL.createObjectURL(file),
    }))
    setNewMedia((prev) => [...prev, ...newItems])
  }

  const handleRemoveExistingImage = (urlToRemove: string) => {
    setExistingImages((prev) => prev.filter((url) => url !== urlToRemove))
  }

  const handleRemoveNewMedia = (index: number) => {
    setNewMedia((prev) => prev.filter((item) => item.index !== index))
  }

  const handleSave = async () => {
    if (!content.trim()) {
      toast.error('Content cannot be empty!')
      return
    }

    try {
      setIsSubmitting(true)
      let uploadedUrls: string[] = []
      if (newMedia.length > 0) {
        uploadedUrls = await uploadMediasToCloud(newMedia)
      }

      const allImages = [
        ...existingImages.map((url) => ({ url })),
        ...uploadedUrls.map((url) => ({ url })),
      ]

      const response = await BlogService.updateBlog(blog.id, {
        content: content.trim(),
        tags: selectedTags.filter((t) => Boolean(t.id)).map((t) => ({ id: t.id })),
        images: allImages,
      })

      toast.success('Blog updated successfully!')
      const updatedData = (response as any).data || response
      onSuccess?.(updatedData)
      onOpenChange(false)
    } catch (err) {
      toast.error((err as Error).message || 'Failed to update blog')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (isSubmitting) return
        onOpenChange(isOpen)
      }}
    >
      <DialogContent className='gap-0 bg-secondary-dark border-tertiary-dark p-0 max-w-[700px] text-white'>
        <DialogHeader className='flex items-center text-lg font-bold p-3 border-b border-tertiary-dark'>
          <DialogTitle className='text-white text-lg'>Edit Blog</DialogTitle>
        </DialogHeader>

        <div className='w-full px-4 py-4 space-y-4 bg-secondary-dark'>
          {/* Tag Selector with initial tags */}
          <TagInput dbTags={dbTags} initialTags={blog.tags || []} onChange={setSelectedTags} />

          {/* Content Textarea */}
          <Textarea
            className='resize-none min-h-[120px] text-white bg-transparent border border-tertiary-dark focus:outline-none focus-visible:ring-0'
            placeholder="What's on your mind?"
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />

          {/* Add media button */}
          <div className='flex items-center justify-between pt-1'>
            <span className='text-xs text-gray-400'>Add images or videos</span>
            <label className='cursor-pointer text-gray-300 hover:text-white flex items-center gap-1.5 text-xs bg-tertiary-dark/60 hover:bg-tertiary-dark px-3 py-1.5 rounded-md'>
              <ImageIcon className='w-4 h-4 text-primary-yellow' />
              <span>Choose files</span>
              <input type='file' accept='image/*,video/*' multiple hidden onChange={handleMediaUpload} />
            </label>
          </div>

          {/* Existing and new media preview */}
          {(existingImages.length > 0 || newMedia.length > 0) && (
            <div className='flex flex-wrap gap-3 pt-2 max-h-56 overflow-y-auto'>
              {/* Existing images */}
              {existingImages.map((url, idx) => (
                <div key={`existing-${idx}`} className='relative group'>
                  <img src={url} alt={`Blog media ${idx}`} className='h-20 w-24 object-cover rounded border border-tertiary-dark' />
                  <button
                    type='button'
                    className='absolute -top-1.5 -right-1.5 bg-red-600 hover:bg-red-700 text-white rounded-full p-1 shadow cursor-pointer'
                    onClick={() => handleRemoveExistingImage(url)}
                    title='Remove image'
                  >
                    <X className='w-3 h-3' />
                  </button>
                </div>
              ))}

              {/* Newly added media */}
              {newMedia.map((item) => (
                <div key={item.index} className='relative group'>
                  {item.type === 'image' ? (
                    <img src={item.url} alt='New upload' className='h-20 w-24 object-cover rounded border border-primary-yellow/50' />
                  ) : (
                    <video src={item.url} className='h-20 w-24 object-cover rounded border border-primary-yellow/50' controls />
                  )}
                  <button
                    type='button'
                    className='absolute -top-1.5 -right-1.5 bg-red-600 hover:bg-red-700 text-white rounded-full p-1 shadow cursor-pointer'
                    onClick={() => handleRemoveNewMedia(item.index)}
                    title='Remove image'
                  >
                    <X className='w-3 h-3' />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <DialogFooter className='p-3 border-t border-tertiary-dark flex justify-end gap-2'>
          <Button
            type='button'
            variant='ghost'
            className='text-white hover:text-white bg-tertiary-dark'
            disabled={isSubmitting}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type='button'
            className='bg-tertiary-yellow text-black hover:bg-primary-yellow font-semibold min-w-28 cursor-pointer'
            disabled={isSubmitting}
            onClick={handleSave}
          >
            {isSubmitting ? (
              <>
                <Loader2 className='w-4 h-4 animate-spin mr-2' />
                Saving...
              </>
            ) : (
              'Save changes'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
